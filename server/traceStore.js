import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Vínculos de trazabilidad que no salen de las entregas: qué archivos .feature nacieron de qué diseño (y caso), y los
// defectos registrados contra una ejecución. Se guardan en trace.json junto al historial.
export class TraceStore {
  constructor(directory) {
    this.file = path.join(directory, 'trace.json');
    this.directory = directory;
    this.pending = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true });
    try { await this.#read(); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await writeFile(this.file, JSON.stringify({ features: [], defects: [] }), { flag: 'wx' });
    }
  }

  async #read() {
    const data = JSON.parse(await readFile(this.file, 'utf8'));
    if (!Array.isArray(data.features) || !Array.isArray(data.defects)) throw new Error('El registro de trazabilidad tiene un formato inválido.');
    return data;
  }

  async read() {
    await this.pending;
    return this.#read();
  }

  update(change) {
    const operation = this.pending.then(async () => {
      const data = await this.#read();
      const result = change(data);
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(data), { flag: 'wx' });
      try { await rename(temporary, this.file); } catch (error) { await unlink(temporary); throw error; }
      return result;
    });
    this.pending = operation.then(() => undefined, () => undefined);
    return operation;
  }

  // Un .feature aplicado a partir de un diseño aprobado (caseIds null = todo el diseño).
  linkFeature({ projectId, designerRunId, caseIds = null, file, proposalId }) {
    return this.update((data) => {
      const known = data.features.find((item) => item.projectId === projectId && item.file === file && item.designerRunId === (designerRunId ?? null));
      if (known) {
        if (caseIds === null) known.caseIds = null;
        else if (known.caseIds) known.caseIds = [...new Set([...known.caseIds, ...caseIds])];
        known.updatedAt = new Date().toISOString();
        return known;
      }
      const link = { id: randomUUID(), projectId, designerRunId: designerRunId ?? null, caseIds, file, proposalId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      data.features.push(link);
      return link;
    });
  }

  unlinkFeature({ projectId, file }) {
    return this.update((data) => {
      data.features = data.features.filter((item) => !(item.projectId === projectId && item.file === file));
    });
  }

  async addDefect({ projectId, executionId, key, title, url = '' }) {
    const clean = (value, size) => (typeof value === 'string' ? value.trim().slice(0, size) : '');
    if (!clean(key, 60) || !clean(title, 200)) throw Object.assign(new Error('Indica el identificador del defecto y un título.'), { status: 400 });
    return this.update((data) => {
      if (data.defects.some((item) => item.projectId === projectId && item.key.toLowerCase() === clean(key, 60).toLowerCase())) {
        throw Object.assign(new Error('Ese defecto ya está registrado en el proyecto.'), { status: 409 });
      }
      const defect = { id: randomUUID(), projectId, executionId, key: clean(key, 60), title: clean(title, 200), url: clean(url, 300), createdAt: new Date().toISOString() };
      data.defects.push(defect);
      return defect;
    });
  }

  removeDefect(id) {
    return this.update((data) => {
      const index = data.defects.findIndex((item) => item.id === id);
      if (index < 0) throw Object.assign(new Error('Defecto no encontrado.'), { status: 404 });
      return data.defects.splice(index, 1)[0];
    });
  }

  // Quita los vínculos de features y los defectos de un proyecto (los features del framework no se tocan).
  clearProject(projectId) {
    return this.update((data) => {
      const counts = { features: data.features.filter((item) => item.projectId === projectId).length, defects: data.defects.filter((item) => item.projectId === projectId).length };
      data.features = data.features.filter((item) => item.projectId !== projectId);
      data.defects = data.defects.filter((item) => item.projectId !== projectId);
      return counts;
    });
  }
}
