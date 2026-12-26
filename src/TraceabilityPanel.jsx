import React, { useCallback, useEffect, useState } from 'react';
import { request } from './api.js';
import { useConfirm } from './ConfirmDialog.jsx';

const stages = {
  sin_casos: ['Sin casos', 'trace-stage--none'], con_casos: ['Con casos', 'trace-stage--cases'], automatizado: ['Automatizado', 'trace-stage--auto'],
  verificado: ['Verificado', 'trace-stage--ok'], fallando: ['Fallando', 'trace-stage--fail'],
};
const verdictNames = { aprobado: 'aprobado', fallido: 'fallido', incompleto: 'incompleto', sin_resumen: 'sin resumen', sin_veredicto_exit0: 'código 0 (sin veredicto)' };
const percent = (value, total) => (total ? Math.round((value / total) * 100) : 0);

function Bar({ label, value, total }) {
  return (
    <div className="trace-bar">
      <span>{label}</span><strong>{value} de {total} · {percent(value, total)} %</strong>
      <i aria-hidden="true"><b style={{ width: `${percent(value, total)}%` }} /></i>
    </div>
  );
}

function DefectForm({ row, onSave }) {
  const [key, setKey] = useState('');
  const [title, setTitle] = useState('');
  const [executionId, setExecutionId] = useState(row.executions.at(-1)?.id ?? '');
  return (
    <form className="trace-defect-form" onSubmit={(event) => { event.preventDefault(); onSave({ executionId, key, title }).then((ok) => { if (ok) { setKey(''); setTitle(''); } }); }}>
      <strong>Registrar defecto de esta ejecución</strong>
      <select aria-label="Ejecución" value={executionId} onChange={(event) => setExecutionId(event.target.value)}>
        {row.executions.map((execution) => <option key={execution.id} value={execution.id}>{new Date(execution.startedAt).toLocaleString('es')} · {verdictNames[execution.verdict] ?? execution.verdict}</option>)}
      </select>
      <input aria-label="Identificador del defecto" placeholder="Ej. PRO-123" value={key} maxLength={60} onChange={(event) => setKey(event.target.value)} />
      <input aria-label="Título del defecto" placeholder="Título breve" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
      <button className="analyst-button analyst-button--secondary" type="submit" disabled={!executionId || !key.trim() || !title.trim()}>Registrar</button>
    </form>
  );
}

// Cobertura real de un proyecto: requerimiento → caso → feature → ejecución → defecto, derivada de lo registrado.
export default function TraceabilityPanel({ token, projectId, projectName }) {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!token || !projectId) { setData(null); return; }
    try {
      setData(await (await request(`/api/trace?projectId=${encodeURIComponent(projectId)}`, token)).json());
      setError('');
    } catch (failure) {
      setError(failure.message);
    }
  }, [token, projectId]);
  useEffect(() => { load(); }, [load]);

  async function addDefect(body) {
    try {
      await request('/api/trace/defects', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, ...body }) });
      await load();
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    }
  }

  async function removeDefect(defect) {
    if (!await confirm({ title: 'Quitar el vínculo del defecto', tone: 'danger', confirmLabel: 'Quitar', message: `Se quitará ${defect.key} de la trazabilidad. El defecto en tu gestor no se modifica.` })) return;
    try {
      await request(`/api/trace/defects/${defect.id}`, token, { method: 'DELETE' });
      await load();
    } catch (failure) {
      setError(failure.message);
    }
  }

  const summary = data?.summary;
  return (
    <section className="trace-panel" aria-label="Trazabilidad">
      <div className="trace-panel__heading">
        <div>
          <span className="eyebrow">COBERTURA REAL</span>
          <h2>Trazabilidad · {projectName}</h2>
          <p>Requerimiento → caso → feature → ejecución → defecto. Se calcula solo con entregas aprobadas, features aplicados con tu aprobación y ejecuciones registradas.</p>
        </div>
        <button className="audit-refresh" type="button" onClick={load}>Actualizar</button>
      </div>
      {!token ? <p className="audit-note">Conecta un agente para ver la trazabilidad.</p>
        : !projectId ? <p className="audit-note">Selecciona un proyecto.</p>
          : error ? <p role="alert" className="audit-note">{error}</p>
            : !data ? <p className="audit-note">Cargando…</p> : (
              <>
                {data.note && <p className="audit-note" role="status">{data.note}</p>}
                {summary?.requirements > 0 && (
                  <div className="trace-summary">
                    <Bar label="Con casos de prueba" value={summary.withCases} total={summary.requirements} />
                    <Bar label="Automatizados (feature aplicado)" value={summary.withFeature} total={summary.requirements} />
                    <Bar label="Ejecutados" value={summary.executed} total={summary.requirements} />
                    <Bar label="Verificados (última ejecución aprobada)" value={summary.verified} total={summary.requirements} />
                    <p className="audit-note">{summary.failing} fallando · {summary.withDefects} con defectos registrados · entrega de análisis v{data.analystRun?.version ?? '?'}{data.designRun ? ` · diseño v${data.designRun.version ?? '?'}` : ''}</p>
                  </div>
                )}
                <ol className="trace-list">
                  {data.requirements.map((row) => (
                    <li key={row.id} className="trace-row">
                      <div className="trace-row__head">
                        <strong>{row.id}</strong>
                        <span className={`trace-stage ${stages[row.stage][1]}`}>{stages[row.stage][0]}</span>
                        <span className="audit-chip">{row.cases.length} caso(s)</span>
                        {row.features.length > 0 && <span className="audit-chip">{row.features.join(', ')}</span>}
                        {row.defects.map((defect) => <span key={defect.id} className="audit-chip audit-chip--failed">{defect.key}</span>)}
                      </div>
                      <small>{row.descripcion}</small>
                      <details>
                        <summary>Ver cadena</summary>
                        <dl>
                          <dt>Casos</dt><dd>{row.cases.length ? row.cases.map((item) => `${item.id}${item.titulo ? ` · ${item.titulo}` : ''}`).join('; ') : 'ninguno'}</dd>
                          <dt>Features</dt><dd>{row.features.length ? row.features.join(', ') : 'aún sin automatizar'}</dd>
                          <dt>Ejecuciones</dt><dd>{row.executions.length ? row.executions.map((item) => `${new Date(item.startedAt).toLocaleDateString('es')}: ${verdictNames[item.verdict] ?? item.verdict}`).join('; ') : 'ninguna'}</dd>
                          <dt>Defectos</dt><dd>{row.defects.length ? row.defects.map((defect) => (
                            <span key={defect.id}>{defect.key} · {defect.title} <button className="analyst-link" type="button" onClick={() => removeDefect(defect)}>Quitar</button> </span>
                          )) : 'ninguno'}</dd>
                        </dl>
                        {row.executions.length > 0 && <DefectForm row={row} onSave={addDefect} />}
                      </details>
                    </li>
                  ))}
                </ol>
                {data.orphans.features.length > 0 && <p className="audit-note">Features sin diseño asociado: {data.orphans.features.map((item) => item.file).join(', ')}.</p>}
              </>
            )}
    </section>
  );
}
