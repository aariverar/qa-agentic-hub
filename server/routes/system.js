import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { httpError, invalid, uuid } from '../http/context.js';
import { filterActivity } from '../http/principal.js';

// Agentes, tareas en curso, proyectos, historial, aprobación de entregas e informes Excel.
export function registerSystemRoutes(app, ctx) {
  const { runtime, activityStore, reportDirectory, record, authStore, traceStore, checkpoints } = ctx;

  app.get('/api/agents', (_req, res) => {
    res.json(runtime.catalog());
  });

  // Skills vigentes de cada agente (las que se entregarían a Copilot ahora), con su versión, huella y origen.
  app.get('/api/skills', async (_req, res) => {
    const result = [];
    for (const definition of Object.values(runtime.definitions)) {
      if (!definition.skills?.sources.length) continue;
      const resolved = runtime.skills ? await runtime.skills.resolve(definition).catch((error) => ({ skills: [], warnings: [error.message] })) : null;
      result.push({
        agent: definition.id, label: definition.label, kind: definition.kind, enabled: Boolean(resolved && definition.kind === 'llm'),
        repositories: [...new Set(definition.skills.sources.map((source) => source.repo))],
        skills: resolved?.skills ?? [], warnings: resolved?.warnings ?? [], fingerprint: resolved?.fingerprint ?? null,
      });
    }
    res.set('Cache-Control', 'no-store').json(result);
  });

  app.get('/api/tasks', (_req, res) => {
    res.json(runtime.list());
  });

  app.get('/api/tasks/:id', (req, res) => {
    const task = runtime.get(req.params.id);
    if (!uuid.test(req.params.id) || !task) throw httpError('Tarea no encontrada.', 404);
    res.json(task.snapshot({ events: true }));
  });

  app.post('/api/tasks/:id/:action', async (req, res) => {
    const task = uuid.test(req.params.id) ? runtime.get(req.params.id) : null;
    if (!task || !['pause', 'resume', 'cancel'].includes(req.params.action)) throw httpError('Tarea o acción no encontrada.', 404);
    task[req.params.action]();
    await record(`task.${req.params.action}`, { agent: task.agent, taskId: task.id });
    res.json(task.snapshot());
  });

  app.get('/api/progress/:id', (req, res) => {
    if (!uuid.test(req.params.id)) invalid('Identificador de progreso inválido.');
    const task = runtime.get(req.params.id);
    const idle = { pause: false, resume: false, cancel: false };
    const { percent = 0, progressLabel = '', state = 'unknown', actions = idle } = task?.snapshot() ?? {};
    res.set('Cache-Control', 'no-store').json({ percent, label: progressLabel, state, actions });
  });

  app.get('/api/activity', async (req, res) => {
    res.json(filterActivity(req.principal, await activityStore.list()));
  });

  app.post('/api/projects', async (req, res) => {
    const project = await activityStore.addProject(req.body?.name, req.principal.id);
    await record('project.created', { projectId: project.id, detail: project.name });
    res.status(201).json(project);
  });

  // Quién ve el proyecto. Con una lista vacía solo lo ven el administrador y el Quality Manager.
  app.put('/api/projects/:id/members', async (req, res) => {
    if (!uuid.test(req.params.id)) invalid('Identificador de proyecto inválido.');
    const members = req.body?.members;
    if (authStore && Array.isArray(members)) {
      const known = new Set([ctx.owner.id, ...(await authStore.users()).filter((user) => user.active).map((user) => user.id)]);
      if (members.some((id) => !known.has(id))) invalid('Uno de los miembros no existe o está desactivado.');
    }
    const project = await activityStore.setMembers(req.params.id, members);
    await record('project.members', { projectId: project.id, detail: `${project.members.length} miembro(s)` });
    res.json(project);
  });

  // Vacía el proyecto: ejecuciones, entregas, Excel, vínculos de trazabilidad, defectos y avance guardado. Conserva el proyecto, sus
  // miembros, el framework de automatización y la biblioteca de documentos.
  app.post('/api/projects/:id/clear', async (req, res) => {
    if (!uuid.test(req.params.id)) invalid('Identificador de proyecto inválido.');
    if (req.body?.confirm !== true || req.body?.reconfirm !== true) invalid('Confirma dos veces la limpieza del proyecto.');
    const projectId = req.params.id;
    const { runs, reports } = await activityStore.clearProject(projectId, reportDirectory);
    const trace = traceStore ? await traceStore.clearProject(projectId) : { features: 0, defects: 0 };
    const checkpointsRemoved = checkpoints ? await checkpoints.clearProject(projectId) : 0;
    for (const [id, proposal] of ctx.proposals) if (proposal.projectId === projectId) ctx.proposals.delete(id);
    for (const [id, execution] of ctx.executions) if (execution.projectId === projectId) ctx.executions.delete(id);
    const result = { runs, reports, features: trace.features, defects: trace.defects, checkpoints: checkpointsRemoved };
    await record('project.cleared', { projectId, detail: `${runs} ejecución(es), ${reports} Excel, ${trace.features} vínculo(s) de features, ${trace.defects} defecto(s), ${checkpointsRemoved} avance(s) guardado(s)` });
    res.json(result);
  });

  // Ejecuciones que no pertenecen a ningún proyecto (se hicieron sin proyecto activo). No se pueden aprobar ni transferir.
  app.post('/api/activity/unassigned/clear', async (req, res) => {
    if (req.body?.confirm !== true || req.body?.reconfirm !== true) invalid('Confirma dos veces la limpieza de las ejecuciones sin proyecto.');
    const { runs, reports } = await activityStore.clearProject(null, reportDirectory);
    await record('activity.unassigned.cleared', { detail: `${runs} ejecución(es) sin proyecto, ${reports} Excel` });
    res.json({ runs, reports, features: 0, defects: 0, checkpoints: checkpoints ? await checkpoints.clearProject(null) : 0 });
  });

  app.delete('/api/projects', async (req, res) => {
    if (req.body?.confirm !== true || req.body?.reconfirm !== true) {
      return invalid('Confirma dos veces la eliminación de todos los proyectos.');
    }
    const result = await activityStore.removeAllProjects(reportDirectory);
    await record('project.deleted', { detail: `${result.projects} proyecto(s), ${result.runs} ejecución(es), ${result.reports} Excel` });
    res.json(result);
  });

  app.patch('/api/executions/:id/review', async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Identificador de ejecución inválido.' });
    const run = await activityStore.review(req.params.id, req.body?.decision, req.body?.notes ?? '', req.principal,
      { separateApproval: req.auth.policy.separateApproval === true });
    await record('review.decided', {
      agent: run.agent, runId: run.id, projectId: run.projectId, status: run.review, version: run.version,
      detail: run.reviewNotes ? `con observaciones (${run.reviewNotes.length} caracteres)` : 'sin observaciones',
    });
    res.json(run);
  });

  app.get('/api/executions/:id/handoff', async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Identificador de ejecución inválido.' });
    res.json(await activityStore.getHandoff(req.params.id, req.query.projectId));
  });

  app.delete('/api/executions/:id/handoff', async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Identificador de ejecución inválido.' });
    await activityStore.removeHandoff(req.params.id, reportDirectory);
    await record('handoff.deleted', { runId: req.params.id });
    res.status(204).end();
  });

  app.delete('/api/executions/:id/notes', async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Identificador de ejecución inválido.' });
    await activityStore.removeReviewNotes(req.params.id);
    await record('notes.deleted', { runId: req.params.id });
    res.status(204).end();
  });

  app.get('/api/reports/:id', async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Identificador de informe inválido.' });
    const file = path.join(reportDirectory, `${req.params.id}.xlsx`);
    try {
      const buffer = await readFile(file);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="analisis-qa.xlsx"');
      res.send(buffer);
    } catch (error) {
      if (error.code === 'ENOENT') return res.status(404).json({ error: 'Informe no encontrado.' });
      throw error;
    }
  });
}
