import React, { useState } from 'react';

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export default function AgentProgress({ progress }) {
  const [message, setMessage] = useState('');
  if (!progress.visible) return null;
  const text = `${progress.percent}% · ${progress.label}`;
  const { actions = {} } = progress;
  const paused = progress.state === 'paused' || progress.state === 'pausing';

  async function act(action) {
    setMessage('');
    try {
      await progress.act(action);
    } catch (error) {
      setMessage(error.message);
    }
  }

  return (
    <div className={`agent-progress${paused ? ' agent-progress--paused' : ''}`} role="progressbar" aria-label="Progreso del agente" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={progress.percent} aria-valuetext={text}>
      <div className="agent-progress__head"><span>{progress.label}</span><strong>{progress.percent}%</strong></div>
      <div className="agent-progress__track"><div className="agent-progress__fill" style={{ width: `${progress.percent}%` }} /></div>
      <small>Avance estimado por etapas · {clock(progress.elapsed)} transcurridos</small>
      {(actions.pause || actions.resume || actions.cancel) && (
        <div className="agent-progress__actions">
          {actions.pause && <button type="button" onClick={() => act('pause')} title="Se detiene antes de la siguiente llamada a Copilot">Pausar</button>}
          {actions.resume && <button type="button" onClick={() => act('resume')}>Reanudar</button>}
          {actions.cancel && <button type="button" className="agent-progress__cancel" onClick={() => act('cancel')}>Cancelar</button>}
        </div>
      )}
      {message && <small role="alert">{message}</small>}
    </div>
  );
}
