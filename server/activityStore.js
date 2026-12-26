import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runLifecycle } from '../shared/lifecycle.js';

const agentIds = new Set(['analyst', 'designer', 'intelligence', 'automation', 'executor']);

export class ActivityStore {
  constructor(directory) {
    this.directory = directory;
    this.file = path.join(directory, 'activity.json');
    this.pendingWrite = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true });
    try {
      await this.read();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await writeFile(this.file, JSON.stringify({ projects: [], runs: [] }), { flag: 'wx' });
    }
    await this.update((data) => {
      for (const run of data.runs) {
        if (run.status === 'working') {
          run.status = 'interrupted';
          run.finishedAt = new Date().toISOString();
          run.durationMs = null;
        }
      }
    });
  }

  async read() {
    const data = JSON.parse(await readFile(this.file, 'utf8'));
    if (!Array.isArray(data.projects) || !Array.isArray(data.runs)) {
      throw new Error('El registro de actividad tiene un formato inválido.');
    }
    return data;
  }

  async list() {
    await this.pendingWrite;
    const data = await this.read();
    return {
      ...data,
      runs: data.runs.map(({ handoff, ...run }) => ({ ...run, hasHandoff: Boolean(handoff), lifecycle: runLifecycle(run) })),
    };
  }

  async update(change) {
    const operation = this.pendingWrite.then(async () => {
      const data = await this.read();
      const result = change(data);
      await this.write(data);
      return result;
    });
    this.pendingWrite = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async write(data) {
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(data), { flag: 'wx' });
    try {
      await rename(temporary, this.file);
    } catch (error) {
      await unlink(temporary);
      throw error;
    }
  }

  async addProject(name, ownerId = null) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
      throw Object.assign(new Error('Escribe un nombre de proyecto de hasta 80 caracteres.'), { status: 400 });
    }
    return this.update((data) => {
      if (data.projects.some((project) => project.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())) {
        throw Object.assign(new Error('Ya existe un proyecto con ese nombre.'), { status: 409 });
      }
      const project = { id: randomUUID(), name: name.trim(), createdAt: new Date().toISOString(), ...(ownerId && { ownerId, members: [ownerId] }) };
      data.projects.push(project);
      return project;
    });
  }

  // Los miembros deciden quién ve el proyecto (el administrador y el Quality Manager ven todos).
  async setMembers(projectId, memberIds) {
    if (!Array.isArray(memberIds) || memberIds.length > 100 || memberIds.some((id) => typeof id !== 'string' || id.length > 64)) {
      throw Object.assign(new Error('La lista de miembros no es válida.'), { status: 400 });
    }
    return this.update((data) => {
      const project = data.projects.find((item) => item.id === projectId);
      if (!project) throw Object.assign(new Error('El proyecto seleccionado no existe.'), { status: 404 });
      project.members = [...new Set(memberIds)];
      return project;
    });
  }

  async removeMember(userId) {
    return this.update((data) => {
      for (const project of data.projects) if (Array.isArray(project.members)) project.members = project.members.filter((id) => id !== userId);
    });
  }

  async start(agent, projectId, analystRunId = null, designerRunId = null, createdBy = null, { allowPending = false } = {}) {
    if (!agentIds.has(agent) || (projectId !== null && typeof projectId !== 'string')) {
      throw Object.assign(new Error('Agente o proyecto inválido.'), { status: 400 });
    }
    if (analystRunId !== null && (agent !== 'designer' || typeof analystRunId !== 'string')) {
      throw Object.assign(new Error('Referencia de entrega inválida.'), { status: 400 });
    }
    if (designerRunId !== null && (!['automation', 'executor'].includes(agent) || typeof designerRunId !== 'string')) {
      throw Object.assign(new Error('Referencia de diseño inválida.'), { status: 400 });
    }
    return this.update((data) => {
      if (projectId !== null && !data.projects.some((project) => project.id === projectId)) {
        throw Object.assign(new Error('El proyecto seleccionado no existe.'), { status: 400 });
      }
      let handoff = null;
      let source = null;
      if (analystRunId !== null) {
        if (!projectId) throw Object.assign(new Error('Selecciona un proyecto para usar una entrega.'), { status: 400 });
        source = data.runs.find((item) => item.id === analystRunId);
        // Encadenado: Test Designer puede trabajar sobre una entrega que aún espera su aprobación (queda registrado y el diseño
        // no se podrá aprobar mientras la entrega no esté aprobada).
        if (!source || source.agent !== 'analyst' || source.projectId !== projectId
          || source.status !== 'completed' || !(source.review === 'approved' || (allowPending && source.review === 'pending')) || !source.handoff) {
          throw Object.assign(new Error('La entrega no está disponible, fue rechazada o no pertenece a este proyecto.'), { status: 409 });
        }
        handoff = source.handoff;
      }
      if (designerRunId !== null) {
        if (!projectId) throw Object.assign(new Error('Selecciona un proyecto para usar un diseño.'), { status: 400 });
        source = data.runs.find((item) => item.id === designerRunId);
        if (!source || source.agent !== 'designer' || source.projectId !== projectId
          || source.status !== 'completed' || source.review !== 'approved' || !source.handoff) {
          throw Object.assign(new Error('El diseño no está aprobado, disponible o no pertenece a este proyecto.'), { status: 409 });
        }
        handoff = source.handoff;
      }
      const version = ['analyst', 'designer'].includes(agent) && projectId
        ? data.runs.reduce((max, item) => item.agent === agent && item.projectId === projectId
          ? Math.max(max, item.version || 0) : max, 0) + 1
        : null;
      const run = {
        id: randomUUID(), agent, projectId, status: 'working', startedAt: new Date().toISOString(),
        finishedAt: null, durationMs: null, review: null, reportId: null,
        ...(createdBy && { createdBy: { id: createdBy.id, login: createdBy.login } }),
        ...(version !== null && { version }),
        ...(analystRunId && { analystRunId: source.id, analystVersion: source.version, analystReview: source.review }),
        ...(designerRunId && { designerRunId: source.id, designerVersion: source.version }),
      };
      data.runs.push(run);
      return { ...run, handoff };
    });
  }

  async finish(id, status, reportId = null, handoff = null, execution = null) {
    return this.update((data) => {
      const run = data.runs.find((item) => item.id === id);
      if (!run || run.status !== 'working' || !['completed', 'failed', 'cancelled'].includes(status)) {
        throw new Error('No se pudo finalizar la ejecución registrada.');
      }
      const now = Date.now();
      run.status = status;
      run.finishedAt = new Date(now).toISOString();
      run.durationMs = Math.max(0, now - Date.parse(run.startedAt));
      run.review = status === 'completed' && ['analyst', 'designer'].includes(run.agent) && run.projectId ? 'pending' : null;
      run.reportId = status === 'completed' ? reportId : null;
      if (run.agent === 'executor' && execution) run.execution = execution;
      if (status === 'completed' && ['analyst', 'designer'].includes(run.agent) && run.projectId && handoff) {
        run.handoff = handoff;
      }
      const { handoff: storedHandoff, ...metadata } = run;
      return { ...metadata, hasHandoff: Boolean(storedHandoff) };
    });
  }

  async review(id, decision, notes = '', reviewer = null, { separateApproval = false } = {}) {
    if (!['approved', 'rejected'].includes(decision)) {
      throw Object.assign(new Error('Decisión de revisión inválida.'), { status: 400 });
    }
    if (typeof notes !== 'string' || notes.length > 2000 || (decision === 'rejected' && !notes.trim())) {
      throw Object.assign(new Error('Agrega observaciones para rechazar (máximo 2000 caracteres).'), { status: 400 });
    }
    return this.update((data) => {
      const run = data.runs.find((item) => item.id === id);
      if (!run) throw Object.assign(new Error('Ejecución no encontrada.'), { status: 404 });
      if (run.review !== 'pending') {
        throw Object.assign(new Error('La entrega no está pendiente de aprobación.'), { status: 409 });
      }
      if (!run.projectId) {
        throw Object.assign(new Error('La revisión requiere un proyecto identificado.'), { status: 409 });
      }
      if (run.agent === 'analyst' && !run.handoff) {
        throw Object.assign(new Error('Esta ejecución histórica no tiene una entrega guardada; genera una nueva versión.'), { status: 409 });
      }
      // Un diseño encadenado sobre una entrega sin aprobar no se puede aprobar antes que su fuente.
      if (decision === 'approved' && run.agent === 'designer' && run.analystRunId) {
        const source = data.runs.find((item) => item.id === run.analystRunId);
        if (source && source.review !== 'approved') {
          const rejected = source.review === 'rejected';
          throw Object.assign(new Error(rejected
            ? `La entrega de QA Analyst versión ${source.version} fue rechazada: genera un diseño nuevo sobre una entrega aprobada.`
            : `Primero aprueba la entrega de QA Analyst versión ${source.version} en la que se basa este diseño.`), { status: 409 });
        }
      }
      if (decision === 'approved' && separateApproval && reviewer && run.createdBy?.id === reviewer.id) {
        throw Object.assign(new Error('Quien generó una entrega no puede aprobarla: pide a otra persona que la revise (el administrador puede actuar como otro usuario o desactivar la aprobación separada en Administración).'), { status: 403 });
      }
      run.review = decision;
      run.reviewNotes = notes.trim();
      run.reviewedAt = new Date().toISOString();
      if (reviewer) run.reviewedBy = { id: reviewer.id, login: reviewer.login };
      const { handoff, ...metadata } = run;
      return { ...metadata, hasHandoff: Boolean(handoff) };
    });
  }

  async getHandoff(id, projectId) {
    await this.pendingWrite;
    const { runs } = await this.read();
    const run = runs.find((item) => item.id === id);
    if (!projectId || !run || !['analyst', 'designer'].includes(run.agent) || run.projectId !== projectId
      || run.status !== 'completed' || !run.handoff) {
      throw Object.assign(new Error('Entrega no disponible en el proyecto seleccionado.'), { status: 404 });
    }
    return run.handoff;
  }

  async removeHandoff(id, reportDirectory) {
    const operation = this.pendingWrite.then(async () => {
      const data = await this.read();
      const run = data.runs.find((item) => item.id === id);
      if (!run || !['analyst', 'designer'].includes(run.agent) || !run.handoff) {
        throw Object.assign(new Error('Entrega guardada no encontrada.'), { status: 404 });
      }
      if (data.runs.some((item) => (item.analystRunId === id || item.designerRunId === id) && item.status === 'working')) {
        throw Object.assign(new Error('La entrega está siendo usada por otro agente.'), { status: 409 });
      }
      const original = JSON.parse(JSON.stringify(data));
      let file;
      let staged;
      if (run.reportId) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(run.reportId)) {
          throw new Error('El identificador del Excel almacenado es inválido.');
        }
        file = path.join(reportDirectory, `${run.reportId}.xlsx`);
        staged = `${file}.${randomUUID()}.deleting`;
        try {
          await rename(file, staged);
        } catch (error) {
          if (error.code === 'ENOENT') throw new Error('No se encontró el Excel; la entrega no fue eliminada.');
          throw error;
        }
      }
      delete run.handoff;
      delete run.reviewNotes;
      run.reportId = null;
      run.handoffDeletedAt = new Date().toISOString();
      try {
        await this.write(data);
      } catch (error) {
        if (staged) {
          try { await rename(staged, file); } catch (restoreError) {
            throw new Error(`No se pudo guardar ni restaurar el Excel: ${error.message}; ${restoreError.message}`);
          }
        }
        throw error;
      }
      if (staged) {
        try {
          await unlink(staged);
        } catch (error) {
          try {
            await rename(staged, file);
            await this.write(original);
          } catch (restoreError) {
            throw new Error(`No se pudo borrar ni restaurar la entrega: ${error.message}; ${restoreError.message}`);
          }
          throw new Error(`No se pudo eliminar el Excel; se restauró la entrega: ${error.message}`);
        }
      }
      return { id: run.id };
    });
    this.pendingWrite = operation.then(() => undefined, () => undefined);
    return operation;
  }

  // Quita los proyectos del hub y su historial (ejecuciones, entregas y Excel generados). No toca el framework de
  // automatización: esta clase solo conoce la actividad y la carpeta de informes de la aplicación.
  async removeAllProjects(reportDirectory) {
    const result = await this.update((data) => {
      const projectIds = new Set(data.projects.map((project) => project.id));
      if (!projectIds.size) throw Object.assign(new Error('No hay proyectos para eliminar.'), { status: 404 });
      if (data.runs.some((run) => run.status === 'working')) {
        throw Object.assign(new Error('Hay agentes trabajando; espera a que terminen para eliminar los proyectos.'), { status: 409 });
      }
      const removedRuns = data.runs.filter((run) => run.projectId && projectIds.has(run.projectId));
      const reportIds = removedRuns.map((run) => run.reportId).filter((id) => typeof id === 'string'
        && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id));
      data.runs = data.runs.filter((run) => !removedRuns.includes(run));
      data.projects = [];
      return { projects: projectIds.size, runs: removedRuns.length, reportIds };
    });
    let reports = 0;
    for (const id of result.reportIds) {
      try {
        await unlink(path.join(reportDirectory, `${id}.xlsx`));
        reports += 1;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    return { projects: result.projects, runs: result.runs, reports };
  }

  // Vacía un proyecto (o, con `null`, las ejecuciones que no pertenecen a ningún proyecto): sus ejecuciones, entregas y Excel del
  // hub. El proyecto, el framework de automatización y la biblioteca de documentos no se tocan.
  async clearProject(projectId, reportDirectory) {
    const result = await this.update((data) => {
      if (projectId !== null && !data.projects.some((project) => project.id === projectId)) throw Object.assign(new Error('El proyecto seleccionado no existe.'), { status: 404 });
      const belongs = (run) => (run.projectId ?? null) === projectId;
      if (data.runs.some((run) => belongs(run) && run.status === 'working')) {
        throw Object.assign(new Error('Hay agentes trabajando; espera a que terminen.'), { status: 409 });
      }
      const removedRuns = data.runs.filter(belongs);
      const reportIds = removedRuns.map((run) => run.reportId).filter((id) => typeof id === 'string'
        && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id));
      data.runs = data.runs.filter((run) => !belongs(run));
      return { runs: removedRuns.length, reportIds };
    });
    let reports = 0;
    for (const id of result.reportIds) {
      try {
        await unlink(path.join(reportDirectory, `${id}.xlsx`));
        reports += 1;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    return { runs: result.runs, reports };
  }

  async removeReviewNotes(id) {
    return this.update((data) => {
      const run = data.runs.find((item) => item.id === id);
      if (!run || !run.reviewNotes) {
        throw Object.assign(new Error('Observaciones no encontradas.'), { status: 404 });
      }
      delete run.reviewNotes;
      run.notesDeletedAt = new Date().toISOString();
    });
  }
}
