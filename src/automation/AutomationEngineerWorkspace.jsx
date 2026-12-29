import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readExecutionStream, request } from '../api.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import AutomationRecorder from '../AutomationRecorder.jsx';
import AgentProgress from '../AgentProgress.jsx';
import RoleNotice from '../auth/RoleNotice.jsx';
import { useAgentProgress } from '../useAgentProgress.js';
import { buildCaseBrief } from '../../shared/caseBrief.js';
import { downloadTextFile, openEvidence } from './evidence.js';
import ProposalResult from './ProposalResult.jsx';
import ReviewChat from './ReviewChat.jsx';

const jsonHeaders = { 'Content-Type': 'application/json' };
const answerFields = [
  ['pasos', 'Pasos del caso (uno por línea)'], ['resultado', 'Resultado esperado exacto'],
  ['datos', 'Datos ficticios a usar'], ['acceso', 'Perfil y punto de partida de la grabación'],
];

// Pantalla de Automation Engineer: diseño o grabación → propuesta → aprobación cambio por cambio → prueba del flujo.
export default function AutomationEngineerWorkspace({ token, projectId, projectName, runs, onActivity, onReview, onBusyChange, onProgressChange }) {
  const kind = 'automation';
  const confirm = useConfirm();
  const [selected, setSelected] = useState('');
  const [caseId, setCaseId] = useState('');
  const [additionalContext, setAdditionalContext] = useState('');
  const [scenarioTitle, setScenarioTitle] = useState('');
  const [recordedSteps, setRecordedSteps] = useState(null);
  const [recordingGuide, setRecordingGuide] = useState(null);
  const recorderRef = useRef(null);
  const [cases, setCases] = useState([]);
  const [loadingCases, setLoadingCases] = useState(false);
  const [consent, setConsent] = useState(false);
  const [reviewConsent, setReviewConsent] = useState(false);
  const [reviewMessages, setReviewMessages] = useState([]);
  const [reviewDraft, setReviewDraft] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const reviewTranscript = useRef(null);
  const [result, setResult] = useState(null);
  const [draftDirectory, setDraftDirectory] = useState('');
  const [busy, setBusy] = useState(false);
  const progress = useAgentProgress(token, onProgressChange);
  const [error, setError] = useState('');
  const [flowConsent, setFlowConsent] = useState(false);
  const [flowProposalId, setFlowProposalId] = useState(null);
  const [flowTest, setFlowTest] = useState(null);
  const [independentReview, setIndependentReview] = useState(true);
  const [useCaseGuide, setUseCaseGuide] = useState(true);
  const [caseAnswers, setCaseAnswers] = useState({});
  const selectedCase = useMemo(() => cases.find((item) => item.id === caseId) ?? null, [cases, caseId]);
  const brief = useMemo(() => (useCaseGuide && selectedCase ? buildCaseBrief(selectedCase, caseAnswers) : null), [useCaseGuide, selectedCase, caseAnswers]);
  const cleanAnswers = Object.fromEntries(Object.entries(caseAnswers).filter(([, value]) => value.trim()));
  const blockedByCase = Boolean(brief && !brief.listo);
  const reviewRecording = useCallback((steps) => {
    setRecordedSteps(steps);
    setConsent(false);
  }, []);
  const designs = runs.filter((run) => run.agent === 'designer' && run.projectId === projectId && projectId
    && run.status === 'completed' && run.review === 'approved' && run.hasHandoff);
  const missingFeature = Boolean(result && result.mode !== 'review' && result.alignment?.estado === 'analizado'
    && result.alignment.problemas?.some((item) => item.tipo === 'feature'));
  const pendingChanges = result?.changes?.filter((change) => change.status !== 'applied').length ?? 0;
  const currentTest = result && flowTest?.proposalId === result.proposalId ? flowTest : null;

  useEffect(() => {
    if (reviewTranscript.current) reviewTranscript.current.scrollTop = reviewTranscript.current.scrollHeight;
  }, [reviewMessages, reviewing]);

  useEffect(() => {
    setSelected('');
    setCaseId('');
    setAdditionalContext('');
    setScenarioTitle('');
    setRecordedSteps(null);
    setRecordingGuide(null);
    setCaseAnswers({});
    setCases([]);
    setResult(null);
    setDraftDirectory('');
    setConsent(false);
    setReviewConsent(false);
    setReviewMessages([]);
    setReviewDraft('');
    setReviewError('');
    setFlowConsent(false);
    setFlowProposalId(null);
    setFlowTest(null);
  }, [projectId, token]);

  useEffect(() => {
    if (!token || !projectId || !selected) {
      setCases([]);
      setLoadingCases(false);
      return undefined;
    }
    let active = true;
    setLoadingCases(true);
    request(`/api/executions/${selected}/handoff?projectId=${encodeURIComponent(projectId)}`, token)
      .then((response) => response.json())
      .then((handoff) => {
        if (!Array.isArray(handoff.casos)) throw new Error('El diseño aprobado no contiene una lista de casos válida.');
        if (active) setCases(handoff.casos);
      })
      .catch((failure) => { if (active) { setCases([]); setError(failure.message); } })
      .finally(() => { if (active) setLoadingCases(false); });
    return () => { active = false; };
  }, [token, projectId, selected]);

  async function prepareRecording(item) {
    const context = `Completar el flujo: ${item.paso}\nFalta: ${item.motivo}\nAcciones solicitadas:\n${item.acciones.join('\n')}\nVerificación pendiente: ${item.verificacion}`;
    if (context.length > 4000) {
      setError('La guía excede los 4000 caracteres de información adicional. Resume el tramo solicitado en Información adicional antes de grabar.');
      return;
    }
    if (additionalContext.trim() && additionalContext !== context
      && !await confirm({ title: 'Reemplazar la información adicional', confirmLabel: 'Reemplazar',
        message: 'Se reemplazará la información adicional por esta guía.', details: ['La grabación y los archivos no cambian.'] })) return;
    setAdditionalContext(context);
    setRecordingGuide(item);
    setConsent(false);
    recorderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    recorderRef.current?.querySelector('input[type="url"]')?.focus({ preventScroll: true });
  }

  async function submit(event, focus) {
    event?.preventDefault();
    if (busy || !projectId || !consent || (!selected && !recordedSteps) || blockedByCase) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    setResult(null);
    const progressId = progress.start();
    let succeeded = false;
    setDraftDirectory('');
    onActivity({ type: 'start', agent: kind, startedAt: Date.now(), received: {
      question: 'Preparar propuesta de automatización WEB', project: projectName,
    } });
    try {
      const body = { projectId, designerRunId: selected || null, consent: true, caseId: caseId.trim(), additionalContext: additionalContext.trim(),
        ...(focus && { focus }), ...(scenarioTitle.trim() && { scenarioTitle: scenarioTitle.trim() }), ...(recordedSteps && { recordedSteps, recordingReviewed: true }), ...(!independentReview && { independentReview: false }),
        ...(brief && { caseGuided: true, caseAnswers: cleanAnswers }) };
      const response = await request('/api/automation', token, {
        method: 'POST', headers: { ...jsonHeaders, 'X-Progress-Id': progressId }, body: JSON.stringify(body),
      });
      const output = await response.json();
      succeeded = true;
      setResult(output);
      setFlowProposalId(output.testable ? output.proposalId : null);
      onActivity({ type: 'success', agent: kind, usedDesignerInput: Boolean(selected), delivered: { answer: output.answer } });
    } catch (failure) {
      setError(failure.message);
      onActivity({ type: 'failure', agent: kind, error: failure.message, cancelled: failure.cancelled });
    } finally {
      progress.finish(succeeded);
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function showEvidence(file, executionId) {
    setError('');
    try {
      await openEvidence({ file, executionId, token });
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function reviewFramework(message = '') {
    if (busy || !projectId || !reviewConsent) return;
    const text = message.trim();
    if (result?.changes?.some((change) => change.status !== 'applied')
      && !await confirm({ title: 'Reemplazar la propuesta visible', confirmLabel: 'Reemplazar',
        message: 'La nueva revisión reemplazará la propuesta visible, incluidos los cambios pendientes.', details: ['Los cambios ya aplicados no se revierten.'] })) return;
    const conversation = text ? [...reviewMessages, { role: 'user', content: text }] : [];
    setBusy(true);
    setReviewing(true);
    onBusyChange(true);
    setError('');
    setReviewError('');
    const progressId = progress.start();
    let succeeded = false;
    onActivity({ type: 'start', agent: kind, startedAt: Date.now(), received: {
      question: 'Revisar inconsistencias del framework WEB', project: projectName,
    } });
    try {
      const response = await request('/api/automation/review', token, {
        method: 'POST', headers: { ...jsonHeaders, 'X-Progress-Id': progressId },
        body: JSON.stringify({ projectId, consent: true, ...(flowProposalId && { flowProposalId }), ...(text && { messages: conversation.slice(-11) }), ...(!independentReview && { independentReview: false }) }),
      });
      const output = await response.json();
      succeeded = true;
      setResult(output);
      if (output.testable) setFlowProposalId(output.proposalId);
      setDraftDirectory('');
      setReviewMessages([
        ...(text ? conversation : [{ role: 'user', content: 'Revisar inconsistencias del framework WEB.' }]),
        { role: 'assistant', content: output.answer },
      ]);
      if (text) setReviewDraft('');
      onActivity({ type: 'success', agent: kind, delivered: { answer: output.answer } });
    } catch (failure) {
      setReviewError(failure.message);
      onActivity({ type: 'failure', agent: kind, error: failure.message, cancelled: failure.cancelled });
    } finally {
      progress.finish(succeeded);
      setBusy(false);
      setReviewing(false);
      onBusyChange(false);
    }
  }

  async function testFlow() {
    if (busy || !projectId || !flowConsent || !result?.proposalId) return;
    const proposalId = result.proposalId;
    const update = (change) => setFlowTest((current) => (current?.proposalId === proposalId ? { ...current, ...change(current) } : current));
    setBusy(true);
    onBusyChange(true);
    setError('');
    setFlowTest({ proposalId, running: true, plan: null, output: 'Preparando la prueba del flujo…\n', result: null, failure: '' });
    let started = false;
    let succeeded = false;
    let progressId = null;
    try {
      const plan = await (await request(`/api/automation/proposals/${proposalId}/test-plan`, token, {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify({ projectId }),
      })).json();
      const total = plan.scenarios.reduce((sum, scenario) => sum + scenario.cases.length, 0);
      const disabled = plan.scenarios.some((scenario) => scenario.cases.some((item) => item.execution === 'NO'));
      if (!await confirm({ title: 'Probar el flujo completo', tone: 'warning', confirmLabel: 'Probar flujo',
        message: `Se probará el flujo completo: ${plan.scenarios.length} escenario(s) y ${total} caso(s) de sus Examples.`,
        details: [disabled && 'Los casos con Ejecutar=NO se habilitarán solo en memoria; el Excel no cambiará.',
          'La ejecución es real: puede modificar datos en el ambiente, reemplazar json.pretty.output, New.pretty.output y output.xml, y eliminar WEB\\screenshots y WEB\\Evidencias al generar el informe.'].filter(Boolean) })) {
        setFlowTest(null);
        return;
      }
      update(() => ({ plan, output: 'Iniciando ejecución…\n' }));
      onActivity({ type: 'start', agent: 'executor', startedAt: Date.now(), received: {
        question: `Probar flujo: ${plan.scenarios.map((scenario) => scenario.name).join(', ')}`, project: projectName,
      } });
      started = true;
      progressId = progress.start();
      const response = await request('/api/executor/web', token, {
        method: 'POST', headers: { ...jsonHeaders, 'X-Progress-Id': progressId, Accept: 'application/x-ndjson' },
        body: JSON.stringify({ projectId, selections: plan.selections, confirm: true, ...(plan.designerRunId && { designerRunId: plan.designerRunId }) }),
      });
      const output = await readExecutionStream(response, (event) => {
        if (event.type === 'output' && typeof event.text === 'string') update((current) => ({ output: (current.output + event.text).slice(-30000) }));
      });
      succeeded = true;
      update(() => ({ running: false, result: output }));
      if (output.verification?.status === 'aprobado') {
        onActivity({ type: 'success', agent: 'executor', delivered: { answer: 'Flujo verificado: todos los casos pasaron.' } });
      } else {
        onActivity({ type: 'failure', agent: 'executor', error: 'La prueba del flujo no quedó aprobada.' });
      }
    } catch (failure) {
      update(() => ({ running: false, failure: failure.message }));
      setError(failure.message);
      if (started) onActivity({ type: 'failure', agent: 'executor', error: failure.message, cancelled: failure.cancelled });
    } finally {
      if (progressId) progress.finish(succeeded);
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function autoRepair() {
    const executionId = currentTest?.result?.executionId;
    if (busy || !projectId || !executionId || !result?.proposalId) return;
    const attempt = (result.repair?.attempt ?? 0) + 1;
    const max = result.repair?.max ?? 2;
    if (!await confirm({ title: `Corregir automáticamente (intento ${attempt} de ${max})`, confirmLabel: 'Corregir',
      message: 'El agente leerá el error de la prueba y propondrá una corrección del código del flujo.',
      details: ['Se enviarán a Copilot el código WEB y los pasos fallidos de la ejecución.', 'No se aplica nada sin tu aprobación, cambio por cambio.',
        'Después deberás volver a probar el flujo; el servidor limita los intentos.'] })) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    const progressId = progress.start();
    let succeeded = false;
    onActivity({ type: 'start', agent: kind, startedAt: Date.now(), received: {
      question: `Autocorrección del flujo (intento ${attempt} de ${max})`, project: projectName,
    } });
    try {
      const response = await request('/api/automation/repair', token, {
        method: 'POST', headers: { ...jsonHeaders, 'X-Progress-Id': progressId },
        body: JSON.stringify({ projectId, consent: true, proposalId: result.proposalId, executionId, maxAttempts: max,
          ...(!independentReview && { independentReview: false }) }),
      });
      const output = await response.json();
      succeeded = true;
      setResult(output);
      setFlowProposalId(output.proposalId);
      setDraftDirectory('');
      onActivity({ type: 'success', agent: kind, delivered: { answer: output.answer } });
    } catch (failure) {
      setError(failure.message);
      onActivity({ type: 'failure', agent: kind, error: failure.message, cancelled: failure.cancelled });
    } finally {
      progress.finish(succeeded);
      setBusy(false);
      onBusyChange(false);
    }
  }

  function repairFromTest() {
    const verification = flowTest?.result?.verification;
    const failures = (verification?.failures || []).map((item) => `- ${item.scenario} · ${item.step}: ${item.error}`).join('\n');
    const tail = (flowTest?.output || '').slice(-1200);
    const text = `La prueba del flujo no pasó (veredicto: ${verification?.status || 'sin resumen'}). Propón reparaciones sustentadas para los archivos del flujo o indica si necesito volver a grabar. Recuerda que los datos deben leerse del Excel y no validarse contra literales de la grabación.\nPasos fallidos:\n${failures || 'sin detalle'}\nFinal de la consola:\n${tail}`.slice(0, 4000);
    setReviewDraft(text);
    document.getElementById('automation-review-message')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function saveDraft() {
    if (!await confirm({ title: 'Guardar borradores', confirmLabel: 'Guardar',
      message: 'Se crearán archivos de borrador en WEB\\propuestas, fuera de las suites ejecutables.', details: ['No se modificarán archivos existentes.'] })) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    try {
      const response = await request('/api/automation/drafts', token, {
        method: 'POST', headers: jsonHeaders,
        body: JSON.stringify({ projectId, designerRunId: result.designerRunId, files: result.files, confirm: true }),
      });
      setDraftDirectory((await response.json()).directory);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function applyChange(change) {
    const operation = change.tipo === 'excel' ? `Operación: ${change.operacion} en la hoja ${change.hojas[0].hoja}${change.hojas[0].columnas ? ` (${change.hojas[0].columnas.join(', ')})` : ''}.` : '';
    const onlyData = result.changes.length > 0 && result.changes.every((item) => item.tipo === 'excel');
    const verb = change.operacion === 'crear' ? 'creará' : change.operacion === 'eliminar' ? 'eliminará' : 'modificará';
    if (!await confirm({
      title: change.operacion === 'eliminar' ? 'Aprobar eliminación' : 'Aprobar cambio', confirmLabel: 'Aprobar y aplicar',
      tone: change.operacion === 'eliminar' ? 'danger' : 'default',
      message: `Se ${verb} únicamente ${change.ruta}.`,
      details: [operation, change.operacion !== 'crear' && 'Se guardará una copia de seguridad local del archivo original.',
        onlyData && 'Esta propuesta solo modifica datos y no implementa el flujo. Comprueba que no estés agregando una fila duplicada.',
        change.operacion === 'eliminar' && `Esta eliminación puede afectar otros escenarios. Impacto indicado: ${change.impacto}.`].filter(Boolean),
    })) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    onActivity({ type: 'start', agent: kind, startedAt: Date.now(), received: {
      question: `Aplicar cambio aprobado: ${change.ruta}`, project: projectName,
    } });
    try {
      const response = await request(`/api/automation/proposals/${result.proposalId}/changes/${change.id}/apply`, token, {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify({ projectId, confirm: true }),
      });
      const applied = await response.json();
      setResult((current) => ({ ...current, changes: current.changes.map((item) => item.id === applied.id ? applied : item) }));
      onActivity({ type: 'success', agent: kind, usedDesignerInput: Boolean(result.designerRunId), delivered: {
        answer: `Cambio aprobado y aplicado: ${applied.ruta}.`,
      } });
    } catch (failure) {
      setError(failure.message);
      onActivity({ type: 'failure', agent: kind, error: failure.message, cancelled: failure.cancelled });
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  return <section className="analyst-workspace automation-engineer" aria-label="Espacio de Automation Engineer">
    <div className="analyst-heading"><div><strong>Framework WEB</strong><small>Prepara archivos para revisión</small></div></div>
    <AgentProgress progress={progress} />
    <RoleNotice capability="automation:propose" agent="Automation Engineer" />
    {!token ? <p>Conecta primero QA Analyst o Test Designer.</p> : <form className="analyst-form" onSubmit={submit}>
      {!projectId && <p>Selecciona un proyecto para continuar.</p>}
      <div className="automation-section"><strong>1 · Fuente</strong><label htmlFor={`${kind}-selection`}>Diseño aprobado (opcional si revisas una grabación)</label>
        <select id={`${kind}-selection`} value={selected} onChange={(event) => {
          setSelected(event.target.value);
          setCaseId('');
          setResult(null);
          setDraftDirectory('');
        }} disabled={busy}>
          <option value="">Sin diseño relacionado</option>
          {designs.map((run) => <option key={run.id} value={run.id}>Versión {run.version ?? 'histórica'} · {new Date(run.startedAt).toLocaleString('es')}</option>)}
        </select>
        {designs.length === 0 && <p>Sin diseños aprobados: usa una grabación revisada.</p>}
        {selected && <><label htmlFor="automation-case">Caso a automatizar (recomendado: la guía de grabación sale del caso)</label>
          <select id="automation-case" value={caseId} onChange={(event) => { setCaseId(event.target.value); setCaseAnswers({}); }} disabled={busy || loadingCases}>
            <option value="">{loadingCases ? 'Cargando casos…' : 'Analizar todo el diseño'}</option>
            {cases.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.titulo}</option>)}
          </select></>}
        {selectedCase && <label className="analyst-consent">
          <input type="checkbox" checked={useCaseGuide} onChange={(event) => setUseCaseGuide(event.target.checked)} disabled={busy} />
          <span>Guiar la grabación con este caso: sus pasos son la lista a seguir y el escenario usa sus palabras.</span>
        </label>}
        {brief && <div className="case-guide" aria-label="Ficha del caso">
          <strong>{brief.id} · {brief.titulo}</strong>
          {brief.perfil && <small>Perfil: {brief.perfil}</small>}
          {brief.pasos.length > 0 && <ol>{brief.pasos.map((step, index) => <li key={index}>{step}</li>)}</ol>}
          {brief.resultado && <p><b>Resultado esperado:</b> {brief.resultado}</p>}
          {brief.datos && <p><b>Datos:</b> {brief.datos}</p>}
          {(brief.preguntas.length > 0 || Object.keys(cleanAnswers).length > 0) && <div className="case-guide__questions">
            <strong>{brief.listo ? 'Conviene precisar' : 'Falta información para automatizar este caso'}</strong>
            {answerFields.filter(([id]) => brief.preguntas.some((item) => item.id === id) || caseAnswers[id]).map(([id, label]) => {
              const question = brief.preguntas.find((item) => item.id === id);
              return <div key={id}>
                <label htmlFor={`case-answer-${id}`}>{label}{question?.bloqueante ? ' (obligatorio)' : ''}</label>
                {question && <small>{question.pregunta} {question.ayuda}</small>}
                <textarea id={`case-answer-${id}`} rows={id === 'pasos' ? 4 : 2} maxLength={2000} value={caseAnswers[id] ?? ''} disabled={busy}
                  onChange={(event) => setCaseAnswers((current) => ({ ...current, [id]: event.target.value }))} />
              </div>;
            })}
          </div>}
          {blockedByCase && <p className="analyst-error">Responde lo obligatorio para continuar: sin eso la automatización validaría algo inventado.</p>}
        </div>}
      </div>
      <ReviewChat projectId={projectId} busy={busy} reviewing={reviewing} consent={reviewConsent} onConsentChange={setReviewConsent}
        messages={reviewMessages} draft={reviewDraft} onDraftChange={setReviewDraft} error={reviewError} transcriptRef={reviewTranscript}
        onReview={reviewFramework} onClear={() => { setReviewMessages([]); setReviewDraft(''); setReviewError(''); }} />
      <div ref={recorderRef}>
        {recordingGuide && <div className="automation-change" aria-label="Guía para completar la grabación">
          <strong>Tramo que falta: {recordingGuide.paso}</strong>
          <p>{recordingGuide.motivo}</p>
          <ol>{recordingGuide.acciones.map((action, index) => <li key={index}>{action}</li>)}</ol>
          <p>Confirma por escrito: {recordingGuide.verificacion}</p>
          <p>Parte desde un estado conocido y graba el recorrido necesario para llegar al tramo. La nueva grabación no se fusiona con la anterior. Iniciar y detener siguen siendo acciones manuales.</p>
          <button type="button" className="analyst-link" disabled={busy} onClick={() => setRecordingGuide(null)}>Ocultar guía</button>
        </div>}
        <AutomationRecorder key={projectId || 'sin-proyecto'} token={token} projectId={projectId} projectName={projectName} disabled={busy} onReviewed={reviewRecording}
          guide={brief} initialUrl={brief?.urlSugerida ?? ''} />
      </div>
      <div className="automation-section">
        <details className="automation-extra">
          <summary>Información adicional (opcional)</summary>
          <label htmlFor="automation-title">Nombre del escenario (opcional)</label>
          <input id="automation-title" value={scenarioTitle} onChange={(event) => setScenarioTitle(event.target.value)} maxLength={100} disabled={busy}
            placeholder="Ej. Un cliente nuevo se registra correctamente" />
          <small>Se usa como título del Feature y del Scenario. Escríbelo en lenguaje de negocio: qué situación se prueba y qué resultado se espera.</small>
          <label htmlFor="automation-context">Información adicional para el agente (opcional)</label>
          <textarea id="automation-context" value={additionalContext} onChange={(event) => setAdditionalContext(event.target.value)}
            maxLength={4000} disabled={busy} placeholder="Por ejemplo, el resultado esperado, selectores o aclaraciones solicitadas; no incluyas datos sensibles." />
        </details>
      </div>
      <button className="analyst-link" type="button" onClick={onReview}>Ir a Indicadores</button>
      <label className="analyst-consent">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span>Autorizo enviar a Copilot el diseño y la grabación seleccionados, el resultado, el contexto, features, steps, pages, objetos y bibliotecas WEB. Confirmo que no contienen información sensible.</span>
      </label>
      <label className="analyst-consent">
        <input type="checkbox" checked={independentReview} onChange={(event) => setIndependentReview(event.target.checked)} />
        <span>Revisión independiente: otro modelo revisa la propuesta antes de que apruebes los cambios.</span>
      </label>
      <p>Para grabaciones se planifican primero los datos Excel, después el Gherkin y sus steps y componentes. Se envían las cabeceras del Excel, no sus filas existentes.</p>
      <button className="analyst-button" type="submit" disabled={!projectId || !consent || busy || blockedByCase || (!selected && !recordedSteps)}>
        {busy ? 'Analizando framework o aplicando cambio…' : 'Analizar y preparar propuesta'}
      </button>
    </form>}
    {error && <p className="analyst-error" role="alert">{error}</p>}
    {result && <div className="analyst-result">
      <ProposalResult result={result} busy={busy} consent={consent} hasSource={Boolean(selected || recordedSteps)}
        additionalContext={additionalContext} onAdditionalContextChange={setAdditionalContext} onSubmit={submit}
        onPrepareRecording={prepareRecording} onApplyChange={applyChange} missingFeature={missingFeature} pendingChanges={pendingChanges}
        flow={{ consent: flowConsent, onConsentChange: setFlowConsent, currentTest, onTest: testFlow, onRepair: repairFromTest, onAutoRepair: autoRepair, repair: result.repair, onShowEvidence: showEvidence }}
        draftDirectory={draftDirectory} onSaveDraft={saveDraft} onDownload={downloadTextFile} />
    </div>}
  </section>;
}
