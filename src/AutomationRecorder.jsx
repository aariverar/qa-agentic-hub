import React, { useEffect, useMemo, useRef, useState } from 'react';
import { request } from './api.js';
import { useConfirm } from './ConfirmDialog.jsx';
import ReplayPanel from './ReplayPanel.jsx';
import { checklistOf, linkCoverage, suggestLinks } from '../shared/caseBrief.js';

const actionLabels = {
  navigate: 'Navegar', click: 'Clic', fill: 'Ingresar dato',
  select: 'Seleccionar', check: 'Marcar', press: 'Pulsar tecla', assert: 'Validar',
};
const locatorKinds = { testid: 'Atributo de prueba', id: 'Id', role: 'Rol y nombre', name: 'Atributo name', placeholder: 'Placeholder', text: 'Texto', css: 'Ruta CSS' };
const assertionLabels = {
  text: 'El texto es igual a…', contains: 'El texto contiene…', visible: 'Está visible', hidden: 'No está visible', enabled: 'Está habilitado',
  disabled: 'Está deshabilitado', value: 'El valor es…', checked: 'Está marcado', unchecked: 'Está desmarcado', url: 'La dirección contiene…',
};
const expectsValue = new Set(['text', 'contains', 'value', 'url']);
const clip = (text, size = 70) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);

// `guide` es la ficha del caso a automatizar (shared/caseBrief.js): se muestra como lista de pasos a seguir y, al terminar,
// cada acción grabada se vincula con el paso del caso que cumple para que el feature use las palabras del caso.
export default function AutomationRecorder({ token, projectId, projectName, disabled, onReviewed, guide = null, initialUrl = '' }) {
  const confirm = useConfirm();
  const [url, setUrl] = useState(initialUrl);
  const [recording, setRecording] = useState(null);
  const [steps, setSteps] = useState([]);
  const [working, setWorking] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(null);
  const checklist = useMemo(() => checklistOf(guide), [guide]);

  useEffect(() => {
    if (initialUrl) setUrl((value) => value || initialUrl);
  }, [initialUrl]);

  useEffect(() => {
    current.current = recording;
  }, [recording]);

  useEffect(() => {
    if (!projectId || !token) return undefined;
    let active = true;
    setRecovering(true);
    request(`/api/automation/recordings/current?projectId=${encodeURIComponent(projectId)}`, token)
      .then((response) => response.json())
      .then((value) => {
        if (active && value) {
          current.current = value;
          setRecording(value);
          setSteps(value.steps);
          setReviewed(false);
          onReviewed(null);
        }
      })
      .catch((failure) => {
        if (active) setError(`No se pudo recuperar el estado de grabación: ${failure.message}`);
      })
      .finally(() => { if (active) setRecovering(false); });
    return () => { active = false; };
  }, [projectId, token, onReviewed]);

  useEffect(() => () => {
    const active = current.current;
    if (active?.status === 'recording') {
      request(`/api/automation/recordings/${active.id}?projectId=${encodeURIComponent(projectId)}`, token, {
        method: 'DELETE',
      }).catch((failure) => console.error('No se pudo cerrar la grabación:', failure.message));
    }
  }, [projectId, token]);

  useEffect(() => {
    if (!recording || recording.status !== 'recording') return undefined;
    let active = true;
    const poll = async () => {
      try {
        const response = await request(`/api/automation/recordings/${recording.id}?projectId=${encodeURIComponent(projectId)}`, token);
        const value = await response.json();
        if (active && current.current?.status === 'recording') {
          setRecording(value);
          setSteps(value.steps);
          setError('');
        }
      } catch (failure) {
        if (active) setError(`No se pudo consultar la grabación: ${failure.message}`);
      }
    };
    const timer = setInterval(poll, 1200);
    return () => { active = false; clearInterval(timer); };
  }, [recording?.id, recording?.status, projectId, token]);

  async function start() {
    if (!projectId || !url.trim()) return;
    if (!await confirm({ title: 'Iniciar la grabación', tone: 'warning', confirmLabel: 'Iniciar grabación',
      message: 'Se abrirá un navegador independiente en la URL indicada.',
      details: ['Las acciones pueden modificar datos reales: usa un ambiente autorizado y datos ficticios.', 'No ingreses contraseñas, tokens ni otros datos sensibles durante la grabación.'] })) return;
    setWorking(true);
    setError('');
    setReviewed(false);
    onReviewed(null);
    try {
      const response = await request('/api/automation/recordings/start', token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, url: url.trim(), confirm: true }),
      });
      const value = await response.json();
      current.current = value;
      setRecording(value);
      setSteps(value.steps);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setWorking(false);
    }
  }

  async function stop() {
    if (!recording) return;
    setWorking(true);
    setError('');
    try {
      const response = await request(`/api/automation/recordings/${recording.id}/stop`, token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId }),
      });
      const value = await response.json();
      current.current = value;
      setRecording(value);
      setSteps(guide ? withSuggestedLinks(value.steps) : value.steps);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setWorking(false);
    }
  }

  // Sugiere a qué paso del caso pertenece cada acción (solo las que aún no tienen vínculo); la persona lo corrige.
  function withSuggestedLinks(items, force = false) {
    const links = suggestLinks(guide, items);
    return items.map((item, index) => {
      if (!force && item.casoPaso) return item;
      const { casoPaso, ...rest } = item;
      return links[index] ? { ...rest, casoPaso: links[index] } : rest;
    });
  }

  function relink() {
    setSteps((items) => withSuggestedLinks(items, true));
    setReviewed(false);
    onReviewed(null);
  }

  async function discard() {
    if (!recording || !await confirm({ title: 'Descartar la grabación', tone: 'danger', confirmLabel: 'Descartar', message: 'Se descartarán los pasos grabados de esta sesión.' })) return;
    setWorking(true);
    setError('');
    try {
      await request(`/api/automation/recordings/${recording.id}?projectId=${encodeURIComponent(projectId)}`, token, { method: 'DELETE' });
      current.current = null;
      setRecording(null);
      setSteps([]);
      setReviewed(false);
      onReviewed(null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setWorking(false);
    }
  }

  function updateStep(index, field, value) {
    setSteps((items) => items.map((item, position) => position === index ? { ...item, [field]: value } : item));
    setReviewed(false);
    onReviewed(null);
  }

  function removeStep(index) {
    setSteps((items) => items.filter((_, position) => position !== index));
    setReviewed(false);
    onReviewed(null);
  }

  function updateAssertion(index, assertion) {
    updateStep(index, 'assertion', assertion);
  }

  // Una validación nueva parte del mismo elemento del paso elegido; el tipo y el valor se ajustan en la propia fila.
  function addAssertion(index) {
    setSteps((items) => {
      const source = items[index];
      const added = { action: 'assert', page: source.page, frame: source.frame || '', tab: source.tab || 1, selector: source.selector, value: '',
        ...(source.label && { label: source.label }), ...(source.locators && { locators: source.locators }), assertion: { type: 'visible', expected: '' } };
      return [...items.slice(0, index + 1), added, ...items.slice(index + 1)];
    });
    setReviewed(false);
    onReviewed(null);
  }

  function addUrlAssertion() {
    setSteps((items) => {
      const last = [...items].reverse().find((item) => item.page) ?? items.at(-1);
      let expected = '/';
      try { expected = new URL(last.page).pathname || '/'; } catch { /* se conserva la raíz */ }
      return [...items, { action: 'assert', page: last.page, frame: '', tab: last.tab || 1, selector: '', value: '', assertion: { type: 'url', expected } }];
    });
    setReviewed(false);
    onReviewed(null);
  }

  const isRecording = recording?.status === 'recording';
  const coverage = guide && recording && !isRecording && steps.length ? linkCoverage(guide, steps) : null;
  const stateOf = (entry) => coverage?.items.find((item) => item.n === entry.n)?.estado;
  return <section className="automation-change automation-recorder" aria-label="Grabación de navegación">
    <strong>2 · Grabación WEB</strong>
    {guide && <div className="case-guide" aria-label="Guía del caso a grabar">
      <strong>Sigue el caso {guide.id}{guide.titulo ? `: ${guide.titulo}` : ''}</strong>
      <ol>{checklist.map((entry) => <li key={entry.n} className={`case-guide__item${stateOf(entry) ? ` case-guide__item--${stateOf(entry)}` : ''}`}>
        {entry.tipo === 'resultado' ? <><b>Resultado esperado: </b>{entry.texto}</> : entry.texto}
        {stateOf(entry) && <span className="case-guide__state">{stateOf(entry) === 'cubierto' ? 'con acción grabada' : 'sin acción grabada'}</span>}
      </li>)}</ol>
      <small>Haz el recorrido en este orden, con datos ficticios. Para el resultado esperado usa «Validar» sobre el elemento que lo muestra. Al detener la grabación, cada acción se vincula con su paso del caso (puedes corregirlo).</small>
    </div>}
    <p>Usa datos ficticios; no ingreses contraseñas, tokens ni información sensible.</p>
    <details>
      <summary>Precauciones y alcance de la grabación</summary>
      <p>Se abre una ventana independiente; las acciones pueden modificar el ambiente. La detección de datos sensibles no es infalible. Las URL se guardan sin parámetros ni fragmentos. No se graban imágenes ni archivos subidos, y los resultados esperados solo se registran cuando agregas validaciones (botón «Validar» de la barra que aparece en la página grabada). En campos sensibles solo se valida que existen.</p>
    </details>
    <label htmlFor="recording-url">URL de la aplicación</label>
    <input id="recording-url" type="url" value={url} onChange={(event) => setUrl(event.target.value)}
      placeholder="https://ejemplo.test" disabled={disabled || working || isRecording} />
    <button className="analyst-button analyst-button--secondary" type="button" onClick={start}
      disabled={!projectId || !url.trim() || disabled || working || recovering || isRecording}>Iniciar grabación</button>
    {isRecording && <button className="analyst-button" type="button" onClick={stop} disabled={working}>Detener y revisar</button>}
    {recording && <button className="analyst-link" type="button" onClick={discard} disabled={working}>Descartar grabación</button>}
    {recording && <p role="status">{isRecording ? 'Grabando en la ventana independiente…' : 'Grabación detenida. Revisa cada paso antes de usarlo.'}</p>}
    {recording?.truncated && <p className="analyst-error">Se alcanzó el límite de 200 pasos; el flujo puede estar incompleto.</p>}
    {recording?.fieldTruncated && <p className="analyst-error">Se acortó al menos un selector o dato por superar el límite; corrígelo o elimina el paso antes de continuar.</p>}
    {recording && !isRecording && <>
      {steps.length > 0 && <p>Revisa los {steps.length} pasos, incluidos sus selectores, ventanas, marcos y datos.</p>}
      <div className="automation-recorder__steps">
      {steps.map((step, index) => <details className="automation-recorder__step" key={index}>
        <summary>{index + 1}. {actionLabels[step.action] || step.action} · ventana {step.tab || 1}{step.label ? ` · ${step.label}` : step.selector && ` · ${step.selector}`}{step.casoPaso ? ` · paso ${step.casoPaso} del caso` : ''}{step.skip ? ' · omitido' : ''}</summary>
        <div className="automation-recorder__step-content">
        {guide && step.action !== 'navigate' && <>
          <label htmlFor={`record-case-step-${index}`}>Paso del caso que cumple esta acción</label>
          <select id={`record-case-step-${index}`} value={step.casoPaso ?? ''} disabled={disabled}
            onChange={(event) => updateStep(index, 'casoPaso', event.target.value ? Number(event.target.value) : undefined)}>
            <option value="">Ninguno (acción sin paso del caso)</option>
            {checklist.map((entry) => <option key={entry.n} value={entry.n}>{entry.tipo === 'resultado' ? 'Resultado esperado' : `Paso ${entry.n}`} · {clip(entry.texto)}</option>)}
          </select>
        </>}
        <label htmlFor={`record-page-${index}`}>Página, sin parámetros</label>
        <input id={`record-page-${index}`} value={step.page} onChange={(event) => updateStep(index, 'page', event.target.value)} disabled={disabled} />
        {step.frame && <>
          <label htmlFor={`record-frame-${index}`}>Marco de la página</label>
          <input id={`record-frame-${index}`} value={step.frame} onChange={(event) => updateStep(index, 'frame', event.target.value)} disabled={disabled} />
        </>}
        {step.action === 'assert' && step.assertion?.type === 'url' && <>
          <label htmlFor={`record-expected-${index}`}>La dirección debe contener (se guarda en el Excel)</label>
          <input id={`record-expected-${index}`} value={step.assertion.expected} disabled={disabled}
            onChange={(event) => updateAssertion(index, { type: 'url', expected: event.target.value })} />
        </>}
        {step.action !== 'navigate' && !(step.action === 'assert' && step.assertion?.type === 'url') && <>
          <label htmlFor={`record-selector-${index}`}>Selector observado</label>
          <input id={`record-selector-${index}`} value={step.selector} onChange={(event) => updateStep(index, 'selector', event.target.value)} disabled={disabled} />
          {step.locators?.length > 1 && <>
            <label htmlFor={`record-locator-${index}`}>Localizadores propuestos</label>
            <select id={`record-locator-${index}`} value={step.locators.some((item) => item.selector === step.selector) ? step.selector : ''}
              onChange={(event) => event.target.value && updateStep(index, 'selector', event.target.value)} disabled={disabled}>
              {!step.locators.some((item) => item.selector === step.selector) && <option value="">Editado a mano</option>}
              {step.locators.map((item) => <option key={`${item.kind}-${item.selector}`} value={item.selector}>
                {locatorKinds[item.kind] ?? item.kind} · {item.unique ? 'un solo elemento' : `${item.count} elementos`} · {item.selector}
              </option>)}
            </select>
          </>}
          {step.action === 'assert' && <>
            <label htmlFor={`record-assert-${index}`}>Qué se valida</label>
            <select id={`record-assert-${index}`} value={step.assertion?.type ?? 'visible'} disabled={disabled}
              onChange={(event) => updateAssertion(index, { type: event.target.value, expected: expectsValue.has(event.target.value) ? (step.assertion?.expected ?? '') : '' })}>
              {Object.entries(assertionLabels).filter(([type]) => type !== 'url').map(([type, text]) => <option key={type} value={type}>{text}</option>)}
            </select>
            {expectsValue.has(step.assertion?.type) && <>
              <label htmlFor={`record-expected-${index}`}>Valor esperado (se guarda en el Excel)</label>
              <input id={`record-expected-${index}`} value={step.assertion.expected} disabled={disabled}
                onChange={(event) => updateAssertion(index, { type: step.assertion.type, expected: event.target.value })} />
            </>}
          </>}
          {['fill', 'select', 'check', 'press'].includes(step.action) && <>
            <label htmlFor={`record-value-${index}`}>Dato observado</label>
            <input id={`record-value-${index}`} value={step.value} onChange={(event) => updateStep(index, 'value', event.target.value)}
              disabled={disabled || step.value === '[PROTEGIDO]'} />
          </>}
        </>}
        {step.action !== 'navigate' && <>
          <label className="analyst-consent">
            <input type="checkbox" checked={Boolean(step.skip)} disabled={disabled} onChange={(event) => updateStep(index, 'skip', event.target.checked)} />
            <span>Omitir este paso (no se reproduce ni se usa en la propuesta)</span>
          </label>
          <label htmlFor={`record-timeout-${index}`}>Espera máxima del paso (segundos)</label>
          <input id={`record-timeout-${index}`} type="number" min="1" max="120" value={step.timeout ?? 10} disabled={disabled}
            onChange={(event) => updateStep(index, 'timeout', Math.min(120, Math.max(1, Number(event.target.value) || 10)))} />
        </>}
        {step.action !== 'navigate' && step.action !== 'assert' && <button className="analyst-link" type="button" disabled={disabled} onClick={() => addAssertion(index)}>Agregar una validación sobre este elemento</button>}
        <button className="analyst-link" type="button" disabled={disabled} onClick={() => removeStep(index)}>Eliminar este paso</button>
        </div>
      </details>)}
      </div>
      {steps.length === 0 && <p>No hay pasos para revisar.</p>}
      {coverage && <div className="case-guide case-guide--coverage" role="status">
        <strong>Cobertura del caso: {coverage.cubiertos} de {coverage.total}</strong>
        {coverage.items.filter((item) => item.estado === 'sin_accion').map((item) => <p key={item.n} className="analyst-error">
          Sin acción grabada: {item.tipo === 'resultado' ? 'resultado esperado' : `paso ${item.n}`} · {clip(item.texto, 90)}
        </p>)}
        {coverage.sinPaso.length > 0 && <p>Acciones sin paso del caso: {coverage.sinPaso.join(', ')}. Vincúlalas o elimínalas.</p>}
        <button className="analyst-link" type="button" disabled={disabled} onClick={relink}>Volver a sugerir los vínculos</button>
      </div>}
      {steps.length > 0 && <button className="analyst-link" type="button" disabled={disabled} onClick={addUrlAssertion}>Agregar una validación de la dirección de la página final</button>}
      {steps.length > 0 && <ReplayPanel token={token} projectId={projectId} projectName={projectName} steps={steps} disabled={disabled || working} />}
      <label className="analyst-consent">
        <input type="checkbox" checked={reviewed} disabled={disabled || !steps.some((step) => step.action !== 'navigate')}
          onChange={(event) => {
            const checked = event.target.checked;
            setReviewed(checked);
            onReviewed(checked ? steps : null);
          }} />
        <span>Revisé los pasos, selectores y datos; eliminé información sensible y autorizo usar esta grabación en la propuesta.</span>
      </label>
    </>}
    {error && <p className="analyst-error" role="alert">{error}</p>}
  </section>;
}
