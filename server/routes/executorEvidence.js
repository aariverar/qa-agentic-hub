import path from 'node:path';
import { httpError, invalid, scenarioIdPattern, uuid } from '../http/context.js';
import { evidenceForExecution, listEvidence, listReportAssets } from '../webEvidence.js';

// Informes y evidencias (Word/PDF) de las ejecuciones del Test Executor.
export function registerEvidenceRoutes(app, ctx) {
  const { activityStore, frameworkDirectory } = ctx;

  async function reportForRun(runId) {
    if (!uuid.test(runId)) invalid('Identificador de ejecución inválido.');
    const { runs } = await activityStore.list();
    const run = runs.find((item) => item.id === runId && item.agent === 'executor');
    if (!run?.execution?.report) throw httpError('No hay reporte asociado a esta ejecución.', 404);
    return run;
  }

  async function evidenceForRun(runId) {
    const run = await reportForRun(runId);
    return evidenceForExecution(await listEvidence(frameworkDirectory, run.execution.report), run);
  }

  app.get('/api/executor/web/runs/:runId/report-assets', async (req, res) => {
    const run = await reportForRun(req.params.runId);
    const files = await listReportAssets(frameworkDirectory, run.execution.report);
    res.setHeader('Cache-Control', 'no-store');
    res.json(files.map(({ id, name }) => ({ id, name })));
  });

  app.get('/api/executor/web/runs/:runId/report-assets/:fileId', async (req, res) => {
    if (!scenarioIdPattern.test(req.params.fileId)) invalid('Identificador de recurso inválido.');
    const run = await reportForRun(req.params.runId);
    const files = await listReportAssets(frameworkDirectory, run.execution.report);
    const file = files.find((item) => item.id === req.params.fileId);
    if (!file) throw httpError('El recurso del informe no está disponible.', 404);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(file.file, path.basename(file.file));
  });

  app.get('/api/executor/web/runs/:runId/evidence', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { files, omittedPdfs } = await evidenceForRun(req.params.runId);
    res.setHeader('X-Omitted-Pdfs', String(omittedPdfs));
    res.json(files.map(({ id, name, kind }) => ({ id, name, kind })));
  });

  app.get('/api/executor/web/runs/:runId/evidence/:fileId', async (req, res) => {
    if (!uuid.test(req.params.runId) || !scenarioIdPattern.test(req.params.fileId)) invalid('Identificador de evidencia inválido.');
    const { files } = await evidenceForRun(req.params.runId);
    const file = files.find((item) => item.id === req.params.fileId);
    if (!file) throw httpError('La evidencia ya no está disponible.', 404);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(file.file, file.name);
  });
}
