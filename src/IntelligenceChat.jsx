import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { request } from './api.js';
import AgentProgress from './AgentProgress.jsx';
import LoginForm from './auth/LoginForm.jsx';
import RoleNotice from './auth/RoleNotice.jsx';
import { useAgentProgress } from './useAgentProgress.js';

export default function IntelligenceChat({ token, onTokenChange, onConnectedChange, onAnalyzingChange, otherAnalyzing, onActivity, projectId, projectName, trackingReady, onProgressChange }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const progress = useAgentProgress(token, onProgressChange);
  const transcript = useRef();
  const previousProject = useRef(projectId);

  useEffect(() => {
    if (previousProject.current === projectId) return;
    previousProject.current = projectId;
    setMessages([]);
    setDraft('');
    setError('');
    onActivity({ type: 'clearAgent', agent: 'intelligence' });
  }, [projectId, onActivity]);

  useEffect(() => {
    if (!token) {
      setMessages([]);
      setDraft('');
      setConsent(false);
      setError('');
      onConnectedChange(false);
      return;
    }
    let active = true;
    request('/api/documents', token).then(() => {
      if (active) onConnectedChange(true);
    }).catch((loadError) => {
      if (!active) return;
      onConnectedChange(false);
      setError(loadError.message);
    });
    return () => { active = false; };
  }, [token, onConnectedChange]);

  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [messages, busy]);

  async function send(event) {
    event.preventDefault();
    if (!trackingReady || busy || !draft.trim() || !consent) return;
    const message = { role: 'user', content: draft.trim() };
    const conversation = [...messages, message];
    setMessages(conversation);
    setDraft('');
    setBusy('ask');
    setError('');
    onAnalyzingChange(true);
    const progressId = progress.start();
    let succeeded = false;
    onActivity({
      type: 'start',
      agent: 'intelligence',
      startedAt: Date.now(),
      received: { question: message.content, project: projectName, historyCount: Math.min(messages.length, 10) },
    });
    try {
      const response = await request('/api/intelligence', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Progress-Id': progressId },
        body: JSON.stringify({ messages: conversation.slice(-11), consent, projectId }),
      });
      const { answer } = await response.json();
      succeeded = true;
      setMessages([...conversation, { role: 'assistant', content: answer }]);
      onActivity({ type: 'success', agent: 'intelligence', delivered: { answer, report: false } });
    } catch (sendError) {
      if (sendError.status === 401) onConnectedChange(false);
      setMessages(messages);
      setDraft(message.content);
      setError(sendError.message);
      onActivity({ type: 'failure', agent: 'intelligence', error: sendError.message, cancelled: sendError.cancelled });
    } finally {
      progress.finish(succeeded);
      setBusy('');
      onAnalyzingChange(false);
    }
  }

  return (
    <section className="analyst-workspace" aria-label="Chat de QA Intelligence">
      <div className="analyst-heading">
        <div><strong>Chat con Copilot</strong><small>Conversación con QA Intelligence</small></div>
        {token && <button className="analyst-link" disabled={Boolean(busy) || otherAnalyzing} onClick={() => onTokenChange('')} type="button">Salir</button>}
      </div>
      <AgentProgress progress={progress} />
      <p className="chat-context">Solo QA Intelligence recibe y responde los mensajes de este chat.</p>
      <RoleNotice capability="intelligence:use" agent="QA Intelligence" />
      {!token ? (
        <LoginForm prefix="intelligence" busy={Boolean(busy)} onToken={onTokenChange}
          intro="Introduce el código de acceso mostrado en la terminal del servidor. El acceso es compartido con los demás agentes." />
      ) : (
        <>
          <div className="chat-toolbar">
            <p>Solo texto. No accede a tus documentos ni ejecuta herramientas.</p>
            <button className="analyst-link" disabled={Boolean(busy) || messages.length === 0} onClick={() => {
              setMessages([]); setDraft(''); setError('');
              onActivity({ type: 'clearAgent', agent: 'intelligence' });
            }} type="button">Nuevo chat</button>
          </div>
          <div className="chat-transcript" ref={transcript} role="log" aria-label="Conversación" aria-live="polite">
            {messages.length === 0 && <p className="chat-empty">Escribe una pregunta para comenzar.</p>}
            {messages.map((message, index) => (
              <article className={`chat-message chat-message--${message.role}`} key={index}>
                <strong>{message.role === 'user' ? 'Tú' : 'QA Intelligence'}</strong>
                {message.role === 'user'
                  ? <p>{message.content}</p>
                  : <div className="chat-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: () => null }}>{message.content}</ReactMarkdown></div>}
              </article>
            ))}
            {busy === 'ask' && <p className="chat-thinking" role="status">QA Intelligence está respondiendo…</p>}
          </div>
          <p className="chat-context">Se envían tu mensaje y hasta los 10 mensajes anteriores. El chat se borra al recargar, salir o cambiar de proyecto.</p>
          <form className="analyst-form" onSubmit={send}>
            <label htmlFor="intelligence-message">Tu mensaje</label>
            <textarea id="intelligence-message" rows="3" maxLength={4000} value={draft} disabled={Boolean(busy)}
              placeholder="Escribe tu pregunta…" onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }} required />
            <label className="analyst-consent">
              <input type="checkbox" checked={consent} disabled={Boolean(busy)} onChange={(event) => setConsent(event.target.checked)} />
              <span>Autorizo enviar estos mensajes a Copilot y confirmo que no contienen información sensible.</span>
            </label>
            {!trackingReady && <p>La actividad no está disponible. Conecta el servidor actualizado para poder consultar.</p>}
            <button className="analyst-button" disabled={!trackingReady || !draft.trim() || !consent || Boolean(busy)} type="submit">
              {busy === 'ask' ? 'Respondiendo…' : 'Enviar'}
            </button>
          </form>
        </>
      )}
      {error && <p className="analyst-error" role="alert">{error}</p>}
    </section>
  );
}
