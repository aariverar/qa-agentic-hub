import React from 'react';

// Revisión del framework WEB con chat: solo propone cambios; cada modificación se aprueba por separado.
export default function ReviewChat({ projectId, busy, reviewing, consent, onConsentChange, messages, draft, onDraftChange, error, transcriptRef, onReview, onClear }) {
  return (
    <div className="automation-section">
      <strong>Revisión del framework WEB</strong>
      <p>Analiza features, steps, pages, bibliotecas, requirements.txt, behave.ini y cabeceras Excel. Excluye filas Excel, database.ini, browser.properties, reportes y evidencias. Revisa antes que los archivos incluidos no contengan datos sensibles.</p>
      <label className="analyst-consent">
        <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => onConsentChange(event.target.checked)} />
        <span>Autorizo enviar ese código a Copilot junto con los mensajes del chat y confirmo que no contienen información sensible.</span>
      </label>
      <p>La revisión solo propone cambios. Cada modificación o eliminación requiere aprobación individual.</p>
      <button className="analyst-button analyst-button--secondary" type="button" disabled={!projectId || !consent || busy} onClick={() => onReview()}>
        Revisar Incosistencias de Framework
      </button>
      <div className="chat-toolbar">
        <strong>Chat de revisión</strong>
        <button className="analyst-link" type="button" disabled={busy || (!messages.length && !draft)} onClick={onClear}>Limpiar chat</button>
      </div>
      <div className="chat-transcript automation-review-chat" ref={transcriptRef} role="log" aria-label="Chat de revisión del framework" aria-live="polite">
        {messages.length === 0 && <p className="chat-empty">Solicita un cambio específico o inicia una revisión general.</p>}
        {messages.map((message, index) => <article className={`chat-message chat-message--${message.role}`} key={index}>
          <strong>{message.role === 'user' ? 'Tú' : 'Automation Engineer'}</strong>
          <p>{message.content}</p>
        </article>)}
        {reviewing && <p className="chat-thinking" role="status">Automation Engineer está revisando…</p>}
      </div>
      <p>Se envían tu solicitud, hasta 10 mensajes anteriores y el estado actual del framework; no se envía el contenido de propuestas sin aplicar. El chat es temporal.</p>
      <p>Una nueva revisión reemplaza la propuesta visible. Los cambios ya aplicados no se revierten.</p>
      <label htmlFor="automation-review-message">Solicitar cambios específicos</label>
      <textarea id="automation-review-message" rows="3" maxLength={4000} value={draft} disabled={busy}
        placeholder="Por ejemplo: revisa los steps del carrito y propone una reparación."
        onChange={(event) => onDraftChange(event.target.value)} />
      <button className="analyst-button analyst-button--secondary" type="button" disabled={!projectId || !consent || busy || !draft.trim()}
        onClick={() => onReview(draft)}>Enviar solicitud</button>
      {error && <p className="analyst-error" role="alert">{error}</p>}
    </div>
  );
}
