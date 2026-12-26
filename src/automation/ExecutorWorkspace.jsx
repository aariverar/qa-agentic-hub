import React, { useEffect, useRef, useState } from 'react';
import { readExecutionStream, request } from '../api.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import AgentProgress from '../AgentProgress.jsx';
import RoleNotice from '../auth/RoleNotice.jsx';
import { useAgentProgress } from '../useAgentProgress.js';
import DepurationPanel from './DepurationPanel.jsx';
import ExecutorResult from './ExecutorResult.jsx';
import ScenarioPicker from './ScenarioPicker.jsx';
import { openEvidence } from './evidence.js';

const jsonHeaders = { 'Content-Type': 'application/json' };

// Pantalla de Test Executor: elige escenarios y casos del Excel, los ejecuta, muestra la consola y las evidencias, y depura.
export default function ExecutorWorkspace({ token, projectId, projectName, runs, onActivity, onBusyChange, onProgressChange }) {
  const kind = 'executor';
  const confirm = useConfirm();
  const [designId, setDesignId] = useState('');
  const [consent, setConsent] = useState(false);
  const [webScenarios, setWebScenarios] = useState([]);
  const [selectedScenarios, setSelectedScenarios] = useState([]);
  const [selectedWebCases, setSelectedWebCases] = useState({});
  const [caseProposal, setCaseProposal] = useState(null);
  const [scenariosLoading, setScenariosLoading] = useState(false);
  const [scenariosVersion, setScenariosVersion] = useState(0);
  const [result, setResult] = useState(null);
  const [consoleOutput, setConsoleOutput] = useState('');
  const consoleRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const progress = useAgentProgress(token, onProgressChange);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState('');
  const [depuration, setDepuration] = useState(null);
  const [depurationConsent, setDepurationConsent] = useState(false);
  const designs = runs.filter((run) => run.agent === 'designer' && run.projectId === projectId && projectId
    && run.status === 'completed' && run.review === 'approved' && run.hasHandoff);
  const selections = selectedScenarios.map((scenarioId) => ({ scenarioId, caseIds: selectedWebCases[scenarioId] || [] }));
  const selectedItems = selections.map(({ scenarioId, caseIds }) => {
    const scenario = webScenarios.find((item) => item.id === scenarioId);
    return { scenario, cases: caseIds.map((id) => scenario?.cases.find((item) => item.id === id)).filter(Boolean) };
  });
  const completeSelection = selections.length > 0 && selectedItems.every(({ scenario, cases }, index) => (
    scenario && !scenario.blockedReason && cases.length > 0 && cases.length === selections[index].caseIds.length
  ));
  const fullSelection = completeSelection && selectedItems.every(({ scenario, cases }) => cases.length === scenario.cases.length);
  const pendingCases = selectedItems.some(({ cases }) => cases.some((item) => !item.inFeature));
  const disabledCases = selectedItems.some(({ cases }) => cases.some((item) => item.execution === 'NO'));
  const lastExecution = [...runs].reverse().find((run) => run.agent === 'executor' && run.projectId === projectId && run.execution?.report);

  useEffect(() => {
    if (consoleRef.current) consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
  }, [consoleOutput, token]);

  useEffect(() => {
    setSelectedScenarios([]);
    setSelectedWebCases({});
    setCaseProposal(null);
    setDesignId('');
    setResult(null);
    setConsoleOutput('');
    setConsent(false);
  }, [projectId, token]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    setScenariosLoading(true);
    setError('');
    request('/api/framework/web/cases', token).then((response) => response.json()).then((value) => {
      if (active) {
        setWebScenarios(value);
        setSelectedScenarios((current) => current.filter((id) => value.some((item) => item.id === id && !item.blockedReason)));
        setSelectedWebCases((current) => Object.fromEntries(Object.entries(current).map(([id, ids]) => [
          id, ids.filter((caseId) => value.find((item) => item.id === id)?.cases.some((item) => item.id === caseId)),
        ])));
      }
    }).catch((failure) => {
      if (active) {
        setWebScenarios([]);
        setSelectedScenarios([]);
        setSelectedWebCases({});
        setError(failure.message);
      }
    }).finally(() => { if (active) setScenariosLoading(false); });
    return () => { active = false; };
  }, [token, scenariosVersion]);

  async function submit(event) {
    event?.preventDefault();
    if (busy || !projectId || !consent) return;
    if (!completeSelection || pendingCases || scenariosLoading) return;
    if (!await confirm({ title: 'Ejecutar los casos seleccionados', tone: 'warning', confirmLabel: 'Ejecutar',
      message: `Se ejecutarán ${selectedItems.length} escenario(s) con ${selectedItems.reduce((sum, item) => sum + item.cases.length, 0)} caso(s) seleccionados.`,
      details: [disabledCases && 'Los casos con Ejecutar=NO se habilitarán solo en memoria; el Excel no cambiará.',
        'La ejecución puede modificar datos, reemplazar json.pretty.output, New.pretty.output y output.xml, y eliminar WEB\\screenshots y WEB\\Evidencias al generar el informe.'].filter(Boolean) })) return;
    setBusy(true);
    setExecuting(true);
    onBusyChange(true);
    setError('');
    setResult(null);
    const progressId = progress.start();
    let succeeded = false;
    setConsoleOutput('Iniciando ejecución…\n');
    onActivity({ type: 'start', agent: kind, startedAt: Date.now(), received: {
      question: `Ejecutar WEB: ${selectedItems.map(({ scenario }) => scenario.name).join(', ')}`, project: projectName,
    } });
    try {
      const body = { projectId, selections, confirm: true, ...(designId && { designerRunId: designId }) };
      const response = await request('/api/executor/web', token, {
        method: 'POST', headers: { ...jsonHeaders, 'X-Progress-Id': progressId, Accept: 'application/x-ndjson' }, body: JSON.stringify(body),
      });
      const output = await readExecutionStream(response, (event) => {
        if (event.type === 'output' && typeof event.text === 'string') setConsoleOutput((current) => (current + event.text).slice(-30000));
      });
      succeeded = true;
      setResult(output);
      if (output.exitCode !== 0) {
        onActivity({ type: 'failure', agent: kind, error: `La ejecución terminó con código ${output.exitCode ?? 'sin código'}.` });
      } else {
        onActivity({ type: 'success', agent: kind, delivered: { answer: `Ejecución finalizada con código ${output.exitCode}.` } });
      }
    } catch (failure) {
      setError(failure.message);
      onActivity({ type: 'failure', agent: kind, error: failure.message, cancelled: failure.cancelled });
    } finally {
      progress.finish(succeeded);
      setBusy(false);
      setExecuting(false);
      onBusyChange(false);
    }
  }

  async function showEvidence(file, executionId = result.executionId) {
    setError('');
    try {
      await openEvidence({ file, executionId, token });
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function planDepuration() {
    if (busy || !projectId || !fullSelection) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    setDepuration(null);
    setDepurationConsent(false);
    try {
      const response = await request('/api/executor/web/depuration', token, {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify({ projectId, selections }),
      });
      setDepuration({ ...(await response.json()), selectionKey: JSON.stringify(selections) });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function runDepuration() {
    if (busy || !projectId || !depuration || !depurationConsent) return;
    const pending = depuration.changes.filter((change) => change.status !== 'applied');
    if (!pending.length) return;
    if (!await confirm({ title: 'Eliminar componentes del framework', tone: 'danger', confirmLabel: 'Eliminar componentes',
      message: `Se eliminarán o modificarán ${pending.length} componente(s) del framework de forma permanente: ${depuration.scenarios.map((item) => item.name).join(', ')}.`,
      details: ['Se guarda una copia de cada archivo y del Excel en WEB\\propuestas.'] })) return;
    const proposalId = depuration.proposalId;
    setBusy(true);
    onBusyChange(true);
    setError('');
    try {
      for (const change of pending) {
        const response = await request(`/api/automation/proposals/${proposalId}/changes/${change.id}/apply`, token, {
          method: 'POST', headers: jsonHeaders, body: JSON.stringify({ projectId, confirm: true }),
        });
        const applied = await response.json();
        setDepuration((current) => (current?.proposalId === proposalId
          ? { ...current, changes: current.changes.map((item) => (item.id === change.id ? { ...item, status: 'applied', backup: applied.backup } : item)) } : current));
      }
      setSelectedScenarios([]);
      setSelectedWebCases({});
      setResult(null);
      onActivity({ type: 'start', agent: kind, startedAt: Date.now(), received: { question: `Depurar: ${depuration.scenarios.map((item) => item.name).join(', ')}`, project: projectName } });
      onActivity({ type: 'success', agent: kind, delivered: { answer: 'Depuración aplicada: componentes eliminados con copia de respaldo.' } });
    } catch (failure) {
      setError(`Se detuvo la depuración: ${failure.message} Lo ya aplicado tiene copia en WEB\\propuestas; puedes volver a analizar.`);
    } finally {
      setScenariosVersion((version) => version + 1);
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function recoverEvidence() {
    setError('');
    try {
      const response = await request(`/api/executor/web/runs/${lastExecution.id}/evidence`, token);
      const omitted = Number(response.headers.get('X-Omitted-Pdfs'));
      setResult({
        executionId: lastExecution.id,
        exitCode: lastExecution.execution.exitCode,
        evidence: await response.json(),
        ...(omitted > 0 && { evidenceWarning: `No se muestran ${omitted} PDF cuya fecha de Word no permite atribuirlos a esta ejecución.` }),
      });
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function prepareCaseProposal() {
    if (busy || !projectId || !completeSelection || !pendingCases) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    setCaseProposal(null);
    try {
      const response = await request('/api/executor/web/proposals', token, {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify({ projectId, selections }),
      });
      setCaseProposal(await response.json());
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function applyCaseChange(change) {
    if (!await confirm({ title: 'Aprobar cambio', confirmLabel: 'Aprobar y aplicar',
      message: `Se modificará únicamente ${change.ruta}.`, details: ['Se guardará una copia original.'] })) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    try {
      const response = await request(`/api/automation/proposals/${caseProposal.proposalId}/changes/${change.id}/apply`, token, {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify({ projectId, confirm: true }),
      });
      const applied = await response.json();
      setCaseProposal((current) => ({ ...current, changes: current.changes.map((item) => item.id === applied.id ? applied : item) }));
      setScenariosVersion((version) => version + 1);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  function toggleScenario(scenario, checked) {
    setSelectedScenarios((current) => checked ? [...current, scenario.id] : current.filter((id) => id !== scenario.id));
    setSelectedWebCases((current) => ({ ...current, [scenario.id]: [] }));
    setCaseProposal(null);
    setResult(null);
  }

  function toggleCase(scenario, item, checked) {
    setSelectedWebCases((current) => ({ ...current, [scenario.id]: checked
      ? [...(current[scenario.id] || []), item.id]
      : (current[scenario.id] || []).filter((id) => id !== item.id) }));
    setCaseProposal(null);
    setResult(null);
  }

  return <section className="analyst-workspace" aria-label="Espacio de Test Executor">
    <div className="analyst-heading"><div><strong>Framework WEB</strong><small>Ejecuta casos existentes</small></div></div>
    <AgentProgress progress={progress} />
    <RoleNotice capability="executor:run" agent="Test Executor" />
    {!token ? <p>Conecta primero QA Analyst o Test Designer.</p> : <form className="analyst-form" onSubmit={submit}>
      <ScenarioPicker scenarios={webScenarios} selectedScenarios={selectedScenarios} selectedCases={selectedWebCases} loading={scenariosLoading}
        busy={busy} error={error} projectId={projectId} completeSelection={completeSelection} pendingCases={pendingCases} disabledCases={disabledCases}
        caseProposal={caseProposal} designs={designs} designId={designId} onToggleScenario={toggleScenario} onToggleCase={toggleCase}
        onRefresh={() => setScenariosVersion((version) => version + 1)} onPrepareProposal={prepareCaseProposal}
        onApplyCaseChange={applyCaseChange} onDesignChange={setDesignId} />
      <label className="analyst-consent">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span>Confirmo que revisé el ambiente y autorizo ejecutar los casos seleccionados.</span>
      </label>
      {(!projectId || !completeSelection || pendingCases || !consent) && <p role="status">
        Para habilitar Ejecutar WEB: {[!projectId && 'selecciona un proyecto', !completeSelection && 'elige escenarios y casos',
          pendingCases && 'aprueba los cambios pendientes', !consent && 'marca la autorización'].filter(Boolean).join('; ')}.
      </p>}
      <button className="analyst-button" type="submit" disabled={!projectId || !consent || busy || scenariosLoading || !completeSelection || pendingCases}>
        {busy ? 'Ejecutando…' : 'Ejecutar WEB'}
      </button>
    </form>}
    {token && <DepurationPanel projectId={projectId} busy={busy} loading={scenariosLoading} completeSelection={completeSelection}
      fullSelection={fullSelection} selectionKey={JSON.stringify(selections)} depuration={depuration} consent={depurationConsent}
      onConsentChange={setDepurationConsent} onPlan={planDepuration} onRun={runDepuration} onHide={() => setDepuration(null)} />}
    {error && <p className="analyst-error" role="alert">{error}</p>}
    {token && <div className="executor-console">      <strong>Consola {executing ? '· en vivo' : ''}</strong>
      <pre ref={consoleRef} aria-label="Consola de ejecución">{consoleOutput || 'La salida de la ejecución aparecerá aquí.'}</pre>
      <small>Se muestran los últimos 30 000 caracteres; pueden contener datos sensibles.</small>
      {lastExecution && <button className="analyst-link" type="button" disabled={busy} onClick={recoverEvidence}>Recuperar evidencias de la última ejecución</button>}
    </div>}
    {result && <div className="analyst-result"><ExecutorResult result={result} onShowEvidence={(file) => showEvidence(file)} /></div>}
  </section>;
}
