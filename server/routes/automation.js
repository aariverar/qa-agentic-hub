import { buildNewFlow } from '../automationFlow.js';
import { validDraftFiles } from '../automation.js';
import { inspectBehaveAlignment } from '../behaveAlignment.js';
import { httpError, invalid, uuid } from '../http/context.js';
import { applyWebChange, prepareWebProposal, publicWebChange, readWebContext, readWebReviewContext } from '../webAutomation.js';
import { saveWebDraft } from '../webFramework.js';
import { excelScope, frameworkScope, reportsScope } from '../toolScopes.js';
import { featureOf } from '../traceability.js';
import { validateRecordedSteps } from '../webRecorder.js';
import { buildCaseBrief, checklistOf, linkCoverage } from '../../shared/caseBrief.js';

// Automation Engineer: propone cambios al framework (feature, steps, pages y Excel); cada cambio se aprueba por separado.
export function registerAutomationRoutes(app, ctx) {
  const { activityStore, frameworkDirectory, askAutomation, askFrameworkReview, validateWebChange, listCases, state, proposals,
    flowTargets, registerProposal, tracked, record, traceStore, runCritic, executions } = ctx;

  app.post('/api/automation', (req, res) => tracked('automation', req, res, async (run) => {
    if (!frameworkDirectory || !askAutomation) throw httpError('Automation Engineer no está configurado.', 503);
    if (!run.projectId) invalid('Selecciona un proyecto.');
    let recordedSteps = null;
    if (req.body?.recordedSteps !== undefined) {
      if (req.body?.recordingReviewed !== true) invalid('Revisa y confirma la grabación antes de usarla.');
      recordedSteps = validateRecordedSteps(req.body.recordedSteps).filter((step) => !step.skip);
      if (!recordedSteps.some((step) => step.action !== 'navigate')) invalid('La grabación debe incluir al menos una interacción.');
    }
    if (!run.handoff && !recordedSteps) invalid('Selecciona un diseño aprobado o revisa una grabación.');
    if (req.body?.consent !== true) invalid('Autoriza el envío de la información y los archivos de código a Copilot.');
    const caseId = req.body?.caseId ?? '';
    if (typeof caseId !== 'string' || caseId.length > 80
      || (caseId && !run.handoff?.casos?.some((item) => item.id === caseId))) {
      invalid('El identificador del caso no corresponde al diseño aprobado.');
    }
    const additionalContext = req.body?.additionalContext ?? '';
    if (typeof additionalContext !== 'string' || additionalContext.length > 4000) {
      invalid('La información adicional debe tener hasta 4000 caracteres.');
    }
    const expectedResult = req.body?.expectedResult ?? '';
    if (typeof expectedResult !== 'string' || expectedResult.length > 2000) {
      invalid('El resultado esperado debe tener hasta 2000 caracteres.');
    }
    // Guía por caso: lo que el caso no define lo responde la persona; el servidor recalcula la ficha y no confía en la del cliente.
    const caseAnswers = req.body?.caseAnswers ?? {};
    if (!caseAnswers || typeof caseAnswers !== 'object' || Array.isArray(caseAnswers)
      || Object.entries(caseAnswers).some(([key, value]) => !['pasos', 'resultado', 'datos', 'acceso'].includes(key) || typeof value !== 'string' || value.length > 2000)) {
      invalid('Las respuestas sobre el caso no son válidas.');
    }
    const guided = req.body?.caseGuided === true;
    const caseRow = caseId ? run.handoff?.casos?.find((item) => item.id === caseId) : null;
    if (guided && !caseRow) invalid('La guía por caso necesita elegir un caso del diseño aprobado.');
    const brief = guided ? buildCaseBrief(caseRow, caseAnswers) : null;
    if (brief && !brief.listo) {
      invalid(`Responde antes lo que el caso no define: ${brief.preguntas.filter((item) => item.bloqueante).map((item) => item.id).join(', ')}.`);
    }
    const caseSteps = brief ? checklistOf(brief).map((entry) => entry.texto) : null;
    const flowOptions = { title: '', caseSteps, brief };
    const goal = expectedResult.trim() || brief?.resultado || '';
    const caseContext = [additionalContext.trim(), brief?.datos && `Datos del caso: ${brief.datos}`, brief?.acceso && `Acceso y punto de partida: ${brief.acceso}`]
      .filter(Boolean).join('\n').slice(0, 4000);
    const focus = req.body?.focus;
    const scenarioTitle = req.body?.scenarioTitle ?? '';
    if (typeof scenarioTitle !== 'string' || scenarioTitle.length > 100) invalid('El nombre del escenario debe tener hasta 100 caracteres.');
    if (focus !== undefined && focus !== 'feature') invalid('El enfoque solicitado no es válido.');
    run.progress(8, 'Leyendo el framework WEB');
    const context = await readWebContext(frameworkDirectory);
    const framework = {
      archivos: context.files.map(({ ruta, contenido }) => ({ ruta, contenido })),
      excel: context.workbook ? { ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', hojas: context.workbook.sheets } : null,
    };
    const checkAlignment = (value) => inspectBehaveAlignment(frameworkDirectory, context, value.cambios);
    // Lectura por herramientas (solo lectura, acotada a estos archivos): QA_HUB_TOOLS=off vuelve a enviar todo el framework como texto.
    const toolkit = process.env.QA_HUB_TOOLS === 'off' ? null
      : run.task.setToolScope({ framework: frameworkScope(context), excel: excelScope(context) });
    const proposalOptions = { focus, onProgress: run.progress, toolMode: Boolean(toolkit?.names.length), scenarioTitle: scenarioTitle.trim(), caseSteps, brief };
    let proposal;
    let changes;
    const prepare = async (candidate) => {
      run.progress(88, 'Validando los archivos propuestos');
      return prepareWebProposal(frameworkDirectory, context, candidate, validateWebChange);
    };
    try {
      proposal = await askAutomation(run.handoff, framework, caseId, caseContext, recordedSteps, goal, run.agentRun, checkAlignment, proposalOptions);
      changes = await prepare(proposal);
    } catch (error) {
      if (!recordedSteps || error.status) throw error;
      proposal = buildNewFlow(recordedSteps, framework, `La propuesta del agente no se pudo preparar (${error.message}); se generó el flujo nuevo directamente desde la grabación.`, { ...flowOptions, title: scenarioTitle });
      if (!proposal) throw error;
      changes = await prepare(proposal);
    }
    if (recordedSteps && changes.some((change) => change.validacion && !change.validacion.ok)) {
      const direct = buildNewFlow(recordedSteps, framework, 'La propuesta del agente tenía errores de sintaxis; se generó el flujo nuevo directamente desde la grabación.', { ...flowOptions, title: scenarioTitle });
      const prepared = direct ? await prepare(direct).catch(() => null) : null;
      if (prepared && prepared.every((change) => !change.validacion || change.validacion.ok)) {
        proposal = direct;
        changes = prepared;
      }
    }
    if (recordedSteps) {
      const priority = (change) => change.tipo === 'excel' ? 0
        : /\\features\\[^\\]+\.feature$/i.test(change.ruta) ? 1
          : /\\features\\steps\\/i.test(change.ruta) ? 2 : 3;
      changes.sort((a, b) => priority(a) - priority(b));
    }
    run.progress(94, 'Comparando la propuesta con el framework');
    const alignment = await inspectBehaveAlignment(frameworkDirectory, context, changes);
    const testTargets = flowTargets(changes, alignment);
    const proposalId = registerProposal({ projectId: run.projectId, designerRunId: run.designerRunId, caseId: caseId || null, changes, testTargets });
    const files = changes.filter((change) => change.tipo === 'texto')
      .map((change) => ({ nombre: change.ruta.split('\\').pop(), contenido: change.contenido }));
    const review = await runCritic(run, req, {
      kind: 'automation', changes, alignment, expectedResult: goal,
      caseSummary: run.handoff?.casos?.find((item) => item.id === caseId) ?? null,
      scope: { framework: frameworkScope(context), excel: excelScope(context) },
    });
    return {
      answer: proposal.respuesta, proposalId, changes: changes.map(publicWebChange), review,
      consulted: framework.archivos.map((file) => file.ruta), excel: framework.excel,
      files: validDraftFiles(files) ? files : [], designerRunId: req.body.designerRunId, caseId,
      alignment, planDatos: proposal.planDatos || null, siguientesPasos: proposal.siguientesPasos ?? null,
      testable: Boolean(testTargets),
      caseBrief: brief, caseCoverage: brief && recordedSteps ? linkCoverage(brief, recordedSteps) : null,
    };
  }));

  // Revisión del framework con el agente: la comparten la revisión manual y la autocorrección tras una prueba fallida.
  async function reviewFlow(req, run, { conversation, linked, extra = {}, scope = null }) {
    run.progress(8, 'Leyendo el código del framework');
    const context = await readWebReviewContext(frameworkDirectory);
    run.progress(14, 'Comparando features, steps, pages y Excel');
    const framework = {
      archivos: context.files.map(({ ruta, contenido }) => ({ ruta, contenido })),
      excel: context.workbook ? { ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', hojas: context.workbook.sheets } : null,
      comparacion_estatica: await inspectBehaveAlignment(frameworkDirectory, context, []),
    };
    if (scope) run.task.setToolScope(scope);
    run.progress(25, 'Revisando el framework con Copilot');
    const proposal = await askFrameworkReview(framework, conversation, run.agentRun);
    run.progress(88, 'Validando los cambios propuestos');
    const changes = await prepareWebProposal(frameworkDirectory, context, proposal, validateWebChange, { review: true });
    run.progress(94, 'Comparando la propuesta con el framework');
    const alignment = await inspectBehaveAlignment(frameworkDirectory, context, changes);
    const snapshot = Object.fromEntries(context.files.map((file) => [file.ruta, file.hash]));
    if (linked !== undefined && (typeof linked !== 'string' || !uuid.test(linked))) invalid('Identificador de flujo inválido.');
    const flow = linked ? proposals.get(linked) : null;
    const inherited = flow && flow.projectId === run.projectId && flow.testTargets && Date.now() - flow.createdAt <= 3600000
      ? flow.testTargets : null;
    const testTargets = flowTargets(changes, alignment, inherited ?? { files: [], scenarios: [] });
    const proposalId = registerProposal({ source: 'review', projectId: run.projectId, changes, snapshot,
      workbookHash: context.workbook?.hash ?? null, testTargets: inherited ? testTargets : null, ...extra });
    const review = await runCritic(run, req, {
      kind: 'automation', changes, alignment,
      scope: { framework: frameworkScope(context), excel: excelScope(context) },
    });
    return { flow, payload: { mode: 'review', answer: proposal.respuesta, proposalId, changes: changes.map(publicWebChange), review,
      consulted: framework.archivos.map((file) => file.ruta), excel: framework.excel, files: [],
      siguientesPasos: proposal.siguientesPasos ?? null, alignment, testable: Boolean(inherited && testTargets) } };
  }

  app.post('/api/automation/review', (req, res) => tracked('automation', req, res, async (run) => {
    if (!frameworkDirectory || !askFrameworkReview) throw httpError('La revisión del framework no está configurada.', 503);
    if (!run.projectId) invalid('Selecciona un proyecto.');
    if (req.body?.consent !== true) invalid('Autoriza el envío del código WEB y la conversación a Copilot para la revisión.');
    const messages = req.body?.messages === undefined ? [] : req.body.messages;
    if (!Array.isArray(messages) || messages.length > 11
      || (messages.length > 0 && messages.length % 2 !== 1)
      || messages.some((message, index) => (
        !message || message.role !== (index % 2 === 0 ? 'user' : 'assistant')
        || typeof message.content !== 'string' || !message.content.trim()
        || message.content.length > (message.role === 'user' ? 4000 : 20000)
      ))) {
      invalid('La conversación de revisión no tiene un formato válido o excede los límites.');
    }
    const conversation = messages.map(({ role, content }) => ({ role, content }));
    return (await reviewFlow(req, run, { conversation, linked: req.body?.flowProposalId })).payload;
  }));

  // Autocorrección: tras una prueba fallida el agente lee el error, propone la reparación y el usuario la aprueba cambio por cambio.
  // El servidor limita los intentos y exige una ejecución nueva y fallida para cada uno.
  app.post('/api/automation/repair', (req, res) => tracked('automation', req, res, async (run) => {
    if (!frameworkDirectory || !askFrameworkReview) throw httpError('La revisión del framework no está configurada.', 503);
    const { proposalId, executionId, consent } = req.body ?? {};
    if (!run.projectId) invalid('Selecciona un proyecto.');
    if (consent !== true) invalid('Autoriza el envío del código WEB y del error de la prueba a Copilot.');
    if (typeof proposalId !== 'string' || !uuid.test(proposalId) || typeof executionId !== 'string' || !uuid.test(executionId)) {
      invalid('Indica la propuesta probada y la ejecución que falló.');
    }
    const proposal = proposals.get(proposalId);
    if (!proposal || proposal.projectId !== run.projectId || Date.now() - proposal.createdAt > 3600000 || !proposal.testTargets) {
      throw httpError('La propuesta expiró, no pertenece a este proyecto o no define un flujo que probar.', 409);
    }
    const execution = executions.get(executionId);
    if (!execution || execution.projectId !== run.projectId) throw httpError('La ejecución no está disponible; vuelve a probar el flujo.', 409);
    if (execution.repaired) throw httpError('Esa ejecución ya se usó para una corrección; prueba el flujo otra vez.', 409);
    const rootId = proposal.repair?.rootId ?? proposalId;
    const root = proposals.get(rootId);
    if (!root) throw httpError('La cadena de correcciones expiró. Genera otra propuesta.', 409);
    root.repair ??= { max: Math.min(Math.max(Number(req.body.maxAttempts) || 2, 1), 3), attempts: 0, executionIds: [] };
    if (root.repair.attempts >= root.repair.max) {
      throw httpError(`Se alcanzó el máximo de ${root.repair.max} intento(s) de autocorrección. Revisa los fallos y corrige manualmente o vuelve a grabar.`, 409);
    }
    const additional = req.body.additionalContext ?? '';
    if (typeof additional !== 'string' || additional.length > 1500) invalid('La información adicional debe tener hasta 1500 caracteres.');
    execution.repaired = true;
    root.repair.attempts += 1;
    root.repair.executionIds.push(executionId);
    const attempt = root.repair.attempts;
    const failures = execution.failures.map((item) => `- ${item.scenario} · ${item.step}: ${item.error}`).join('\n') || 'sin detalle disponible';
    const text = `La prueba del flujo no pasó (veredicto: ${execution.verdict}). Este es el intento de corrección ${attempt} de ${root.repair.max}.
Lee el error y repara únicamente lo necesario en features, steps, pages u Objects con una causa sustentada; no cambies el Excel ni propongas eliminar archivos. Si la causa es un dato del Excel, un selector no observado o falta información, no la inventes: explícala en siguientesPasos. Los datos se leen del Excel, nunca de literales de la grabación.
Pasos fallidos:\n${failures}${additional.trim() ? `\nInformación del usuario: ${additional.trim()}` : ''}`.slice(0, 4000);
    await record('repair.attempt', {
      agent: 'automation', runId: run.id, taskId: run.task.id, projectId: run.projectId, proposalId, executionId,
      detail: `intento ${attempt} de ${root.repair.max} · ${execution.failures.length} fallo(s)`,
    });
    const reports = Object.fromEntries(root.repair.executionIds.map((id) => [id, {
      summary: { estado: executions.get(id)?.verdict, fallos: executions.get(id)?.failures.length },
      read: async () => ({ veredicto: executions.get(id)?.verdict, resumen: executions.get(id)?.summary, fallos: executions.get(id)?.failures }),
    }]));
    let result;
    try {
      result = await reviewFlow(req, run, {
        conversation: [{ role: 'user', content: text }], linked: proposalId,
        extra: { designerRunId: proposal.designerRunId, caseId: proposal.caseId, repair: { rootId, attempt, max: root.repair.max } },
        scope: { reports: reportsScope(reports) },
      });
    } catch (error) {
      // Un intento que no llegó a proponer nada no se descuenta.
      execution.repaired = false;
      root.repair.attempts -= 1;
      root.repair.executionIds.pop();
      throw error;
    }
    return { ...result.payload, repair: { attempt, max: root.repair.max, remaining: root.repair.max - attempt } };
  }));

  app.post('/api/automation/proposals/:proposalId/changes/:changeId/apply', async (req, res) => {
    const { proposalId, changeId } = req.params;
    if (!uuid.test(proposalId) || !uuid.test(changeId) || req.body?.confirm !== true || !req.body?.projectId) {
      invalid('Confirma el cambio individual y selecciona su proyecto.');
    }
    const proposal = proposals.get(proposalId);
    if (!proposal || Date.now() - proposal.createdAt > 3600000 || proposal.projectId !== req.body.projectId) {
      throw httpError('La propuesta expiró o no pertenece a este proyecto. Genera otra.', 409);
    }
    const { runs, projects } = await activityStore.list();
    if (proposal.source === 'executor') {
      if (!projects.some((project) => project.id === proposal.projectId)) throw httpError('El proyecto ya no está disponible.', 409);
      const current = await readWebContext(frameworkDirectory);
      if (!current.workbook || current.workbook.hash !== proposal.workbookHash) {
        throw httpError('El Excel cambió desde la propuesta; actualiza la lista y prepara otra.', 409);
      }
    } else if (!proposal.designerRunId && !projects.some((project) => project.id === proposal.projectId)) {
      throw httpError('El proyecto ya no está disponible.', 409);
    } else if (proposal.designerRunId && !runs.some((run) => run.id === proposal.designerRunId && run.agent === 'designer'
      && run.projectId === proposal.projectId && run.status === 'completed'
      && run.review === 'approved' && run.hasHandoff)) {
      throw httpError('El diseño aprobado ya no está disponible.', 409);
    }
    const change = proposal.changes.find((item) => item.id === changeId);
    if (!change) throw httpError('Cambio no encontrado.', 404);
    if (change.tipo === 'eliminar' && !['review', 'depuration'].includes(proposal.source)) {
      throw httpError('La eliminación solo está disponible en una revisión del framework o en la depuración de Test Executor.', 409);
    }
    if (change.dependeDe && !proposal.changes.some((item) => item.id === change.dependeDe && item.status === 'applied')) {
      throw httpError('Primero aprueba el cambio previo requerido para el Excel.', 409);
    }
    if (state.webRunning) throw httpError('Ya hay una operación WEB en curso.', 409);
    state.webRunning = true;
    try {
      if (['review', 'depuration'].includes(proposal.source)) {
        const current = await readWebReviewContext(frameworkDirectory);
        const snapshot = Object.fromEntries(current.files.map((file) => [file.ruta, file.hash]));
        if (Object.keys(snapshot).length !== Object.keys(proposal.snapshot).length
          || Object.entries(snapshot).some(([file, value]) => proposal.snapshot[file] !== value)
          || (current.workbook?.hash ?? null) !== proposal.workbookHash) {
          throw httpError('El framework cambió desde la revisión. Genera otra antes de aplicar cambios.', 409);
        }
      }
      const previousHash = change.expectedHash;
      const applied = await applyWebChange(frameworkDirectory, proposalId, change, validateWebChange);
      // Huellas antes y después: permiten demostrar qué archivo tocó el agente sin guardar su contenido.
      const feature = featureOf(change);
      if (traceStore && feature && change.tipo === 'texto' && proposal.designerRunId) {
        await traceStore.linkFeature({ projectId: proposal.projectId, designerRunId: proposal.designerRunId, caseIds: proposal.caseId ? [proposal.caseId] : null, file: feature, proposalId });
      } else if (traceStore && feature && change.tipo === 'eliminar') {
        await traceStore.unlinkFeature({ projectId: proposal.projectId, file: feature });
      }
      await record('file.changed', {
        agent: proposal.source === 'executor' || proposal.source === 'depuration' ? 'executor' : 'automation',
        projectId: proposal.projectId, proposalId, designerRunId: proposal.designerRunId ?? undefined,
        detail: proposal.source ?? 'automation',
        files: [{ ruta: change.ruta, tipo: change.tipo, operacion: change.operacion, before: previousHash ?? null, after: change.appliedHash ?? null, backup: applied?.backup }],
      });
      if (['review', 'depuration'].includes(proposal.source)) {
        if (change.tipo === 'excel') proposal.workbookHash = change.appliedHash;
        else if (change.tipo === 'eliminar') delete proposal.snapshot[change.ruta];
        else proposal.snapshot[change.ruta] = change.appliedHash;
      }
      if (change.tipo === 'excel') {
        for (const pending of proposal.changes) {
          if (pending.tipo === 'excel' && pending.status === 'pending' && pending.ruta === change.ruta
            && pending.expectedHash === previousHash) pending.expectedHash = change.appliedHash;
        }
      }
      res.json(applied);
    } finally {
      state.webRunning = false;
    }
  });

  app.post('/api/automation/proposals/:proposalId/test-plan', async (req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    const { proposalId } = req.params;
    if (!uuid.test(proposalId) || !req.body?.projectId) invalid('Selecciona la propuesta y su proyecto.');
    const proposal = proposals.get(proposalId);
    if (!proposal || Date.now() - proposal.createdAt > 3600000 || proposal.projectId !== req.body.projectId
      || proposal.source === 'executor' || !proposal.testTargets) {
      throw httpError('La propuesta expiró, no pertenece a este proyecto o no define un flujo que probar. Genera otra.', 409);
    }
    const pending = proposal.changes.filter((change) => change.status !== 'applied');
    if (pending.length) {
      throw httpError(`Aprueba primero los ${pending.length} cambios pendientes: ${pending.map((change) => change.ruta).join(', ')}.`, 409);
    }
    const { files, scenarios: references } = proposal.testTargets;
    const chosen = (await listCases(frameworkDirectory)).filter((scenario) => files.includes(scenario.file)
      || references.some((target) => target.file === scenario.file && target.name === scenario.name));
    if (!chosen.length) {
      throw httpError('No se encontró un escenario Gherkin que use los steps de esta propuesta. Pide al agente que genere el .feature faltante.', 409);
    }
    const problems = chosen.map((scenario) => {
      if (scenario.blockedReason) return `${scenario.name}: ${scenario.blockedReason}`;
      return scenario.cases.some((item) => item.line && ['SI', 'NO'].includes(item.execution)) ? ''
        : `${scenario.name}: ninguna fila de Examples coincide con filas del Excel con Ejecutar=SI o NO.`;
    }).filter(Boolean);
    if (problems.length) throw httpError(`El flujo todavía no se puede probar. ${problems.join(' ')}`, 409);
    const selections = chosen.map((scenario) => ({
      scenarioId: scenario.id,
      caseIds: scenario.cases.filter((item) => item.line && ['SI', 'NO'].includes(item.execution)).map((item) => item.id),
    }));
    res.json({
      selections, designerRunId: proposal.designerRunId ?? null,
      scenarios: chosen.map((scenario) => ({
        name: scenario.name, sheet: scenario.sheet,
        cases: scenario.cases.filter((item) => item.line && ['SI', 'NO'].includes(item.execution))
          .map(({ name, index, execution }) => ({ name, index, execution })),
      })),
    });
  });

  app.post('/api/automation/drafts', async (req, res) => {
    const { projectId, designerRunId, files, confirm } = req.body || {};
    if (!frameworkDirectory || !projectId || typeof designerRunId !== 'string' || !uuid.test(designerRunId)
      || confirm !== true || !validDraftFiles(files) || !files.length) {
      invalid('Selecciona un diseño y confirma archivos válidos para guardar.');
    }
    const { runs } = await activityStore.list();
    if (!runs.some((run) => run.id === designerRunId && run.agent === 'designer' && run.projectId === projectId
      && run.status === 'completed' && run.review === 'approved' && run.hasHandoff)) {
      throw httpError('El diseño aprobado ya no está disponible.', 409);
    }
    const directory = await saveWebDraft(frameworkDirectory, files);
    await record('draft.saved', { agent: 'automation', projectId, designerRunId, files: files.map(({ nombre }) => ({ ruta: nombre })) });
    res.status(201).json({ directory });
  });
}
