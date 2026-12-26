// Cadena de trazabilidad: requerimiento → caso → feature → ejecución → defecto. Todo se deriva de datos registrados;
// no se estima ni se inventa nada: lo que falta aparece como etapa pendiente.

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (text, id) => new RegExp(`(?<![\\w-])${escape(id)}(?![\\w-])`, 'i').test(text);
const idsIn = (text, known) => [...known].filter((id) => mentions(String(text ?? ''), id));

// Vincula cada requerimiento de QA Analyst con los casos que lo cubren: por la tabla de trazabilidad del diseño
// o porque el identificador aparece en el propio caso.
export function deriveTrace(result, analystInput, analystRunId = null) {
  const requirements = Array.isArray(analystInput?.requerimientos) ? analystInput.requerimientos : [];
  const caseIds = new Set(result.casos.map((item) => item.id));
  const links = requirements.filter((item) => item?.id).map((requirement) => {
    const cases = new Set();
    for (const row of result.trazabilidad ?? []) {
      if (mentions(String(row.requerimiento ?? ''), requirement.id)) idsIn(row.casos, caseIds).forEach((id) => cases.add(id));
    }
    for (const item of result.casos) {
      if (Object.values(item).some((value) => typeof value === 'string' && value !== item.id && mentions(value, requirement.id))) cases.add(item.id);
    }
    return { id: requirement.id, cases: [...cases], cobertura: cases.size ? 'completa' : 'sin_cobertura' };
  });
  return { analystRunId, requirements: links };
}

export const featureOf = (change) => /\\features\\([^\\]+\.feature)$/i.exec(change?.ruta ?? '')?.[1] ?? null;

const verdictOf = (run) => {
  const verdict = run.execution?.verdict;
  if (verdict) return verdict;
  return run.status === 'completed' ? 'sin_veredicto_exit0' : 'fallido';
};

const emptySummary = () => ({ requirements: 0, withCases: 0, withFeature: 0, executed: 0, verified: 0, failing: 0, withDefects: 0 });

export function summarize(rows) {
  const summary = emptySummary();
  summary.requirements = rows.length;
  for (const row of rows) {
    if (row.cases.length) summary.withCases += 1;
    if (row.features.length) summary.withFeature += 1;
    if (row.executions.length) summary.executed += 1;
    if (row.stage === 'verificado') summary.verified += 1;
    if (row.stage === 'fallando') summary.failing += 1;
    if (row.defects.length) summary.withDefects += 1;
  }
  return summary;
}

// Construye la matriz de un proyecto: una fila por requerimiento de la última entrega aprobada de QA Analyst.
export async function buildTraceability({ runs, getHandoff, trace, projectId }) {
  const inProject = runs.filter((run) => run.projectId === projectId);
  const approved = (agent) => inProject.filter((run) => run.agent === agent && run.status === 'completed' && run.review === 'approved' && run.hasHandoff);
  const latest = (list) => list.sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
  const analystRun = latest(approved('analyst'));
  if (!analystRun) {
    return { projectId, analystRun: null, designRun: null, requirements: [], summary: emptySummary(), orphans: { features: [] },
      note: 'No hay una entrega aprobada de QA Analyst en este proyecto.' };
  }
  const analyst = await getHandoff(analystRun.id, projectId);
  const designRun = latest(approved('designer').filter((run) => run.analystRunId === analystRun.id)) ?? null;
  const design = designRun ? await getHandoff(designRun.id, projectId) : null;
  const links = design ? (design.trace?.requirements ?? deriveTrace(design, analyst, analystRun.id).requirements) : [];
  const caseById = new Map((design?.casos ?? []).map((item) => [item.id, item]));
  const features = (trace.features ?? []).filter((item) => item.projectId === projectId && designRun && item.designerRunId === designRun.id);
  const executors = inProject.filter((run) => run.agent === 'executor' && run.execution);
  const defects = (trace.defects ?? []).filter((item) => item.projectId === projectId);

  const rows = analyst.requerimientos.map((requirement) => {
    const caseIds = links.find((link) => link.id === requirement.id)?.cases ?? [];
    const myFeatures = features.filter((item) => !item.caseIds || item.caseIds.some((caseId) => caseIds.includes(caseId)));
    const files = new Set(myFeatures.map((item) => item.file));
    const executions = executors.filter((run) => {
      const scenarios = run.execution.scenarios ?? [];
      return scenarios.some((scenario) => files.has(scenario.file))
        || (!scenarios.some((scenario) => scenario.file) && designRun && run.designerRunId === designRun.id && files.size > 0);
    }).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
      .map((run) => ({ id: run.id, startedAt: run.startedAt, verdict: verdictOf(run) }));
    const last = executions.at(-1) ?? null;
    const passed = last && (last.verdict === 'aprobado' || last.verdict === 'sin_veredicto_exit0');
    const stage = !caseIds.length ? 'sin_casos' : !myFeatures.length ? 'con_casos' : !last ? 'automatizado' : passed ? 'verificado' : 'fallando';
    return {
      id: requirement.id, descripcion: requirement.descripcion, tipo: requirement.tipo, fuente: requirement.fuente,
      cases: caseIds.map((caseId) => ({ id: caseId, titulo: caseById.get(caseId)?.titulo ?? '' })),
      features: [...files], executions, lastVerdict: last?.verdict ?? null,
      defects: defects.filter((defect) => executions.some((execution) => execution.id === defect.executionId))
        .map(({ id, key, title, executionId }) => ({ id, key, title, executionId })),
      stage,
    };
  });
  const linkedFiles = new Set(rows.flatMap((row) => row.features));
  return {
    projectId, analystRun: { id: analystRun.id, version: analystRun.version ?? null },
    designRun: designRun ? { id: designRun.id, version: designRun.version ?? null } : null,
    requirements: rows, summary: summarize(rows),
    orphans: { features: (trace.features ?? []).filter((item) => item.projectId === projectId && !linkedFiles.has(item.file)).map(({ file, designerRunId }) => ({ file, designerRunId })) },
    note: designRun ? '' : 'Aún no hay un diseño aprobado derivado de esta entrega de QA Analyst.',
  };
}
