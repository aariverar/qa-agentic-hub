import React, { useEffect, useRef, useState } from 'react';
import { request } from '../api.js';

// Entrada al hub: código de acceso de este equipo y/o cuenta de GitHub (device flow: se copia un código en github.com/login/device).
export default function LoginForm({ prefix, intro, onToken, busy = false }) {
  const [config, setConfig] = useState(null);
  const [tokenInput, setTokenInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const [device, setDevice] = useState(null);
  const timer = useRef(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/config').then((response) => (response.ok ? response.json() : null)).then((value) => { if (active) setConfig(value); }).catch(() => {});
    return () => { active = false; clearTimeout(timer.current); };
  }, []);

  async function connect(event) {
    event.preventDefault();
    setError('');
    setConnecting(true);
    try {
      const accessToken = tokenInput.trim();
      await request('/api/documents', accessToken);
      onToken(accessToken);
      setTokenInput('');
    } catch (connectError) {
      setError(connectError.message);
    } finally {
      setConnecting(false);
    }
  }

  async function poll(loginId, interval) {
    timer.current = setTimeout(async () => {
      try {
        const response = await fetch('/api/auth/github/poll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId }) });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || `Error del servidor (${response.status}).`);
        if (body.status === 'ok') { setDevice(null); onToken(body.token); return; }
        poll(loginId, body.interval ?? interval);
      } catch (pollError) {
        setDevice(null);
        setError(pollError.message);
      }
    }, Math.max(1, interval) * 1000);
  }

  async function startGithub() {
    setError('');
    try {
      const response = await fetch('/api/auth/github/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `Error del servidor (${response.status}).`);
      setDevice(body);
      poll(body.loginId, body.interval);
    } catch (startError) {
      setError(startError.message);
    }
  }

  function cancelGithub() {
    clearTimeout(timer.current);
    setDevice(null);
  }

  const showCode = config?.accessCode !== false;
  return (
    <div className="login-form">
      {showCode && <form className="analyst-form" onSubmit={connect}>
        <p>{intro}</p>
        <label htmlFor={`${prefix}-token`}>Código de acceso</label>
        <input id={`${prefix}-token`} autoComplete="off" type="password" value={tokenInput} onChange={(event) => setTokenInput(event.target.value)} required />
        <button className="analyst-button" disabled={busy || connecting} type="submit">{connecting ? 'Conectando…' : 'Conectar'}</button>
      </form>}
      {config?.github && <div className="login-github analyst-form">
        {showCode && <p className="login-github__or">o</p>}
        {!device ? <button className="analyst-button analyst-button--secondary" type="button" onClick={startGithub} disabled={busy}>Entrar con GitHub</button> : (
          <div className="login-github__device" role="status">
            <p>1. Abre <a href={device.verificationUri} target="_blank" rel="noreferrer">{device.verificationUri}</a></p>
            <p>2. Escribe este código:</p>
            <strong className="login-github__code">{device.userCode}</strong>
            <p>Esperando tu autorización en GitHub…</p>
            <button className="analyst-link" type="button" onClick={cancelGithub}>Cancelar</button>
          </div>
        )}
      </div>}
      {error && <p className="analyst-error" role="alert">{error}</p>}
    </div>
  );
}
