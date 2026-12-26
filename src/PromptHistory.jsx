import React, { useEffect, useRef, useState } from 'react';
import { fetchPromptContent, fetchPromptVersions, promptPageSize } from './promptHistory.js';

export default function PromptHistory() {
  const [open, setOpen] = useState(false);
  const [agent, setAgent] = useState('analyst');
  const [versions, setVersions] = useState(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [revision, setRevision] = useState('main');
  const [content, setContent] = useState(null);
  const [contentBusy, setContentBusy] = useState(false);
  const [contentError, setContentError] = useState('');
  const [retryContent, setRetryContent] = useState(0);
  const historyController = useRef(null);

  async function loadVersions(nextPage, selectedAgent = agent) {
    const controller = new AbortController();
    historyController.current = controller;
    setHistoryBusy(true);
    setHistoryError('');
    try {
      const items = await fetchPromptVersions(nextPage, controller.signal, selectedAgent);
      setVersions((current) => nextPage === 1 ? items : [...current, ...items]);
      setPage(nextPage);
      setHasMore(items.length === promptPageSize);
    } catch (error) {
      if (error.name !== 'AbortError') setHistoryError(error.message);
    } finally {
      if (!controller.signal.aborted) setHistoryBusy(false);
    }
  }

  useEffect(() => () => historyController.current?.abort(), []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setContent(null);
    setContentError('');
    setContentBusy(true);
    fetchPromptContent(revision, controller.signal, agent).then((text) => setContent({ agent, revision, text })).catch((error) => {
      if (error.name !== 'AbortError') setContentError(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setContentBusy(false);
    });
    return () => controller.abort();
  }, [open, agent, revision, retryContent]);

  function changeAgent(nextAgent) {
    historyController.current?.abort();
    setAgent(nextAgent);
    setVersions(null);
    setPage(0);
    setHasMore(false);
    setHistoryError('');
    setHistoryBusy(false);
    setRevision('main');
    loadVersions(1, nextAgent);
  }

  return (
    <details className="prompt-history" onToggle={(event) => {
      const isOpen = event.currentTarget.open;
      setOpen(isOpen);
      if (isOpen && versions === null && !historyBusy && !historyError) loadVersions(1);
    }}>
      <summary>Prompts e historial</summary>
      {open && (
        <div className="prompt-history__content">
          <label htmlFor="prompt-history-agent">Agente</label>
          <select id="prompt-history-agent" value={agent} onChange={(event) => changeAgent(event.target.value)}>
            <option value="analyst">QA Analyst</option>
            <option value="designer">Test Designer</option>
          </select>
          <p>Solo lectura. Se muestra el archivo del agente; la aplicación añade instrucciones para generar el Excel.</p>
          <button className="prompt-history__version" type="button" aria-pressed={revision === 'main'} onClick={() => setRevision('main')}>
            Versión actual de main
          </button>
          <div className="prompt-history__heading">Historial de cambios</div>
          {historyBusy && <p role="status">Cargando historial…</p>}
          {historyError && (
            <div>
              <p className="prompt-history__error" role="alert">{historyError}</p>
              <button className="analyst-link" type="button" onClick={() => loadVersions(page + 1)}>Reintentar historial</button>
            </div>
          )}
          {versions?.length === 0 && <p>No hay versiones en el historial de este archivo.</p>}
          {versions?.map((version) => (
            <button
              className="prompt-history__version"
              type="button"
              key={version.sha}
              aria-pressed={revision === version.sha}
              onClick={() => setRevision(version.sha)}
            >
              <strong>{version.sha.slice(0, 7)} · {version.message}</strong>
              <small>{new Date(version.date).toLocaleString('es')} · {version.author}</small>
            </button>
          ))}
          {hasMore && !historyBusy && !historyError && (
            <button className="analyst-link" type="button" onClick={() => loadVersions(page + 1)}>Cargar más versiones</button>
          )}
          <div className="prompt-history__heading">{revision === 'main' ? 'Archivo actual de main' : `Versión ${revision.slice(0, 7)}`}</div>
          {contentBusy && <p role="status">Cargando prompt…</p>}
          {contentError && (
            <div>
              <p className="prompt-history__error" role="alert">{contentError}</p>
              <button className="analyst-link" type="button" onClick={() => setRetryContent((value) => value + 1)}>Reintentar prompt</button>
            </div>
          )}
          {content?.agent === agent && content.revision === revision && <pre className="prompt-history__text">{content.text}</pre>}
          <p>Los demás agentes aún no tienen prompts conectados.</p>
        </div>
      )}
    </details>
  );
}
