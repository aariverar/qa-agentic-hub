import { buildTraceability } from '../traceability.js';
import { httpError, invalid, uuid } from '../http/context.js';

// Trazabilidad requerimiento → caso → feature → ejecución → defecto de un proyecto, y registro de defectos externos.
export function registerTraceRoutes(app, ctx) {
  const { activityStore, traceStore, record } = ctx;
  const projectOf = async (projectId) => {
    if (typeof projectId !== 'string' || !(await activityStore.list()).projects.some((project) => project.id === projectId)) invalid('Selecciona un proyecto válido.');
    return projectId;
  };

  app.get('/api/trace', async (req, res) => {
    const projectId = await projectOf(req.query.projectId);
    const { runs } = await activityStore.list();
    const trace = traceStore ? await traceStore.read() : { features: [], defects: [] };
    res.set('Cache-Control', 'no-store').json(await buildTraceability({
      runs, trace, projectId, getHandoff: (id) => activityStore.getHandoff(id, projectId),
    }));
  });

  app.post('/api/trace/defects', async (req, res) => {
    if (!traceStore) throw httpError('La trazabilidad no está configurada.', 503);
    const { executionId, key, title, url } = req.body || {};
    const projectId = await projectOf(req.body?.projectId);
    const { runs } = await activityStore.list();
    if (typeof executionId !== 'string' || !uuid.test(executionId)
      || !runs.some((run) => run.id === executionId && run.agent === 'executor' && run.projectId === projectId)) {
      invalid('Selecciona una ejecución del proyecto.');
    }
    const defect = await traceStore.addDefect({ projectId, executionId, key, title, url });
    await record('trace.defect.registered', { agent: 'executor', projectId, runId: executionId, detail: `${defect.key}: ${defect.title}` });
    res.status(201).json(defect);
  });

  app.delete('/api/trace/defects/:id', async (req, res) => {
    if (!traceStore) throw httpError('La trazabilidad no está configurada.', 503);
    if (!uuid.test(req.params.id)) invalid('Identificador inválido.');
    const defect = await traceStore.removeDefect(req.params.id);
    await record('trace.defect.removed', { agent: 'executor', projectId: defect.projectId, runId: defect.executionId, detail: defect.key });
    res.status(204).end();
  });
}
