import React, { useState } from 'react';
import { agents } from './agents.js';
import { request } from './api.js';
import { useConfirm } from './ConfirmDialog.jsx';
import { summarizeRuns, taskNames } from './operations.js';
import { useCan } from './auth/session.js';

const names = Object.fromEntries(agents.map((agent) => [agent.id, agent.name]));
const statusNames = { working: 'Trabajando', completed: 'Completada', failed: 'Fallida', interrupted: 'Interrumpida', cancelled: 'Cancelada' };
const reviewNames = { pending: 'Esperando aprobación', approved: 'Aprobada', rejected: 'Rechazada' };

function duration(ms) {
  return ms === null ? '—' : `${(ms / 1000).toFixed(1)} s`;
}

export default function ProductivityDashboard({ data, token, onChanged, unavailable, activeProjectId = null, activeName = '' }) {
  const confirm = useConfirm();
  const can = useCan();
  const [clearMessage, setClearMessage] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [reviewing, setReviewing] = useState(null);
  const [notes, setNotes] = useState('');
  const projects = data?.projects || [];
  const runs = (data?.runs || []).filter((run) => projectFilter === 'all'
    || (projectFilter === 'none' ? run.projectId === null : run.projectId === projectFilter));
  const summary = summarizeRuns(runs);
  const unassignedCount = (data?.runs || []).filter((run) => !run.projectId).length;
  const projectName = (id) => id ? projects.find((project) => project.id === id)?.name || 'Proyecto no encontrado' : 'Sin proyecto';

  async function review(run, decision) {
    setBusy(run.id);
    setError('');
    try {
      await request(`/api/executions/${run.id}/review`, token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, notes }),
      });
      setReviewing(null);
      setNotes('');
      onChanged();
    } catch (reviewError) {
      setError(reviewError.message);
    } finally {
      setBusy('');
    }
  }

  async function clearProject() {
    setClearMessage('');
    if (!await confirm({
      title: 'Eliminar todo del proyecto', tone: 'danger', confirmLabel: 'Continuar',
      message: `Se vaciará el proyecto «${activeName}»: todas sus ejecuciones, entregas y Excel de QA Analyst y Test Designer, resultados de Test Executor, vínculos y defectos de la trazabilidad y el avance guardado.`,
      details: ['El proyecto y sus miembros se conservan, vacíos.', 'No se tocan los features, pages, objects y datos Excel del framework ni la biblioteca de documentos.', 'Esta acción no se puede deshacer.'],
    })) return;
    if (!await confirm({
      title: 'Última confirmación', tone: 'danger', confirmLabel: 'Sí, vaciar el proyecto',
      message: `¿Seguro que quieres borrar definitivamente todo el contenido de «${activeName}»?`,
    })) return;
    setBusy('clear');
    setError('');
    try {
      const response = await request(`/api/projects/${activeProjectId}/clear`, token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true, reconfirm: true }),
      });
      const result = await response.json();
      setClearMessage(`Se eliminaron ${result.runs} ejecuciones, ${result.reports} Excel, ${result.features} vínculos de features, ${result.defects} defectos y ${result.checkpoints} avances guardados. El framework de automatización no se modificó.`);
      onChanged();
    } catch (clearError) {
      setError(clearError.message);
    } finally {
      setBusy('');
    }
  }

  async function clearUnassigned() {
    setClearMessage('');
    if (!await confirm({
      title: 'Eliminar las ejecuciones sin proyecto', tone: 'danger', confirmLabel: 'Continuar',
      message: `Se eliminarán ${unassignedCount} ejecución(es) hechas sin proyecto activo, con sus Excel.`,
      details: ['No se pueden aprobar ni transferir a otros agentes.', 'Los proyectos y el framework de automatización no se tocan.', 'Esta acción no se puede deshacer.'],
    })) return;
    if (!await confirm({ title: 'Última confirmación', tone: 'danger', confirmLabel: 'Sí, eliminar',
      message: '¿Seguro que quieres borrar definitivamente las ejecuciones sin proyecto?' })) return;
    setBusy('clear');
    setError('');
    try {
      const result = await (await request('/api/activity/unassigned/clear', token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true, reconfirm: true }),
      })).json();
      setClearMessage(`Se eliminaron ${result.runs} ejecuciones sin proyecto y ${result.reports} Excel.`);
      onChanged();
    } catch (clearError) {
      setError(clearError.message);
    } finally {
      setBusy('');
    }
  }

  async function removeHandoff(run) {
    if (!await confirm({ title: 'Eliminar la entrega', tone: 'danger', confirmLabel: 'Eliminar',
      message: 'Se eliminarán la entrega estructurada, sus observaciones y su Excel. Esta versión ya no podrá usarse en Test Designer.',
      details: ['Los documentos originales, los diseños y las referencias históricas no se borran.'] })) return;
    setBusy(run.id);
    setError('');
    try {
      await request(`/api/executions/${run.id}/handoff`, token, { method: 'DELETE' });
      onChanged();
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setBusy('');
    }
  }

  async function removeNotes(run) {
    if (!await confirm({ title: 'Eliminar las observaciones', tone: 'danger', confirmLabel: 'Eliminar',
      message: 'Se eliminarán las observaciones guardadas.', details: ['Se conservan la decisión, el Excel y las referencias históricas.'] })) return;
    setBusy(run.id);
    setError('');
    try {
      await request(`/api/executions/${run.id}/notes`, token, { method: 'DELETE' });
      onChanged();
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setBusy('');
    }
  }

  async function download(run) {
    setBusy(run.id);
    setError('');
    try {
      const response = await request(`/api/reports/${run.reportId}`, token);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = run.agent === 'designer' ? 'diseno-pruebas.xlsx' : 'analisis-qa.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(downloadError.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="productivity" aria-label="Indicadores de productividad">
      <div className="productivity__heading">
        <div><span className="eyebrow">MÉTRICAS BASADAS EN EJECUCIONES</span><h1>Indicadores de productividad</h1></div>
        <label>Proyecto
          <select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
            <option value="all">Todos los proyectos</option>
            <option value="none">Sin proyecto</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
      </div>
      {!token ? <p className="productivity__note">Conecta un agente para consultar el historial local.</p>
        : !data || unavailable ? <p className="productivity__note">{unavailable ? 'El historial no está disponible; revisa el aviso superior.' : 'Cargando historial…'}</p> : (
        <>
          <p className="productivity__note">Los indicadores miden actividad, no calidad ni productividad humana. El promedio incluye ejecuciones completadas y fallidas; excluye las interrumpidas, canceladas y en curso.</p>
          <div className="metric-grid">
            {[
              ['Iniciadas', summary.started], ['Completadas', summary.completed], ['Fallidas', summary.failed],
              ['En curso', summary.working], ['Interrumpidas o canceladas', summary.interrupted + summary.cancelled], ['Tiempo promedio', duration(summary.averageMs)],
              ['Aprobadas', summary.approved], ['Rechazadas', summary.rejected], ['Pendientes de aprobación', summary.pending],
            ].map(([label, value]) => <div className="metric-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}
          </div>
          <h2>Por agente</h2>
          <div className="metric-agents">
            {Object.keys(taskNames).map((id) => {
              const agent = summarizeRuns(runs.filter((run) => run.agent === id));
              return <p key={id}><strong>{names[id]}</strong> · {agent.started} iniciadas · {agent.completed} completadas · {agent.failed} fallidas · promedio {duration(agent.averageMs)}</p>;
            })}
          </div>
          <h2>Historial de ejecuciones</h2>
          {can('project:clear') && <section className="danger-zone" aria-label="Limpiar proyecto">
            <div>
              <strong>Limpiar el proyecto activo{activeProjectId ? ` · ${activeName}` : ''}</strong>
              <p>Elimina todas sus ejecuciones, entregas, Excel, trazabilidad y avance guardado. El proyecto queda vacío; el framework de automatización no se toca.</p>
            </div>
            <button className="analyst-button analyst-button--danger" type="button" disabled={!activeProjectId || Boolean(busy)} onClick={clearProject}>
              {busy === 'clear' ? 'Eliminando…' : 'Eliminar todo del proyecto'}
            </button>
            {!activeProjectId && <small>Selecciona un proyecto activo para poder limpiarlo.</small>}
            {unassignedCount > 0 && <button className="analyst-button analyst-button--danger" type="button" disabled={Boolean(busy)} onClick={clearUnassigned}>
              Eliminar ejecuciones sin proyecto ({unassignedCount})
            </button>}
            {clearMessage && <small role="status">{clearMessage}</small>}
          </section>}
          <p className="productivity__note">Las entregas de QA Analyst y las observaciones se guardan localmente sin cifrado por la aplicación y pueden contener información de los documentos. Solo una versión aprobada del proyecto activo puede enviarse a Test Designer. Para corregir un rechazo, copia las observaciones pertinentes en una nueva consulta; no se envían automáticamente.</p>
          {error && <p className="analyst-error" role="alert">{error}</p>}
          {runs.length === 0 ? <p className="productivity__note">Todavía no hay ejecuciones para este filtro.</p> : (
            <div className="history-list">
              {[...runs].reverse().map((run) => (
                <article className="history-item" key={run.id}>
                  <div>
                    <strong>{names[run.agent]} · {taskNames[run.agent]}{run.version ? ` · Versión ${run.version}` : ''}</strong>
                    <span>{projectName(run.projectId)} · {new Date(run.startedAt).toLocaleString('es')} · {duration(run.durationMs)}</span>
                    {run.analystRunId && <span>Usó QA Analyst versión {run.analystVersion} · ID {run.analystRunId}</span>}
                    {run.designerRunId && <span>Usó Test Designer versión {run.designerVersion} · ID {run.designerRunId}</span>}
                    {run.execution && <span>WEB {run.execution.scenarios ? run.execution.scenarios.map((scenario) => scenario.name).join(', ') : run.execution.scenario ? run.execution.scenario.name : `@${run.execution.tag}`} · código de salida {run.execution.exitCode ?? 'sin código'}</span>}
                    {run.reviewNotes && <span>Observaciones: {run.reviewNotes}</span>}
                    {run.notesDeletedAt && <span>Observaciones eliminadas.</span>}
                    {run.handoffDeletedAt && <span>Entrega, observaciones y Excel eliminados.</span>}
                    {run.agent === 'analyst' && run.status === 'completed' && !run.hasHandoff && !run.handoffDeletedAt && <span>Histórico sin entrega guardada; genera una nueva versión para transferir.</span>}
                    {run.agent === 'designer' && run.status === 'completed' && !run.hasHandoff && !run.handoffDeletedAt && <span>Diseño histórico sin entrega estructurada; genera una nueva versión para Automation Engineer.</span>}
                    {run.review === 'pending' && !run.projectId && <span>La revisión requiere un proyecto identificado.</span>}
                    {(run.createdBy || run.reviewedBy) && <span>{run.createdBy ? `Generó: ${run.createdBy.login}` : ''}{run.createdBy && run.reviewedBy ? ' · ' : ''}{run.reviewedBy ? `Revisó: ${run.reviewedBy.login}` : ''}</span>}
                  </div>
                  <div className="history-item__actions">
                    <span>{statusNames[run.status]}{run.review ? ` · ${reviewNames[run.review]}` : ''}</span>
                    {run.reportId && <button type="button" disabled={Boolean(busy)} onClick={() => download(run)}>Descargar Excel</button>}
                    {run.reviewNotes && can('handoff:delete') && <button type="button" disabled={Boolean(busy)} onClick={() => removeNotes(run)}>Eliminar observaciones</button>}
                    {run.hasHandoff && can('handoff:delete') && <button type="button" disabled={Boolean(busy)} onClick={() => removeHandoff(run)}>Eliminar entrega y Excel</button>}
                    {run.review === 'pending' && run.projectId && (run.agent !== 'analyst' || run.hasHandoff) && can('review:decide') && <>
                      <button type="button" disabled={Boolean(busy)} onClick={() => { setReviewing({ id: run.id, decision: 'approved' }); setNotes(''); }}>Aprobar</button>
                      <button type="button" disabled={Boolean(busy)} onClick={() => { setReviewing({ id: run.id, decision: 'rejected' }); setNotes(''); }}>Rechazar</button>
                    </>}
                  </div>
                  {reviewing?.id === run.id && <div className="review-form">
                    <label htmlFor={`review-notes-${run.id}`}>Observaciones <span>{reviewing.decision === 'rejected' ? '(obligatorias)' : '(opcionales)'}</span></label>
                    <textarea
                      id={`review-notes-${run.id}`}
                      rows={3}
                      maxLength={2000}
                      placeholder={reviewing.decision === 'rejected' ? 'Indica qué se debe corregir...' : 'Añade un comentario sobre la revisión...'}
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                    />
                    <div className="review-form__actions">
                      <button className="review-form__confirm" type="button" disabled={Boolean(busy) || (reviewing.decision === 'rejected' && !notes.trim())} onClick={() => review(run, reviewing.decision)}>Confirmar {reviewing.decision === 'approved' ? 'aprobación' : 'rechazo'}</button>
                      <button type="button" disabled={Boolean(busy)} onClick={() => setReviewing(null)}>Cancelar</button>
                    </div>
                  </div>}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
