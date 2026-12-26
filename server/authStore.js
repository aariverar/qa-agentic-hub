import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isRole } from './permissions.js';

const hash = (token) => createHash('sha256').update(token).digest('hex');
const loginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const clientIdPattern = /^[A-Za-z0-9._-]{10,60}$/;
const sessionHours = 12;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export const defaultPolicy = () => ({ separateApproval: true, accessCodeEnabled: true, githubClientId: '' });

// Usuarios, roles, políticas y sesiones. Las sesiones guardan solo la huella del token. Los usuarios simulados no pueden iniciar
// sesión: sirven para que el administrador pruebe el flujo «actuando como» otro rol.
export class AuthStore {
  constructor(directory, { now = Date.now, policy = {} } = {}) {
    this.file = path.join(directory, 'auth.json');
    this.directory = directory;
    this.now = now;
    this.defaults = { ...defaultPolicy(), ...policy };
    this.pending = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true });
    try {
      await this.#read();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await writeFile(this.file, JSON.stringify({ users: [], sessions: [], policy: this.defaults }), { flag: 'wx' });
    }
  }

  async #read() {
    const data = JSON.parse(await readFile(this.file, 'utf8'));
    if (!Array.isArray(data.users) || !Array.isArray(data.sessions)) throw new Error('El registro de usuarios tiene un formato inválido.');
    data.policy = { ...this.defaults, ...data.policy };
    this.cachedPolicy = data.policy;
    return data;
  }

  // Lectura síncrona del Client ID para quien no puede esperar (el inicio de sesión con GitHub).
  githubClientId() {
    return this.cachedPolicy?.githubClientId || '';
  }

  async #update(change) {
    const operation = this.pending.then(async () => {
      const data = await this.#read();
      const result = change(data);
      data.sessions = data.sessions.filter((session) => session.expiresAt > this.now());
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(data), { flag: 'wx' });
      try { await rename(temporary, this.file); } catch (error) { await unlink(temporary); throw error; }
      return result;
    });
    this.pending = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async #snapshot() {
    await this.pending;
    return this.#read();
  }

  async policy() {
    return (await this.#snapshot()).policy;
  }

  async users() {
    return (await this.#snapshot()).users.map(publicUser);
  }

  async get(id) {
    const user = (await this.#snapshot()).users.find((item) => item.id === id);
    return user ? publicUser(user) : null;
  }

  // Siempre debe poder entrar alguien con rol de administrador: el código de acceso o una persona real.
  static #assertAdministration(data) {
    const realAdmin = data.users.some((user) => user.role === 'admin' && user.active && !user.simulated);
    if (!data.policy.accessCodeEnabled && !realAdmin) {
      throw fail('Quedarías sin ningún administrador que pueda entrar. Activa el código de acceso o deja un administrador con GitHub.', 409);
    }
  }

  async addUser({ login, name = '', role, simulated = false }, createdBy) {
    if (typeof login !== 'string' || !loginPattern.test(login.trim())) throw fail('Escribe un usuario de GitHub válido (letras, números y guiones).');
    if (!isRole(role)) throw fail('Elige un rol válido.');
    if (simulated && role === 'admin') throw fail('Un usuario simulado no puede ser administrador.');
    if (typeof name !== 'string' || name.length > 80) throw fail('El nombre admite hasta 80 caracteres.');
    return this.#update((data) => {
      const clean = login.trim();
      if (data.users.some((user) => user.login.toLowerCase() === clean.toLowerCase())) throw fail('Ya existe un usuario con ese nombre de usuario.', 409);
      const user = { id: randomUUID(), login: clean, name: name.trim(), role, simulated: Boolean(simulated), active: true, githubId: null,
        createdAt: new Date(this.now()).toISOString(), createdBy: createdBy ?? null };
      data.users.push(user);
      return publicUser(user);
    });
  }

  async updateUser(id, patch) {
    return this.#update((data) => {
      const user = data.users.find((item) => item.id === id);
      if (!user) throw fail('Usuario no encontrado.', 404);
      if (patch.role !== undefined) {
        if (!isRole(patch.role)) throw fail('Elige un rol válido.');
        if (user.simulated && patch.role === 'admin') throw fail('Un usuario simulado no puede ser administrador.');
        user.role = patch.role;
      }
      if (patch.active !== undefined) user.active = Boolean(patch.active);
      if (patch.name !== undefined) {
        if (typeof patch.name !== 'string' || patch.name.length > 80) throw fail('El nombre admite hasta 80 caracteres.');
        user.name = patch.name.trim();
      }
      AuthStore.#assertAdministration(data);
      if (!user.active) data.sessions = data.sessions.filter((session) => session.userId !== id);
      return publicUser(user);
    });
  }

  async removeUser(id) {
    return this.#update((data) => {
      const user = data.users.find((item) => item.id === id);
      if (!user) throw fail('Usuario no encontrado.', 404);
      data.users = data.users.filter((item) => item.id !== id);
      data.sessions = data.sessions.filter((session) => session.userId !== id);
      AuthStore.#assertAdministration(data);
      return publicUser(user);
    });
  }

  async setPolicy(patch) {
    return this.#update((data) => {
      if (patch.separateApproval !== undefined) data.policy.separateApproval = Boolean(patch.separateApproval);
      if (patch.accessCodeEnabled !== undefined) data.policy.accessCodeEnabled = Boolean(patch.accessCodeEnabled);
      if (patch.githubClientId !== undefined) {
        if (typeof patch.githubClientId !== 'string' || (patch.githubClientId && !clientIdPattern.test(patch.githubClientId.trim()))) {
          throw fail('El Client ID de GitHub no tiene un formato válido.');
        }
        data.policy.githubClientId = patch.githubClientId.trim();
      }
      AuthStore.#assertAdministration(data);
      return data.policy;
    });
  }

  // Resuelve una persona que inició sesión con GitHub. El identificador numérico queda ligado a la cuenta la primera vez:
  // si alguien renombra su usuario de GitHub, no hereda el acceso de otro.
  async matchGithub({ id, login }) {
    return this.#update((data) => {
      const byId = data.users.find((user) => user.githubId === String(id));
      const user = byId ?? data.users.find((item) => !item.githubId && item.login.toLowerCase() === String(login).toLowerCase());
      if (!user || user.simulated || !user.active) return null;
      user.githubId = String(id);
      user.login = login;
      user.lastLoginAt = new Date(this.now()).toISOString();
      return publicUser(user);
    });
  }

  async createSession(userId) {
    const token = randomBytes(32).toString('base64url');
    await this.#update((data) => {
      data.sessions.push({ hash: hash(token), userId, createdAt: this.now(), expiresAt: this.now() + sessionHours * 3600000 });
    });
    return { token, expiresAt: new Date(this.now() + sessionHours * 3600000).toISOString() };
  }

  async resolveSession(token) {
    if (typeof token !== 'string' || token.length < 20) return null;
    const data = await this.#snapshot();
    const session = data.sessions.find((item) => item.hash === hash(token) && item.expiresAt > this.now());
    const user = session && data.users.find((item) => item.id === session.userId);
    return user?.active && !user.simulated ? publicUser(user) : null;
  }

  async revokeSession(token) {
    await this.#update((data) => { data.sessions = data.sessions.filter((session) => session.hash !== hash(token)); });
  }
}

export function publicUser({ id, login, name, role, simulated, active, githubId, createdAt, lastLoginAt }) {
  return { id, login, name, role, simulated, active, linked: Boolean(githubId), createdAt, lastLoginAt: lastLoginAt ?? null };
}
