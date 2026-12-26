import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { describePrincipal } from '../http/auth.js';
import { httpError, invalid, uuid } from '../http/context.js';
import { roles } from '../permissions.js';

const pendingLimit = 5;

// Inicio de sesión con GitHub, sesión actual y administración de usuarios, roles y políticas.
export function registerAuthRoutes(app, ctx) {
  const { authStore, github, record, activityStore } = ctx;
  const logins = new Map();
  const host = os.hostname();

  const needStore = () => {
    if (!authStore) throw httpError('La administración de usuarios no está configurada en este servidor.', 503);
    return authStore;
  };
  const clean = () => {
    const now = Date.now();
    for (const [id, item] of logins) if (item.expiresAt <= now) logins.delete(id);
  };

  app.get('/api/auth/config', async (_req, res) => {
    const policy = authStore ? await authStore.policy() : { accessCodeEnabled: true };
    res.json({ github: Boolean(authStore && github?.enabled()), accessCode: policy.accessCodeEnabled, multiUser: Boolean(authStore) });
  });

  app.post('/api/auth/github/start', async (_req, res) => {
    if (!authStore || !github?.enabled()) throw httpError('El inicio de sesión con GitHub no está configurado. Pide al administrador el Client ID de la OAuth App.', 503);
    clean();
    if (logins.size >= pendingLimit) throw httpError('Hay demasiados inicios de sesión pendientes. Espera un momento.', 429);
    let device;
    try { device = await github.startDevice(); } catch (error) { throw httpError(error.message, 502); }
    const loginId = randomUUID();
    logins.set(loginId, { deviceCode: device.deviceCode, expiresAt: Date.now() + device.expiresIn * 1000, interval: device.interval, nextPollAt: 0 });
    res.json({ loginId, userCode: device.userCode, verificationUri: device.verificationUri, expiresIn: device.expiresIn, interval: device.interval });
  });

  app.post('/api/auth/github/poll', async (req, res) => {
    const store = needStore();
    clean();
    const loginId = req.body?.loginId;
    const login = typeof loginId === 'string' && uuid.test(loginId) ? logins.get(loginId) : null;
    if (!login) throw httpError('El inicio de sesión expiró. Vuelve a empezar.', 410);
    if (Date.now() < login.nextPollAt) return res.json({ status: 'pending', interval: login.interval });
    login.nextPollAt = Date.now() + login.interval * 1000;
    let result;
    try { result = await github.pollDevice(login.deviceCode); } catch (error) { logins.delete(loginId); throw httpError(error.message, 502); }
    if (result.status === 'pending') return res.json({ status: 'pending', interval: login.interval });
    if (result.status === 'slow_down') {
      login.interval += 5;
      login.nextPollAt = Date.now() + login.interval * 1000;
      return res.json({ status: 'pending', interval: login.interval });
    }
    logins.delete(loginId);
    if (result.status === 'denied') throw httpError('Cancelaste la autorización en GitHub.', 403);
    if (result.status === 'expired') throw httpError('El código expiró. Vuelve a empezar.', 410);
    let account;
    try { account = await github.fetchUser(result.accessToken); } catch (error) { throw httpError(error.message, 502); }
    const user = await store.matchGithub(account);
    if (!user) {
      await record('auth.denied', { actor: { user: account.login, host, role: null, source: 'github' }, detail: 'cuenta de GitHub no registrada o desactivada' });
      throw httpError(`La cuenta @${account.login} no está autorizada. Pide al administrador que te agregue con tu usuario de GitHub.`, 403);
    }
    const session = await store.createSession(user.id);
    await record('auth.login', { actor: { user: user.login, host, role: user.role, source: 'github' }, detail: `rol ${user.role}` });
    res.json({ status: 'ok', token: session.token, expiresAt: session.expiresAt, user });
  });

  app.get('/api/auth/me', async (req, res) => {
    const { effective, real, acting, policy } = req.auth;
    res.set('Cache-Control', 'no-store').json({
      user: describePrincipal(effective), real: describePrincipal(real), acting,
      policy: { separateApproval: policy.separateApproval === true },
      roles: Object.fromEntries(Object.entries(roles).map(([id, role]) => [id, { label: role.label, description: role.description }])),
    });
  });

  // Personas que se pueden asignar a un proyecto (sin datos de administración).
  app.get('/api/auth/directory', async (_req, res) => {
    const users = authStore ? (await authStore.users()).filter((user) => user.active) : [];
    res.set('Cache-Control', 'no-store').json({
      people: [{ id: ctx.owner.id, login: ctx.owner.login, name: ctx.owner.name, role: 'admin' },
        ...users.map(({ id, login, name, role, simulated }) => ({ id, login, name, role, simulated }))],
    });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (authStore && req.auth.real.source === 'github') {
      await authStore.revokeSession(token);
      await record('auth.logout', { detail: `rol ${req.auth.real.role}` });
    }
    res.status(204).end();
  });

  app.get('/api/admin/users', async (_req, res) => {
    const store = needStore();
    res.set('Cache-Control', 'no-store').json({
      users: await store.users(), policy: await store.policy(),
      owner: { login: ctx.owner.login, role: 'admin' },
      githubConfigured: Boolean(github?.enabled()),
      roles: Object.fromEntries(Object.entries(roles).map(([id, role]) => [id, { label: role.label, description: role.description, capabilities: role.capabilities }])),
    });
  });

  app.post('/api/admin/users', async (req, res) => {
    const store = needStore();
    const user = await store.addUser(req.body ?? {}, req.auth.real.login);
    await record('user.created', { detail: `${user.login} · rol ${user.role}${user.simulated ? ' · simulado' : ''}` });
    res.status(201).json(user);
  });

  app.patch('/api/admin/users/:id', async (req, res) => {
    const store = needStore();
    if (!uuid.test(req.params.id)) invalid('Identificador de usuario inválido.');
    const { role, active, name } = req.body ?? {};
    const user = await store.updateUser(req.params.id, { role, active, name });
    await record('user.updated', { detail: `${user.login} · rol ${user.role}${user.active ? '' : ' · desactivado'}` });
    res.json(user);
  });

  app.delete('/api/admin/users/:id', async (req, res) => {
    const store = needStore();
    if (!uuid.test(req.params.id)) invalid('Identificador de usuario inválido.');
    const user = await store.removeUser(req.params.id);
    await activityStore.removeMember(user.id);
    await record('user.deleted', { detail: user.login });
    res.status(204).end();
  });

  app.get('/api/admin/policy', async (_req, res) => {
    res.json(await needStore().policy());
  });

  app.put('/api/admin/policy', async (req, res) => {
    const store = needStore();
    const { separateApproval, accessCodeEnabled, githubClientId } = req.body ?? {};
    const policy = await store.setPolicy({ separateApproval, accessCodeEnabled, githubClientId });
    await record('policy.updated', { detail: `aprobación separada ${policy.separateApproval ? 'sí' : 'no'} · código de acceso ${policy.accessCodeEnabled ? 'sí' : 'no'} · GitHub ${policy.githubClientId ? 'configurado' : 'sin configurar'}` });
    res.json(policy);
  });
}
