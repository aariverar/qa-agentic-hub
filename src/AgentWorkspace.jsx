import React, { useEffect, useRef, useState } from 'react';
import { request } from './api.js';
import { useConfirm } from './ConfirmDialog.jsx';
import AgentProgress from './AgentProgress.jsx';
import LoginForm from './auth/LoginForm.jsx';
import RoleNotice from './auth/RoleNotice.jsx';
import CriticReport from './CriticReport.jsx';
import { useAgentProgress } from './useAgentProgress.js';

export default function AgentWorkspace({
  kind, token, onTokenChange, onConnectedChange, onAnalyzingChange,
  libraryVersion, onLibraryChange, otherAnalyzing, onReview,
  onActivity, projectId, projectName, trackingReady, runs, onProgressChange, chain = null, onChain, onChainConsumed,
}) {
  const confirm = useConfirm();
  const isDesigner = kind === 'designer';
  const name = isDesigner ? 'Test Designer' : 'QA Analyst';
  const [documents, setDocuments] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [file, setFile] = useState(null);
  const [documentsOpen, setDocumentsOpen] = useState(true);
  const [question, setQuestion] = useState('');
  const [consent, setConsent] = useState(false);
  const [independentReview, setIndependentReview] = useState(true);
  const [chainToDesigner, setChainToDesigner] = useState(true);
  const [analystRunId, setAnalystRunId] = useState('');
  const [handoff, setHandoff] = useState(null);
  const [result, setResult] = useState(null);
  const [resultProject, setResultProject] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const progress = useAgentProgress(token, onProgressChange);
  const fileInput = useRef();
  const loadedToken = useRef('');
  const prefix = `agent-${kind}`;

  // Test Designer puede trabajar sobre una entrega aprobada o sobre una que aún espera su aprobación (encadenado).
  const approvedRuns = runs.filter((run) => projectId && run.projectId === projectId && run.agent === 'analyst'
    && run.status === 'completed' && ['approved', 'pending'].includes(run.review) && run.hasHandoff);

  // Encadenado desde QA Analyst: Test Designer arranca solo con la entrega recién generada.
  useEffect(() => {
    if (!isDesigner || !chain || !token || !trackingReady || busy || chain.projectId !== projectId) return;
    onChainConsumed?.();
    setQuestion(chain.question);
    setSelectedIds(chain.documentIds);
    setConsent(true);
    setAnalystRunId(chain.analystRunId);
    submitQuestion(null, { question: chain.question, documentIds: chain.documentIds, consent: true, analystRunId: chain.analystRunId, allowPending: true, chained: true });
  }, [isDesigner, chain, token, trackingReady, busy, projectId]);

  useEffect(() => {
    setAnalystRunId('');
    setHandoff(null);
  }, [projectId, token]);

  useEffect(() => {
    if (!analystRunId || !projectId || !token) {
      setHandoff(null);
      return undefined;
    }
    let active = true;
    setHandoff(null);
    request(`/api/executions/${analystRunId}/handoff?projectId=${encodeURIComponent(projectId)}`, token)
      .then((response) => response.json())
      .then((value) => { if (active) setHandoff(value); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [analystRunId, projectId, token]);

  useEffect(() => {
    if (!token) {
      loadedToken.current = '';
      setDocuments([]);
      setSelectedIds([]);
      setResult(null);
      setConsent(false);
      setQuestion('');
      setFile(null);
      setAnalystRunId('');
      setError('');
      onConnectedChange(false);
      return;
    }
    let active = true;
    request('/api/documents', token).then((response) => response.json()).then((items) => {
      if (!active) return;
      const firstLoad = loadedToken.current !== token;
      loadedToken.current = token;
      setDocuments(items);
      setSelectedIds((current) => firstLoad
        ? (isDesigner ? [] : items.map((item) => item.id))
        : current.filter((id) => items.some((item) => item.id === id)));
      if (firstLoad) setDocumentsOpen(items.length === 0 || isDesigner);
      onConnectedChange(true);
    }).catch((loadError) => {
      if (!active) return;
      onConnectedChange(false);
      setError(loadError.message);
    });
    return () => { active = false; };
  }, [token, libraryVersion, isDesigner, onConnectedChange]);

  async function uploadDocument(event) {
    event.preventDefault();
    if (!file) return;
    setBusy('upload');
    setError('');
    try {
      const form = new FormData();
      form.append('document', file);
      const response = await request('/api/documents', token, { method: 'POST', body: form });
      const item = await response.json();
      setDocuments((current) => [...current, item]);
      setSelectedIds((current) => [...current, item.id]);
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      setDocumentsOpen(false);
      onLibraryChange();
    } catch (uploadError) {
      if (uploadError.status === 401) onConnectedChange(false);
      setError(uploadError.message);
    } finally {
      setBusy('');
    }
  }

  async function submitQuestion(event, overrides = null) {
    event?.preventDefault();
    if (!trackingReady || busy) return;
    const input = { question, documentIds: selectedIds, consent, analystRunId, ...overrides };
    const pendingSource = isDesigner && input.analystRunId && approvedRuns.find((run) => run.id === input.analystRunId)?.review === 'pending';
    setBusy('ask');
    onAnalyzingChange(true);
    setError('');
    setResult(null);
    const progressId = progress.start();
    let succeeded = false;
    onActivity({
      type: 'start',
      agent: kind,
      startedAt: Date.now(),
      received: {
        question: input.question.trim(),
        project: projectName,
        documents: documents.filter((item) => input.documentIds.includes(item.id)).map((item) => item.name),
        analystInput: Boolean(isDesigner && input.analystRunId),
      },
    });
    try {
      const body = { question: input.question, documentIds: input.documentIds, consent: input.consent, projectId };
      if (isDesigner && !independentReview) body.independentReview = false;
      if (isDesigner && input.analystRunId) body.analystRunId = input.analystRunId;
      if (isDesigner && (input.allowPending || pendingSource)) body.allowPending = true;
      const response = await request(isDesigner ? '/api/designer' : '/api/analyst', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Progress-Id': progressId },
        body: JSON.stringify(body),
      });
      const output = await response.json();
      succeeded = true;
      setResult({ ...output, chained: Boolean(overrides?.chained), chainingNext: !isDesigner && chainToDesigner && Boolean(projectId && output.handoff) });
      setResultProject(projectId);
      onActivity({
        type: 'success',
        agent: kind,
        usedAnalystInput: output.usedAnalystInput === true,
        delivered: {
          answer: output.answer,
          report: true,
          handoff: !isDesigner && Boolean(projectId && output.handoff),
          sources: output.sources,
          usedAnalystInput: output.usedAnalystInput === true,
        },
      });
      // Red de agentes: la entrega recién generada pasa sola a Test Designer.
      if (!isDesigner && chainToDesigner && projectId && output.handoff && output.executionId && onChain) {
        onChain({
          projectId, analystRunId: output.executionId, documentIds: input.documentIds,
          question: `Diseña los casos de prueba de todos los requerimientos, riesgos y criterios de la entrega de QA Analyst, verificándolos con los documentos. Consulta original del análisis: ${input.question.trim()}`.slice(0, 4000),
        });
      }
    } catch (questionError) {
      if (questionError.status === 401) onConnectedChange(false);
      setError(questionError.message);
      onActivity({ type: 'failure', agent: kind, error: questionError.message, cancelled: questionError.cancelled });
    } finally {
      progress.finish(succeeded);
      setBusy('');
      onAnalyzingChange(false);
    }
  }

  async function download(path, filename) {
    setError('');
    try {
      const response = await request(path, token);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      if (downloadError.status === 401) onConnectedChange(false);
      setError(downloadError.message);
    }
  }

  async function deleteDocument(item) {
    if (!await confirm({ title: 'Eliminar documento', tone: 'danger', confirmLabel: 'Eliminar',
      message: `¿Eliminar "${item.name}" de la biblioteca compartida?`,
      details: ['Se borran permanentemente la copia local y su texto indexado, para ambos agentes.', 'No se eliminan el archivo original, los análisis e informes existentes ni la información ya enviada a Copilot.'] })) return;
    setBusy('delete');
    setError('');
    try {
      await request(`/api/documents/${item.id}`, token, { method: 'DELETE' });
      setDocuments((current) => current.filter((document) => document.id !== item.id));
      setSelectedIds((current) => current.filter((id) => id !== item.id));
      onLibraryChange();
    } catch (deleteError) {
      if (deleteError.status === 401) onConnectedChange(false);
      if (deleteError.status === 404) onLibraryChange();
      setError(deleteError.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="analyst-workspace" aria-label={`Espacio de ${name}`}>
      <div className="analyst-heading">
        <div>
          <strong>Interacción</strong>
          <small>{isDesigner ? 'Diseña pruebas con tus fuentes' : 'Consulta documentos con Copilot'}</small>
        </div>
        {token && <button className="analyst-link" disabled={Boolean(busy) || otherAnalyzing} onClick={() => onTokenChange('')} type="button">Salir</button>}
      </div>

      <AgentProgress progress={progress} />
      <RoleNotice capability={isDesigner ? 'designer:run' : 'analyst:run'} agent={name} />
      {!token ? (
        <LoginForm prefix={prefix} busy={Boolean(busy)} onToken={onTokenChange}
          intro="Inicia el servidor local y copia el código de acceso mostrado en su terminal. El acceso es compartido por ambos agentes." />
      ) : (
        <form className="analyst-form" onSubmit={submitQuestion}>
          <label htmlFor={`${prefix}-question`}>{isDesigner ? '¿Qué pruebas necesitas diseñar?' : '¿Qué necesitas analizar?'}</label>
          <textarea
            id={`${prefix}-question`}
            rows="5"
            maxLength={4000}
            placeholder={isDesigner ? 'Ej. Diseña escenarios y casos para los requisitos seleccionados.' : 'Ej. Analiza los requisitos y riesgos del documento.'}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            required
          />
          {isDesigner && (
            <div className="designer-handoff">
              <label className="analyst-consent" htmlFor={`${prefix}-handoff`}>
                <span>Entrega de QA Analyst (opcional)</span>
              </label>
              <select id={`${prefix}-handoff`} value={analystRunId} disabled={Boolean(busy)} onChange={(event) => setAnalystRunId(event.target.value)}>
                <option value="">Solo documentos</option>
                {approvedRuns.map((run) => <option key={run.id} value={run.id}>Versión {run.version} · {new Date(run.startedAt).toLocaleString('es')}{run.review === 'pending' ? ' · pendiente de aprobación' : ''}</option>)}
              </select>
              {!projectId ? <p>Selecciona un proyecto para usar una entrega de QA Analyst.</p> : approvedRuns.length === 0 ? (
                <p>Aún no hay entregas de QA Analyst en este proyecto. Si activas «Encadenar con Test Designer» en QA Analyst, este agente arranca solo al terminar.</p>
              ) : (
                <>
                  {approvedRuns.find((run) => run.id === analystRunId)?.review === 'pending' && <p className="role-notice">Estás usando una entrega sin aprobar: el diseño quedará pendiente hasta que se apruebe la entrega de QA Analyst.</p>}
                  {handoff && <details>
                    <summary>Revisar entrega de QA Analyst</summary>
                    <pre className="designer-handoff__answer">{JSON.stringify(handoff, null, 2)}</pre>
                  </details>}
                </>
              )}
            </div>
          )}
          <details className="analyst-library" open={documentsOpen} onToggle={(event) => setDocumentsOpen(event.currentTarget.open)}>
            <summary>Documentos <span>{selectedIds.length} seleccionados</span></summary>
            <div className="analyst-library__content">
              <label htmlFor={`${prefix}-file`}>Añadir a la biblioteca local compartida</label>
              <p>PDF, DOCX, TXT, MD o XLSX · Máximo 10 MB. Los archivos permanecen hasta que los elimines.</p>
              <input ref={fileInput} id={`${prefix}-file`} type="file" accept=".pdf,.docx,.txt,.md,.xlsx" onChange={(event) => setFile(event.target.files[0] || null)} />
              <button className="analyst-button analyst-button--secondary" disabled={!file || Boolean(busy)} onClick={uploadDocument} type="button">
                {busy === 'upload' ? 'Procesando…' : 'Añadir documento'}
              </button>
              <div className="analyst-documents">
                {documents.length === 0 && <p>Aún no hay documentos cargados.</p>}
                {documents.map((item) => (
                  <div className="analyst-document" key={item.id}>
                    <label>
                      <input type="checkbox" checked={selectedIds.includes(item.id)} disabled={Boolean(busy)} onChange={(event) => setSelectedIds((current) => (
                        event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id)
                      ))} />
                      <span title={item.name}>{item.name}</span>
                    </label>
                    <button className="analyst-link" disabled={Boolean(busy)} onClick={() => download(`/api/documents/${item.id}/download`, item.name)} type="button">Abrir</button>
                    <button className="analyst-link analyst-link--danger" aria-label={`Eliminar ${item.name}`} disabled={Boolean(busy) || otherAnalyzing} onClick={() => deleteDocument(item)} type="button">
                      {busy === 'delete' ? 'Eliminando…' : 'Eliminar'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </details>
          <label className="analyst-consent">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>{isDesigner
              ? 'Confirmo que la consulta, los documentos y la entrega de QA seleccionados no contienen información sensible y autorizo enviar la consulta, fragmentos y la entrega seleccionada a Copilot.'
              : 'Confirmo que la consulta y los documentos seleccionados no contienen información sensible y autorizo enviar la consulta y fragmentos a Copilot.'}</span>
          </label>
          {isDesigner && <label className="analyst-consent">
            <input type="checkbox" checked={independentReview} onChange={(event) => setIndependentReview(event.target.checked)} />
            <span>Revisión independiente: otro modelo revisa los casos contra los requerimientos y las fuentes (tarda más, pero reduce revisiones de pares).</span>
          </label>}
          {!isDesigner && <label className="analyst-consent">
            <input type="checkbox" checked={chainToDesigner && Boolean(projectId)} disabled={!projectId} onChange={(event) => setChainToDesigner(event.target.checked)} />
            <span>Encadenar con Test Designer: al terminar, el análisis pasa solo a Test Designer, que diseña los casos de cada requerimiento y riesgo. {projectId ? 'Se envían a Copilot los mismos documentos y el análisis generado.' : 'Selecciona un proyecto para encadenar.'}</span>
          </label>}
          {!trackingReady && <p>La actividad no está disponible. Conecta el servidor actualizado para poder consultar.</p>}
          {!isDesigner && !projectId && <p>Sin proyecto puedes analizar documentos, pero la entrega no podrá aprobarse ni transferirse.</p>}
          <button className="analyst-button" disabled={!trackingReady || !question.trim() || (!selectedIds.length && !(isDesigner && analystRunId && handoff)) || (analystRunId && (!handoff || !approvedRuns.some((run) => run.id === analystRunId))) || !consent || Boolean(busy)} type="submit">
            {busy === 'ask' ? (isDesigner ? 'Diseñando…' : 'Analizando…') : 'Consultar al agente'}
          </button>
        </form>
      )}

      {error && <p className="analyst-error" role="alert">{error}</p>}
      {result && (
        <div className="analyst-result">
          <strong>Respuesta</strong>
          {resultProject !== projectId && <p>Este resultado pertenece al proyecto anterior, no al proyecto activo.</p>}
          {result.version && <p>Versión {result.version} · consulta su revisión en Indicadores.</p>}
          <p>{result.answer}</p>
          {result.usedAnalystInput && <p>Se utilizó la entrega de QA Analyst{result.chained ? ' (encadenado automáticamente desde QA Analyst)' : ''}.</p>}
          {result.chainingNext && <p className="role-notice" role="status">Análisis listo. Test Designer arranca solo con esta entrega: sigue su avance en el panel de ese agente.</p>}
          {isDesigner && result.handoff?.trace?.requirements?.length > 0 && (() => {
            const links = result.handoff.trace.requirements;
            const covered = links.filter((link) => link.cases.length).length;
            return <p>Cobertura de los requerimientos del analista: {covered} de {links.length}{covered < links.length ? ` · sin casos: ${links.filter((link) => !link.cases.length).map((link) => link.id).join(', ')}` : ''}.</p>;
          })()}
          {isDesigner && result.chained && <p className="role-notice">Este diseño se basa en una entrega de QA Analyst aún sin aprobar. Apruébala en Indicadores y después aprueba el diseño.</p>}
          {result.contractWarnings?.length > 0 && <p className="role-notice" role="status">Advertencia de consistencia: {result.contractWarnings.join(' ')}</p>}
          <CriticReport review={result.review} />
          <strong>Fragmentos consultados</strong>
          {result.sources.length ? (
            <ul>{result.sources.map((source, index) => (
              <li key={`${source.documentId}-${source.location}-${index}`}>{source.name} · {source.location}</li>
            ))}</ul>
          ) : <p>No se seleccionaron documentos para esta consulta.</p>}
          <button className="analyst-button analyst-button--secondary" onClick={() => download(`/api/reports/${result.reportId}`, isDesigner ? 'diseno-pruebas.xlsx' : 'analisis-qa.xlsx')} type="button">
            Descargar Excel
          </button>
          {projectId && <button className="analyst-button analyst-button--secondary" onClick={onReview} type="button">Revisar en Indicadores</button>}
        </div>
      )}
    </section>
  );
}
