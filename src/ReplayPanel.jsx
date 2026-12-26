import React, { useEffect, useRef, useState } from 'react';
import { request } from './api.js';
import { useConfirm } from './ConfirmDialog.jsx';

const statusNames = { passed: 'Correcto', failed: 'Fallido', skipped: 'Omitido', not_run: 'Sin ejecutar', warning: 'Advertencia' };
const overallNames = { running: 'Reproduciendo…', passed: 'Reproducción correcta', failed: 'Reproducción con fallos', cancelled: 'Reproducción cancelada' };
const describe = (step) => (step.action === 'navigate' ? `Navegar a ${step.page}` : `${step.action === 'assert' ? 'Validar' : step.action === 'click' ? 'Clic en' : 'Datos en'} ${step.label || step.selector || 'la página'}`);

// Reproduce lo grabado en una ventana limpia antes de generar código: resultado por paso, captura e informe descargable.
export default function ReplayPanel({ token, projectId, projectName, steps, disabled }) {
  const confirm = useConfirm();
  const [replay, setReplay] = useState(null);
  const [snapshot, setSnapshot] = useState('');
  const [secrets, setSecrets] = useState({});
  const [consent, setConsent] = useState(false);
  const [headless, setHeadless] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [shots, setShots] = useState({});
  const active = useRef(null);

  const protectedIndexes = steps.map((step, index) => (step.value === '[PROTEGIDO]' && !step.skip ? index : -1)).filter((index) => index >= 0);
  const runnable = steps.some((step) => step.action !== 'navigate' && !step.skip);
  const stale = Boolean(replay) && snapshot !== JSON.stringify(steps);
  const running = replay?.status === 'running';
  const base = (id) => `/api/automation/replays/${id}`;
  const query = `projectId=${encodeURIComponent(projectId)}`;

  useEffect(() => { active.current = replay; }, [replay]);
  useEffect(() => () => {
    if (active.current?.status === 'running') request(`${base(active.current.id)}?${query}`, token, { method: 'DELETE' }).catch(() => {});
  }, [projectId, token]);

  useEffect(() => {
    if (!running) return undefined;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const value = await (await request(`${base(replay.id)}?${query}`, token)).json();
        if (alive) setReplay(value);
      } catch (failure) {
        if (alive) setError(`No se pudo consultar la reproducción: ${failure.message}`);
      }
    }, 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [running, replay?.id, projectId, token]);

  async function start() {
    if (!await confirm({ title: 'Reproducir el flujo', tone: 'warning', confirmLabel: 'Reproducir',
      message: 'Se abrirá una ventana limpia (sin cookies ni sesión previa) y se ejecutarán las acciones grabadas.',
      details: ['Son acciones reales: pueden modificar datos del ambiente. Usa un ambiente autorizado y datos ficticios.', 'Los valores protegidos que escribas aquí no se guardan.'] })) return;
    setWorking(true);
    setError('');
    setShots({});
    try {
      const provided = Object.fromEntries(protectedIndexes.filter((index) => secrets[index]).map((index) => [index, secrets[index]]));
      const value = await (await request('/api/automation/replays', token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, steps, confirm: true, secrets: provided, headless }),
      })).json();
      setSnapshot(JSON.stringify(steps));
      setReplay(value);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setWorking(false);
    }
  }

  async function cancel() {
    try {
      await request(`${base(replay.id)}?${query}`, token, { method: 'DELETE' });
      setReplay(null);
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function loadShot(index) {
    if (shots[index]) return;
    try {
      const blob = await (await request(`${base(replay.id)}/steps/${index}/screenshot?${query}`, token)).blob();
      setShots((current) => ({ ...current, [index]: URL.createObjectURL(blob) }));
    } catch (failure) {
      setError(failure.message);
    }
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadReport() {
    try {
      const blob = await (await request(`${base(replay.id)}/report?${query}&projectName=${encodeURIComponent(projectName ?? '')}`, token)).blob();
      download(blob, 'informe-reproduccion.html');
    } catch (failure) {
      setError(failure.message);
    }
  }

  // Los valores protegidos nunca se exportan.
  const downloadFlow = () => download(new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), steps }, null, 2)], { type: 'application/json' }), 'flujo-grabado.json');

  const results = new Map((replay?.results ?? []).map((item) => [item.index, item]));
  const counts = (status) => (replay?.results ?? []).filter((item) => item.status === status).length;

  return <section className="replay-panel" aria-label="Reproducir la grabación">
    <strong>Reproducir en una ventana limpia</strong>
    <p>Comprueba el flujo antes de generar el código: cada paso se ejecuta en una ventana nueva (sin cookies ni sesión) y se muestra su resultado y una captura. Omite pasos o cambia su espera en la revisión de arriba.</p>
    {protectedIndexes.map((index) => <div key={index} className="replay-panel__secret">
      <label htmlFor={`replay-secret-${index}`}>Valor para «{steps[index].label || steps[index].selector}» (paso {index + 1}; no se guarda)</label>
      <input id={`replay-secret-${index}`} type="password" autoComplete="off" value={secrets[index] ?? ''} disabled={disabled || running}
        onChange={(event) => setSecrets((current) => ({ ...current, [index]: event.target.value }))} />
    </div>)}
    <label className="analyst-consent">
      <input type="checkbox" checked={consent} disabled={disabled || running} onChange={(event) => setConsent(event.target.checked)} />
      <span>Confirmo que puedo ejecutar este flujo en el ambiente y que usa datos ficticios.</span>
    </label>
    <label className="analyst-consent">
      <input type="checkbox" checked={headless} disabled={disabled || running} onChange={(event) => setHeadless(event.target.checked)} />
      <span>Ejecutar sin mostrar la ventana.</span>
    </label>
    <div className="replay-panel__actions">
      <button className="analyst-button" type="button" onClick={start} disabled={disabled || working || running || !consent || !runnable}>{running ? 'Reproduciendo…' : 'Reproducir en ventana limpia'}</button>
      {running && <button className="analyst-link" type="button" onClick={cancel}>Cancelar reproducción</button>}
      <button className="analyst-link" type="button" onClick={downloadFlow} disabled={!steps.length}>Descargar flujo (JSON)</button>
    </div>
    {error && <p className="analyst-error" role="alert">{error}</p>}
    {replay && <div className="replay-panel__result" role="status" aria-label="Resultado de la reproducción">
      <strong>{overallNames[replay.status] ?? replay.status}</strong>
      <div className="replay-panel__bar"><i style={{ width: `${replay.total ? Math.round((replay.done / replay.total) * 100) : 0}%` }} /></div>
      <small>{counts('passed') + counts('warning')} correctos · {counts('failed')} fallidos · {counts('skipped')} omitidos · {replay.done} de {replay.total} pasos procesados</small>
      {replay.error && <p className="analyst-error">{replay.error}</p>}
      {stale && <p className="role-notice">Cambiaste los pasos después de esta reproducción: vuelve a reproducir para ver el resultado actual.</p>}
      <ol className="replay-panel__steps">
        {steps.map((step, index) => {
          const result = results.get(index);
          return <li key={index} className={`replay-step replay-step--${result?.status ?? 'pending'}`}>
            <details onToggle={(event) => { if (event.currentTarget.open && result?.hasShot) loadShot(index); }}>
              <summary>
                <span className="replay-step__badge">{result ? statusNames[result.status] : running ? '…' : '—'}</span>
                {index + 1}. {describe(step)}{result?.ms != null ? ` · ${(result.ms / 1000).toFixed(1)} s` : ''}
                {result?.healed && ' · usó un localizador alternativo'}
              </summary>
              {result?.error && <p className={result.status === 'failed' ? 'analyst-error' : ''}>{result.error}</p>}
              {result?.used && <small>Localizador: <code>{result.used}</code></small>}
              {shots[index] && <img className="replay-step__shot" alt={`Captura del paso ${index + 1}`} src={shots[index]} />}
            </details>
          </li>;
        })}
      </ol>
      {!running && <button className="analyst-button analyst-button--secondary" type="button" onClick={downloadReport}>Descargar informe HTML</button>}
    </div>}
  </section>;
}
