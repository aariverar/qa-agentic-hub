import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';

const maxSkillSize = 24_000;
const namePattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Una skill puede declarar herramientas que se aprueban solas; el hub no lo permite.
const forbiddenKeys = ['allowed-tools', 'allowed_tools', 'allowedTools', 'tools'];

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

// Valida el SKILL.md y devuelve sus metadatos. Lanza un Error con el motivo si no cumple.
export function parseSkill(text, expectedName) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('el archivo está vacío');
  if (Buffer.byteLength(text) > maxSkillSize) throw new Error(`supera ${maxSkillSize} bytes`);
  const { data, content } = matter(text);
  if (!namePattern.test(String(data.name ?? ''))) throw new Error('el nombre del frontmatter no es válido');
  if (data.name !== expectedName) throw new Error(`el nombre «${data.name}» no coincide con «${expectedName}»`);
  const description = String(data.description ?? '').trim();
  if (description.length < 20 || description.length > 600) throw new Error('la descripción debe tener entre 20 y 600 caracteres');
  const forbidden = forbiddenKeys.find((key) => Object.hasOwn(data, key));
  if (forbidden) throw new Error(`no se permite «${forbidden}» en el frontmatter`);
  if (!content.trim()) throw new Error('no tiene contenido');
  // La huella ignora el tipo de salto de línea: Git en Windows convierte CRLF y no debe contar como cambio.
  return { name: data.name, description, version: String(data.version ?? '0.0.0'), size: Buffer.byteLength(text), sha256: sha256(text.replace(/\r\n/g, '\n')) };
}

const rawUrl = (repo, ref, name) => `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(ref)}/.github/skills/${name}/SKILL.md`;

// Obtiene las skills de cada agente desde su repositorio de GitHub (.github/skills/<nombre>/SKILL.md), las valida y las deja
// en una carpeta local que se entrega a Copilot. Si no hay red usa la última copia guardada y, en su defecto, la incluida
// en el hub (carpeta skills/). Las skills propias del equipo van en <datos>/skills-local/<agente>/<nombre>/SKILL.md.
export class SkillStore {
  constructor({ directory, bundledDirectory, localDirectory = null, fetcher = globalThis.fetch, ttlMs = 600_000, mode = 'remote', ref = null }) {
    this.directory = directory;
    this.bundledDirectory = bundledDirectory;
    this.localDirectory = localDirectory;
    this.fetcher = fetcher;
    this.ttlMs = ttlMs;
    this.mode = mode;
    this.ref = ref;
    this.cache = new Map();
    this.inflight = new Map();
  }

  async #remote(source, name) {
    const response = await this.fetcher(rawUrl(source.repo, this.ref || source.ref || 'main', name), { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  }

  async #file(file) {
    try { return await readFile(file, 'utf8'); } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async #obtain(agentDir, source, name) {
    const problems = [];
    const attempts = [
      this.mode === 'remote' && { origin: 'remote', read: () => this.#remote(source, name) },
      { origin: 'cache', read: () => this.#file(path.join(agentDir, name, 'SKILL.md')) },
      { origin: 'bundled', read: () => this.#file(path.join(this.bundledDirectory, source.key, name, 'SKILL.md')) },
    ].filter(Boolean);
    for (const { origin, read } of attempts) {
      try {
        const text = await read();
        if (text === null) { problems.push(`${origin}: no existe`); continue; }
        return { text, origin, meta: parseSkill(text, name), problems };
      } catch (error) {
        problems.push(`${origin}: ${error.message}`);
      }
    }
    return { problems };
  }

  async #local(agentId) {
    if (!this.localDirectory) return [];
    const base = path.join(this.localDirectory, agentId);
    let names;
    try { names = await readdir(base); } catch { return []; }
    const found = [];
    for (const name of names) {
      const text = await this.#file(path.join(base, name, 'SKILL.md'));
      if (text === null) continue;
      try { found.push({ text, origin: 'local', meta: parseSkill(text, name) }); } catch (error) { found.push({ name, problem: error.message }); }
    }
    return found;
  }

  async #build(definition) {
    const agentDir = path.join(this.directory, definition.id);
    await mkdir(agentDir, { recursive: true });
    const warnings = [];
    const resolved = new Map();
    const wanted = definition.skills.sources.flatMap((source) => source.names.map((name) => ({ source, name })));
    const results = await Promise.all(wanted.map(async ({ source, name }) => ({ name, ...(await this.#obtain(agentDir, source, name)) })));
    for (const item of results) {
      if (!item.meta) { warnings.push(`Skill «${item.name}» no disponible (${item.problems.join('; ')}).`); continue; }
      if (item.origin !== 'remote' && this.mode === 'remote') warnings.push(`Skill «${item.name}»: se usó la copia ${item.origin === 'cache' ? 'guardada' : 'incluida en el hub'} (${item.problems[0]}).`);
      resolved.set(item.name, item);
    }
    for (const item of await this.#local(definition.id)) {
      if (item.problem) { warnings.push(`Skill local «${item.name}» ignorada: ${item.problem}.`); continue; }
      if (resolved.has(item.meta.name)) { warnings.push(`Skill local «${item.meta.name}» ignorada: ya existe una del repositorio.`); continue; }
      resolved.set(item.meta.name, item);
    }
    for (const name of await readdir(agentDir)) if (!resolved.has(name)) await rm(path.join(agentDir, name), { recursive: true, force: true });
    for (const [name, item] of resolved) {
      const file = path.join(agentDir, name, 'SKILL.md');
      if (await this.#file(file) !== item.text) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, item.text, 'utf8');
      }
    }
    const skills = [...resolved.values()].map(({ meta, origin }) => ({ name: meta.name, description: meta.description, version: meta.version, sha256: meta.sha256, source: origin }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { directory: agentDir, skills, fingerprint: sha256(skills.map((skill) => `${skill.name}:${skill.sha256}`).join('|')), warnings, resolvedAt: Date.now() };
  }

  // Devuelve null si el agente no usa skills. Reutiliza el resultado durante ttlMs para no consultar GitHub en cada tarea.
  async resolve(definition) {
    if (!definition?.skills?.sources?.length) return null;
    const cached = this.cache.get(definition.id);
    if (cached && Date.now() - cached.resolvedAt < this.ttlMs) return cached;
    if (!this.inflight.has(definition.id)) {
      const job = this.#build(definition).then((result) => { this.cache.set(definition.id, result); return result; })
        .finally(() => this.inflight.delete(definition.id));
      this.inflight.set(definition.id, job);
    }
    return this.inflight.get(definition.id);
  }

  invalidate() {
    this.cache.clear();
  }
}
