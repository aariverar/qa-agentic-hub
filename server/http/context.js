import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveModel } from '../agentRuntime.js';
import { assertContract, isLegacyHandoff } from '../contracts.js';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const scenarioIdPattern = /^[a-f0-9]{64}$/;

export function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

export const httpError = (message, status) => Object.assign(new Error(message), { status });

const noAudit = { append: async () => ({}), list: async () => ({ total: 0, entries: [] }), verify: async () => ({ ok: true, entries: 0, head: null }) };

// Estado y utilidades compartidos por los módulos de rutas de cada agente.
export function createContext(options) {
  const { activityStore, runtime, reportDirectory, checkpoints = null } = options;
  const audit = options.audit ?? noAudit;
  // Lo que cambia mientras la aplicación corre: la operación WEB en curso y la grabación abierta.
  const state = { webRunning: false, recording: null, recordingStarting: false, recordingExpiry: null };
  const proposals = new Map();
  // Fallos de las pruebas recientes (leídos por el servidor, nunca aceptados del cliente): base de la autocorrección.
  const executions = new Map();
  const rememberExecution = (id, value) => {
    const now = Date.now();
    for (const [key, item] of executions) if (now - item.createdAt > 3600000) executions.delete(key);
    while (executions.size >= 30) executions.delete(executions.keys().next().value);
    executions.set(id, { ...value, createdAt: now });
  };

  const progressIdOf = (req) => {
    const id = req.get('x-progress-id');
    return id && uuid.test(id) ? id : null;
  };

  // El avance de cada tarea vive en el motor de agentes; el cliente lo consulta con el identificador que envió.
  function reportProgress(id, percent, label) {
    if (id) runtime.get(id)?.progress(percent, label);
  }

  // La auditoría nunca debe impedir la operación que registra: un fallo se informa en consola.
  async function record(event, data) {
    try {
      return await audit.append(event, data);
    } catch (error) {
      console.error('No se pudo escribir en la auditoría:', error.message);
      return null;
    }
  }

  async function saveReport(workbook) {
    await mkdir(reportDirectory, { recursive: true });
    const reportId = randomUUID();
    await writeFile(path.join(reportDirectory, `${reportId}.xlsx`), workbook, { flag: 'wx' });
    return reportId;
  }

  function flowTargets(changes, alignment, inherited = null) {
    const name = (file) => file.split('\\').pop();
    const files = new Set(inherited?.files);
    for (const change of changes) {
      if (change.tipo === 'texto' && /\\features\\[^\\]+\.feature$/i.test(change.ruta)) files.add(name(change.ruta));
    }
    const scenarios = [...(inherited?.scenarios || [])];
    const changedSteps = new Set(changes.filter((change) => change.tipo === 'texto' && /\\features\\steps\\[^\\]+\.py$/i.test(change.ruta))
      .map((change) => change.ruta.toLowerCase()));
    for (const item of inherited ? [] : alignment?.gherkin || []) {
      if (!changedSteps.has(String(item.archivoSteps).toLowerCase())) continue;
      for (const reference of item.referencias || []) {
        const target = { file: name(reference.archivo), name: reference.escenario };
        if (!scenarios.some((known) => known.file === target.file && known.name === target.name)) scenarios.push(target);
      }
    }
    return files.size || scenarios.length ? { files: [...files], scenarios } : null;
  }

  function registerProposal(value) {
    const now = Date.now();
    for (const [id, proposal] of proposals) if (now - proposal.createdAt > 3600000) proposals.delete(id);
    while (proposals.size >= 20) proposals.delete(proposals.keys().next().value);
    const id = randomUUID();
    proposals.set(id, { ...value, createdAt: now });
    return id;
  }

  // Las entregas con contrato se revalidan al consumirlas; las anteriores a los contratos se aceptan (compatibilidad).
  function checkInputContract(agent, handoff) {
    if (!handoff || isLegacyHandoff(handoff)) return;
    const name = agent === 'designer' ? 'analyst-handoff' : agent === 'automation' ? 'designer-handoff' : null;
    if (name) assertContract(name, handoff, 'La entrega seleccionada');
  }

  const resumeNote = (error) => {
    const { done, total } = error.resumable ?? {};
    return done ? ` Se guardó el avance (${done} ${done === 1 ? 'paso' : 'pasos'}${total ? ` de ${total}` : ''}); vuelve a enviar la misma consulta para reanudar.` : '';
  };

  // Revisión independiente (opcional y no bloqueante): si falla no se pierde el trabajo del autor; si se cancela, se propaga.
  async function runCritic(run, req, params) {
    const { askCritic } = options;
    if (!askCritic || req.body?.independentReview === false) return null;
    const { task } = run;
    run.progress(Math.max(task.percent, 84), 'Revisión independiente');
    const base = { agent: 'critic', runId: run.id, taskId: task.id, projectId: run.projectId, detail: params.kind };
    try {
      const report = await askCritic({ ...params, parent: task });
      const count = (severity) => report.objeciones.filter((item) => item.severidad === severity).length;
      await record('critic.finished', {
        ...base, status: report.veredicto, model: report.meta.modelsUsed.join(', ') || report.meta.requestedModel,
        modelsUsed: report.meta.modelsUsed, generatorModels: report.meta.generatorModels, independent: report.meta.independent,
        objections: { total: report.objeciones.length, alta: count('alta'), media: count('media'), baja: count('baja') },
        findings: report.objeciones.slice(0, 50).map(({ id, severidad, tipo, referencia, origen }) => ({ id, severidad, tipo, referencia, origen })),
        skills: report.meta.skills, tools: report.meta.tools,
      });
      return report;
    } catch (error) {
      if (task.cancelRequested || error.code === 'task_cancelled') throw error;
      await record('critic.failed', { ...base, error: error.message });
      return { error: `No se pudo completar la revisión independiente: ${error.message}`, veredicto: null, objeciones: [] };
    }
  }

  const toolsUsed = (task) => {
    const summary = task.toolSummary();
    return summary.total ? summary : undefined;
  };

  // Ejecuta la tarea de un agente con el ciclo de vida común: registro de actividad, motor de agentes, cancelación,
  // avance guardado y auditoría.
  async function tracked(agent, req, res, execute) {
    if (agent === 'designer' && Object.hasOwn(req.body || {}, 'analystInput')) {
      invalid('Selecciona una versión aprobada por su identificador; no envíes una entrega directamente.');
    }
    const analystRunId = agent === 'designer' ? req.body?.analystRunId ?? null : null;
    const designerRunId = agent === 'automation' ? req.body?.designerRunId ?? null : null;
    if (analystRunId !== null && (typeof analystRunId !== 'string' || !uuid.test(analystRunId))) {
      invalid('Identificador de entrega inválido.');
    }
    if (designerRunId !== null && (typeof designerRunId !== 'string' || !uuid.test(designerRunId))) {
      invalid('Identificador de diseño inválido.');
    }
    const task = runtime.begin(agent, progressIdOf(req) ?? randomUUID());
    let run;
    try {
      run = await activityStore.start(agent, req.body?.projectId ?? null, analystRunId, designerRunId, req.principal,
        { allowPending: agent === 'designer' && req.body?.allowPending === true });
    } catch (error) {
      task.settle('failed', error);
      throw error;
    }
    run.progress = (percent, label) => task.progress(percent, label);
    run.agentRun = task.run;
    run.task = task;
    await runtime.resolveSkills(task);
    // El avance guardado solo se reutiliza con las mismas skills: si cambian, el resultado podría ser distinto.
    run.checkpoint = checkpoints?.scope(agent, run.projectId, { skills: task.skillSet?.fingerprint ?? null }) ?? null;
    const base = { agent, runId: run.id, taskId: task.id, projectId: run.projectId, analystRunId: analystRunId ?? undefined, designerRunId: designerRunId ?? undefined };
    const skillRecord = () => task.skillSet?.skills.map(({ name, version, sha256, source }) => ({ name, version, sha256, source }));
    await record('task.started', { ...base, model: resolveModel(task.definition, runtime.env), skills: skillRecord() });
    // Si el navegador cierra la conexión antes de la respuesta, se cancela el trabajo pendiente.
    res.on('close', () => {
      if (res.writableEnded) return;
      try { task.cancel('conexión cerrada'); } catch { /* el agente ya no admite cancelar */ }
    });
    const finished = (status, extra = {}) => record('task.finished', {
      ...base, status, model: resolveModel(task.definition, runtime.env), modelsUsed: [...task.models],
      skills: skillRecord(), skillsInvoked: task.skillsInvoked.size ? [...task.skillsInvoked] : undefined,
      calls: task.calls, retries: task.retries, durationMs: Date.now() - task.startedAt, tools: toolsUsed(task), ...extra,
    });
    run.progress(3, 'Preparando la consulta');
    let result;
    try {
      checkInputContract(agent, run.handoff);
      result = await execute(run);
    } catch (error) {
      const cancelled = task.cancelRequested || error.code === 'task_cancelled';
      const note = resumeNote(error);
      task.settle(cancelled ? 'cancelled' : 'failed', error);
      await finished(cancelled ? 'cancelled' : 'failed', { error: cancelled ? undefined : error.message, resumableSteps: error.resumable?.done });
      try {
        await activityStore.finish(run.id, cancelled ? 'cancelled' : 'failed');
      } catch (recordError) {
        throw new Error(`La consulta falló y no se pudo registrar: ${recordError.message}`);
      }
      if (cancelled) throw Object.assign(new Error(`La tarea fue cancelada.${note}`), { status: 409, code: 'task_cancelled' });
      error.message += note;
      throw error;
    }
    run.progress(98, 'Guardando el resultado');
    try {
      await activityStore.finish(run.id, 'completed', result.reportId || null, result.handoff || null);
    } catch (error) {
      task.settle('failed', error);
      await finished('failed', { error: error.message });
      throw new Error(`La consulta terminó, pero no se pudo registrar su resultado: ${error.message}`);
    }
    task.settle('completed');
    await finished('completed', {
      reportId: result.reportId || undefined,
      sources: result.sources?.map(({ documentId, name, location }) => ({ documentId, name, location })),
      files: result.changes?.map(({ ruta, tipo, operacion }) => ({ ruta, tipo, operacion })),
      detail: result.contractWarnings?.length ? `Entrega con advertencias: ${result.contractWarnings.join(' | ')}` : undefined,
    });
    res.json(agent === 'intelligence' ? result : { ...result, executionId: run.id, version: run.version ?? null });
  }

  return { ...options, audit, record, runCritic, state, proposals, executions, rememberExecution, progressIdOf, reportProgress, saveReport, flowTargets, registerProposal, tracked };
}
