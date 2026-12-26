import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const genesis = 'génesis';

// JSON con claves ordenadas: el mismo registro produce siempre el mismo hash.
export function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const hashOf = (previous, entry) => createHash('sha256').update(`${previous}|${stable(entry)}`).digest('hex');

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

// Quién actúa: la aplicación es local y de un solo usuario, así que se registra la cuenta del sistema y el equipo.
export function localActor() {
  let user = 'desconocido';
  try { user = os.userInfo().username; } catch { /* sin acceso a la cuenta del sistema */ }
  return { user, host: os.hostname() };
}

const text = (value, size = 300) => (typeof value === 'string' ? value.slice(0, size) : value);

// Registro de auditoría de solo-agregar (JSON Lines) con cadena de hashes: cada entrada incluye el hash de la anterior,
// de modo que editar o borrar una línea se detecta con verify(). No guarda consultas, respuestas ni contenido de archivos:
// solo identificadores, nombres, huellas SHA-256 y conteos.
export class AuditLog {
  constructor(directory, { actor = localActor } = {}) {
    this.directory = directory;
    this.file = path.join(directory, 'audit.jsonl');
    this.actor = actor;
    this.pending = Promise.resolve();
    this.last = { seq: 0, hash: genesis };
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true });
    const entries = await this.#read();
    const tail = entries.at(-1);
    if (tail) this.last = { seq: tail.seq, hash: tail.hash };
  }

  async #read() {
    let content;
    try {
      content = await readFile(this.file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    return content.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  }

  async #write(event, data) {
    const entry = {
      seq: this.last.seq + 1, id: randomUUID(), at: new Date().toISOString(), actor: this.actor(), event,
      ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)),
      prev: this.last.hash,
    };
    for (const key of ['detail', 'error']) if (key in entry) entry[key] = text(entry[key]);
    entry.hash = hashOf(entry.prev, { ...entry, hash: undefined });
    await appendFile(this.file, `${JSON.stringify(entry)}\n`, 'utf8');
    this.last = { seq: entry.seq, hash: entry.hash };
    return entry;
  }

  append(event, data = {}) {
    const operation = this.pending.then(() => this.#write(event, data));
    this.pending = operation.then(() => undefined, () => undefined);
    return operation;
  }

  // Limpieza sin perder evidencia: el registro actual se guarda aparte (con su huella) y empieza una cadena nueva cuya primera
  // entrada deja constancia de quién limpió, cuántas entradas se archivaron y el hash final de la cadena anterior.
  archiveAndReset(data = {}) {
    const operation = this.pending.then(async () => {
      if (this.last.seq === 0) throw Object.assign(new Error('El registro de auditoría ya está vacío.'), { status: 409 });
      const directory = path.join(this.directory, 'audit-archive');
      await mkdir(directory, { recursive: true });
      const archive = path.join(directory, `audit-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
      const previous = { ...this.last };
      const fileHash = sha256(await readFile(this.file));
      await rename(this.file, archive);
      this.last = { seq: 0, hash: genesis };
      try {
        await this.#write('audit.archived', { ...data, archivedEntries: previous.seq, previousHead: previous.hash, archiveSha256: fileHash, archiveFile: path.basename(archive) });
      } catch (error) {
        await rename(archive, this.file);
        this.last = previous;
        throw error;
      }
      return { file: archive, entries: previous.seq };
    });
    this.pending = operation.then(() => undefined, () => undefined);
    return operation;
  }

  // Más recientes primero; los filtros son opcionales.
  async list({ limit = 200, agent, projectId, event, runId, from, to } = {}) {
    await this.pending;
    const entries = (await this.#read()).reverse().filter((entry) => (!agent || entry.agent === agent)
      && (!projectId || entry.projectId === projectId) && (!runId || entry.runId === runId)
      && (!event || entry.event === event || entry.event.startsWith(`${event}.`))
      && (!from || entry.at >= from) && (!to || entry.at <= to));
    return { total: entries.length, entries: entries.slice(0, Math.min(Math.max(1, limit), 1000)) };
  }

  async verify() {
    await this.pending;
    let previous = genesis;
    let count = 0;
    for (const entry of await this.#read()) {
      count += 1;
      const { hash, ...rest } = entry;
      if (entry.seq !== count || entry.prev !== previous || hash !== hashOf(previous, { ...rest, hash: undefined })) {
        return { ok: false, entries: count, brokenAt: entry.seq };
      }
      previous = hash;
    }
    return { ok: true, entries: count, head: previous === genesis ? null : previous };
  }
}

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

export function auditCsv(entries) {
  const columns = ['seq', 'at', 'actor', 'event', 'agent', 'projectId', 'runId', 'model', 'summary'];
  const summary = (entry) => [
    entry.status, entry.sources?.length ? `${entry.sources.length} fuente(s)` : '', entry.files?.length ? `${entry.files.length} archivo(s)` : '',
    entry.detail, entry.error,
  ].filter(Boolean).join(' · ');
  return [columns.join(','), ...entries.map((entry) => columns.map((column) => csvCell(
    column === 'actor' ? `${entry.actor?.user}@${entry.actor?.host}` : column === 'summary' ? summary(entry) : entry[column],
  )).join(','))].join('\n');
}
