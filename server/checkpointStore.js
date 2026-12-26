import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sha256, stable } from './auditLog.js';

const maxAgeMs = 7 * 24 * 3600 * 1000;

export const fingerprint = (parts) => sha256(stable(parts));

// Anota el error con lo que ya quedó guardado, para avisar al usuario de que puede reanudar con la misma solicitud.
export function withResume(error, saved, total, prefix) {
  const done = saved?.count(prefix) ?? 0;
  if (done > 0 && !error.resumable) error.resumable = { done, total };
  return error;
}

// Avance guardado de las tareas largas (por bloque). Si una tarea falla o se cancela en el bloque 7 de 9, al enviar la misma
// solicitud se reutilizan los 6 bloques ya hechos. La llave es una huella de lo que determina el resultado (consulta, texto
// de las fuentes, perfil e instrucciones); no se guarda la consulta, solo los resultados parciales de cada bloque.
export class CheckpointStore {
  constructor(directory) {
    this.directory = directory;
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true });
    const now = Date.now();
    for (const name of await readdir(this.directory)) {
      if (!name.endsWith('.json')) continue;
      const file = path.join(this.directory, name);
      try {
        if (now - (await stat(file)).mtimeMs > maxAgeMs) await unlink(file);
      } catch { /* otro proceso ya lo quitó */ }
    }
  }

  // Borra el avance guardado de un proyecto (los archivos guardan el proyecto en su contenido).
  async clearProject(projectId) {
    let removed = 0;
    for (const name of await readdir(this.directory)) {
      if (!name.endsWith('.json')) continue;
      const file = path.join(this.directory, name);
      try {
        if (JSON.parse(await readFile(file, 'utf8'))?.projectId === projectId) { await unlink(file); removed += 1; }
      } catch { /* archivo ilegible o ya retirado */ }
    }
    return removed;
  }

  scope(agent, projectId = null, extra = null) {
    return { open: (parts) => this.open(agent, projectId, extra ? { ...parts, extra } : parts) };
  }

  async open(agent, projectId, parts) {
    const key = fingerprint({ agent, projectId, parts }).slice(0, 40);
    const file = path.join(this.directory, `${key}.json`);
    let data = { agent, projectId, createdAt: new Date().toISOString(), steps: {} };
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      if (saved?.steps && typeof saved.steps === 'object') data = saved;
    } catch { /* sin avance previo o archivo ilegible: se empieza de cero */ }
    let chain = Promise.resolve();
    const write = () => {
      const temporary = `${file}.${randomUUID()}.tmp`;
      return writeFile(temporary, JSON.stringify(data), { flag: 'wx' }).then(() => rename(temporary, file));
    };
    return {
      key,
      get: (step) => data.steps[step],
      count: (prefix = '') => Object.keys(data.steps).filter((step) => step.startsWith(prefix)).length,
      set(step, value) {
        data.steps[step] = value;
        chain = chain.then(write);
        return chain;
      },
      async clear() {
        await chain.catch(() => {});
        await unlink(file).catch(() => {});
      },
    };
  }
}
