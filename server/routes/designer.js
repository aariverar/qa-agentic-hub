import { createDesignerWorkbook } from '../designer.js';
import { assertContract, contractVersion } from '../contracts.js';
import { deriveTrace } from '../traceability.js';
import { retrieveEvidence, uniqueSources } from '../documents.js';
import { invalid } from '../http/context.js';
import { documentsScope } from '../toolScopes.js';

// Test Designer: diseña los casos de prueba a partir de documentos y de la entrega aprobada de QA Analyst.
export function registerDesignerRoutes(app, ctx) {
  const { runtime, store, askDesigner, saveReport, tracked, runCritic } = ctx;

  app.post('/api/designer', (req, res) => tracked('designer', req, res, async (run) => {
    const { question, documentIds } = runtime.validateInput('designer', req.body);
    const handoff = run.handoff ? { ...run.handoff, fuentes: run.handoff.sources } : null;
    if (handoff) delete handoff.sources;
    if (!documentIds.length && !handoff) {
      invalid('Selecciona documentos o la entrega de QA Analyst.');
    }
    const documents = documentIds.length ? await store.list() : [];
    if (documentIds.some((id) => !documents.some((document) => document.id === id))) {
      invalid('Uno de los documentos seleccionados ya no está disponible.');
    }
    const { fragments, coverage } = documentIds.length ? retrieveEvidence(documents, question, documentIds, Infinity) : { fragments: [], coverage: null };
    if (documentIds.length && !fragments.length) {
      invalid('No hay texto recuperable en los documentos seleccionados.');
    }
    run.progress(15, 'Fuentes completas recuperadas');
    run.progress(20, 'Diseñando los casos con Copilot');
    const result = await askDesigner(question, fragments, handoff, coverage, { onProgress: run.progress, run: run.agentRun, checkpoint: run.checkpoint });
    // La entrega lleva su contrato y la cadena requerimiento → caso, para poder mostrar cobertura real.
    result.contractVersion = contractVersion;
    result.trace = deriveTrace(result, handoff, run.analystRunId ?? null);
    assertContract('designer-handoff', result, 'La entrega de Test Designer');
    const review = await runCritic(run, req, {
      kind: 'designer', design: result, analyst: handoff,
      scope: documentIds.length ? { documents: documentsScope(documents, documentIds) } : null,
    });
    run.progress(90, 'Generando el Excel de casos');
    const reportId = await saveReport(await createDesignerWorkbook(result));
    return {
      answer: result.respuesta,
      sources: uniqueSources(fragments),
      usedAnalystInput: Boolean(handoff),
      reportId,
      handoff: result,
      review,
    };
  }));
}
