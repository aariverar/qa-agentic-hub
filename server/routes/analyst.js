import { createWorkbook } from '../analyst.js';
import { assertContract, contractVersion, validateContract } from '../contracts.js';
import { retrieveEvidence, uniqueSources } from '../documents.js';
import { invalid } from '../http/context.js';

// QA Analyst: analiza los documentos seleccionados y genera el Excel y la entrega para Test Designer.
export function registerAnalystRoutes(app, ctx) {
  const { runtime, store, askAgent, saveReport, tracked } = ctx;

  app.post('/api/analyst', (req, res) => tracked('analyst', req, res, async (run) => {
    const { question, documentIds } = runtime.validateInput('analyst', req.body);
    const documents = await store.list();
    if (documentIds.some((id) => !documents.some((document) => document.id === id))) {
      invalid('Uno de los documentos seleccionados ya no está disponible.');
    }
    const { fragments, coverage } = retrieveEvidence(documents, question, documentIds, Infinity);
    if (!fragments.length) invalid('No hay texto recuperable en los documentos seleccionados.');
    run.progress(15, 'Documentos completos recuperados');
    run.progress(20, 'Analizando con Copilot');
    const result = await askAgent(question, fragments, coverage, { onProgress: run.progress, run: run.agentRun, checkpoint: run.checkpoint });
    run.progress(90, 'Generando el Excel y la entrega');
    const sources = uniqueSources(fragments);
    const reportId = await saveReport(await createWorkbook(result));
    const handoff = assertContract('analyst-handoff', {
      contractVersion, respuesta: result.respuesta, requerimientos: result.requerimientos, riesgos: result.riesgos,
      vacios_contradicciones: result.vacios_contradicciones, criterios_propuestos: result.criterios_propuestos, sources,
    }, 'La entrega de QA Analyst');
    const { warnings } = validateContract('analyst-handoff', handoff);
    return { answer: result.respuesta, sources, reportId, handoff, ...(warnings.length && { contractWarnings: warnings }) };
  }));
}
