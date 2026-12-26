import { httpError, invalid, scenarioIdPattern, uuid } from '../http/context.js';
import { verifyBehaveRun, readRunFailures } from '../behaveSummary.js';
import { planWebDepuration } from '../webDepuration.js';
import { evidenceForExecution, listEvidence, listReportDirectories } from '../webEvidence.js';
import { listWebTags } from '../webFramework.js';
import { prepareWebProposal, publicWebChange, readWebContext } from '../webAutomation.js';

// Test Executor: lista escenarios y casos del framework, depura, prepara cambios al Excel y ejecuta las pruebas.
export function registerExecutorRoutes(app, ctx) {
  const { activityStore, frameworkDirectory, listScenarios, listCases, executeWeb, executeScenario, executeCases, proposeCases,
    validateWebChange, state, runtime, progressIdOf, reportProgress, registerProposal, record, rememberExecution } = ctx;

  app.get('/api/framework/web/tags', async (_req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    res.json(await listWebTags(frameworkDirectory));
  });

  app.get('/api/framework/web/scenarios', async (_req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    const scenarios = await listScenarios(frameworkDirectory);
    res.json(scenarios.map(({ id, name, blockedReason }) => ({ id, name, blockedReason })));
  });

  app.get('/api/framework/web/cases', async (_req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    const scenarios = await listCases(frameworkDirectory);
    res.json(scenarios.map(({ id, name, sheet, sheetDeclared, blockedReason, gherkin, cases }) => ({
      id, name, sheet, ...(sheetDeclared && { sheetDeclared: true }), blockedReason, gherkin: gherkin || '', cases: cases.map(({ id: caseId, name: caseName, index, line, execution }) => ({
        id: caseId, name: caseName, index, inFeature: Boolean(line), execution,
      })),
    })));
  });

  app.post('/api/executor/web/depuration', async (req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    const { projectId, selections } = req.body || {};
    if (typeof projectId !== 'string' || !(await activityStore.list()).projects.some((project) => project.id === projectId)) {
      invalid('Selecciona un proyecto válido.');
    }
    if (state.webRunning) throw httpError('Ya hay una operación WEB en curso.', 409);
    const plan = await planWebDepuration(frameworkDirectory, selections, { listCases, validate: validateWebChange });
    const proposalId = registerProposal({ source: 'depuration', projectId, changes: plan.changes, snapshot: plan.snapshot,
      workbookHash: plan.workbookHash, testTargets: null });
    res.json({ proposalId, changes: plan.changes.map(publicWebChange), kept: plan.kept, warnings: plan.warnings, scenarios: plan.scenarios });
  });

  app.post('/api/executor/web/proposals', async (req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    const projectId = req.body?.projectId;
    if (!projectId || !(await activityStore.list()).projects.some((project) => project.id === projectId)) {
      invalid('Selecciona un proyecto válido.');
    }
    if (state.webRunning) throw httpError('Ya hay una operación WEB en curso.', 409);
    state.webRunning = true;
    try {
      const proposal = await proposeCases(frameworkDirectory, req.body.selections);
      const context = await readWebContext(frameworkDirectory);
      if (!context.workbook || context.workbook.hash !== proposal.workbookHash) {
        throw httpError('El Excel cambió durante la preparación; actualiza la lista.', 409);
      }
      const changes = await prepareWebProposal(frameworkDirectory, context, proposal, validateWebChange);
      const proposalId = registerProposal({ projectId, source: 'executor', workbookHash: proposal.workbookHash, changes });
      res.json({ proposalId, answer: proposal.respuesta, changes: changes.map(publicWebChange) });
    } finally {
      state.webRunning = false;
    }
  });

  app.post('/api/executor/web', async (req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    if (!req.body?.projectId || req.body?.confirm !== true) invalid('Selecciona un proyecto y confirma la ejecución.');
    const hasScenario = req.body?.scenarioId !== undefined;
    const hasTag = req.body?.tag !== undefined;
    const hasSelections = req.body?.selections !== undefined;
    if (Number(hasScenario) + Number(hasTag) + Number(hasSelections) !== 1 || (hasScenario && (typeof req.body.scenarioId !== 'string'
      || !scenarioIdPattern.test(req.body.scenarioId)))) invalid('Selecciona un solo caso válido.');
    const designerRunId = req.body?.designerRunId ?? null;
    if (designerRunId !== null && (typeof designerRunId !== 'string' || !uuid.test(designerRunId))) {
      invalid('Identificador de diseño inválido.');
    }
    if (state.webRunning) throw httpError('Ya hay una ejecución WEB en curso.', 409);
    state.webRunning = true;
    let run;
    let executorTask = null;
    const streaming = hasSelections && req.get('accept')?.includes('application/x-ndjson');
    const progressId = progressIdOf(req);
    const totalCases = hasSelections && Array.isArray(req.body.selections)
      ? req.body.selections.reduce((sum, item) => sum + (Array.isArray(item?.caseIds) ? item.caseIds.length : 0), 0) : 0;
    let closedCases = 0;
    let markerTail = '';
    // El framework imprime «Word generado/cerrado» por cada caso que realmente se ejecuta.
    const trackOutput = (text) => {
      if (!totalCases) return;
      const chunk = markerTail + text;
      let end = 0;
      for (const match of chunk.matchAll(/\[LOG\] Word (generado|cerrado)/g)) {
        end = match.index + match[0].length;
        if (match[1] === 'cerrado') closedCases = Math.min(totalCases, closedCases + 1);
        reportProgress(progressId, 8 + 82 * closedCases / totalCases,
          match[1] === 'generado' ? `Ejecutando el caso ${Math.min(totalCases, closedCases + 1)} de ${totalCases}` : `Casos completados: ${closedCases} de ${totalCases}`);
      }
      markerTail = chunk.slice(end).slice(-30);
    };
    let droppedOutput = false;
    const sendEvent = (event) => {
      if (!streaming || res.destroyed || res.writableEnded) return;
      if (event.type === 'output' && res.writableLength > 128000) {
        droppedOutput = true;
        return;
      }
      if (droppedOutput) {
        res.write(`${JSON.stringify({ type: 'output', text: '\n[Parte de la salida se omitió por lentitud de conexión.]\n' })}\n`);
        droppedOutput = false;
      }
      res.write(`${JSON.stringify(event)}\n`);
    };
    try {
      const startedAt = Date.now();
      run = await activityStore.start('executor', req.body.projectId, null, designerRunId, req.principal);
      executorTask = progressId ? runtime.begin('executor', progressId) : null;
      reportProgress(progressId, 5, 'Iniciando la ejecución');
      let beforeReports = null;
      let evidenceWarning = '';
      try { beforeReports = new Set(await listReportDirectories(frameworkDirectory)); } catch (error) {
        evidenceWarning = `No se pudo identificar el reporte: ${error.message}`;
      }
      if (streaming) {
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        sendEvent({ type: 'start', executionId: run.id });
      }
      const result = hasSelections
        ? await executeCases(frameworkDirectory, req.body.selections, streaming || progressId
          ? { onOutput: (text) => { trackOutput(text); sendEvent({ type: 'output', text }); } } : undefined)
        : hasScenario
        ? await executeScenario(frameworkDirectory, req.body.scenarioId)
        : await executeWeb(frameworkDirectory, req.body.tag);
      reportProgress(progressId, 92, 'Reuniendo evidencias e informe');
      const executionId = run.id;
      let report = null;
      let evidence = [];
      if (beforeReports) {
        try {
          const created = (await listReportDirectories(frameworkDirectory)).filter((name) => !beforeReports.has(name));
          if (created.length === 1) {
            report = created[0];
            const selected = await evidenceForExecution(await listEvidence(frameworkDirectory, report), run);
            evidence = selected.files.map(({ id, name, kind }) => ({ id, name, kind }));
            if (selected.omittedPdfs) {
              evidenceWarning = `No se muestran ${selected.omittedPdfs} PDF cuya fecha de Word no permite atribuirlos a esta ejecución.`;
            }
          } else {
            evidenceWarning = created.length ? 'Se encontraron varios reportes nuevos; no se puede asociar uno con seguridad.'
              : 'No se encontró un reporte nuevo para esta ejecución.';
          }
        } catch (error) {
          evidenceWarning = `No se pudieron consultar las evidencias: ${error.message}`;
        }
      }
      const verification = hasSelections ? verifyBehaveRun(result, req.body.selections.reduce((sum, item) => sum + item.caseIds.length, 0)) : null;
      await activityStore.finish(run.id, result.exitCode === 0 ? 'completed' : 'failed', null, null,
        { ...(result.scenarios ? { scenarios: result.scenarios } : result.scenario ? { scenario: { ...result.scenario, file: result.scenario.file } } : { tag: result.tag }),
          exitCode: result.exitCode, signal: result.signal, ...(verification && { verdict: verification.status }), ...(report && { report }) });
      await record('execution.run', {
        agent: 'executor', runId: run.id, projectId: req.body.projectId, designerRunId: designerRunId ?? undefined,
        status: result.exitCode === 0 ? 'completed' : 'failed', durationMs: Date.now() - startedAt,
        detail: hasSelections ? `${totalCases} caso(s) seleccionados` : hasScenario ? 'un escenario' : `etiqueta ${String(req.body.tag).slice(0, 60)}`,
        report: report ?? undefined, exitCode: result.exitCode,
      });
      run = null;
      if (verification && verification.status !== 'aprobado') {
        verification.failures = await readRunFailures(frameworkDirectory, startedAt);
        rememberExecution(executionId, { projectId: req.body.projectId, verdict: verification.status, summary: verification.summary, failures: verification.failures });
      }
      const payload = { executionId, ...result, ...(verification && { verification }), evidence, evidenceWarning };
      reportProgress(progressId, 100, 'Completado');
      executorTask?.settle(result.exitCode === 0 ? 'completed' : 'failed', result.exitCode === 0 ? null : 'La ejecución terminó con fallos.');
      if (streaming) {
        sendEvent({ type: 'result', result: payload });
        res.end();
      } else res.json(payload);
    } catch (error) {
      let failure = error;
      executorTask?.settle('failed', error);
      if (run) {
        try { await activityStore.finish(run.id, 'failed'); } catch (recordError) {
          failure = new Error(`La ejecución falló y no pudo registrarse: ${recordError.message}. Error original: ${error.message}`);
        }
        await record('execution.run', { agent: 'executor', runId: run.id, projectId: req.body.projectId, status: 'failed', error: error.message });
      }
      if (!res.headersSent) throw failure;
      sendEvent({ type: 'error', message: failure.message });
      res.end();
    } finally {
      state.webRunning = false;
    }
  });
}
