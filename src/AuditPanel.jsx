import React, { useCallback, useEffect, useState } from 'react';
import { agents } from './agents.js';
import { request } from './api.js';
import { useConfirm } from './ConfirmDialog.jsx';
import { useCan } from './auth/session.js';

const eventLabels = {
  'task.started': 'Tarea iniciada', 'task.finished': 'Tarea finalizada', 'task.pause': 'Tarea pausada', 'task.resume': 'Tarea reanudada',
  'task.cancel': 'Cancelación pedida', 'review.decided': 'Revisión humana', 'file.changed': 'Archivo modificado', 'draft.saved': 'Borrador guardado',
  'execution.run': 'Ejecución de pruebas', 'document.uploaded': 'Documento cargado', 'document.deleted': 'Documento eliminado',
  'project.created': 'Proyecto creado', 'project.deleted': 'Proyectos eliminados', 'handoff.deleted': 'Entrega eliminada',
  'notes.deleted': 'Observaciones eliminadas', 'recording.started': 'Grabación iniciada',
  'critic.finished': 'Revisión independiente', 'critic.failed': 'Revisión independiente fallida', 'repair.attempt': 'Intento de autocorrección',
  'auth.login': 'Inicio de sesión', 'replay.started': 'Reproducción iniciada', 'replay.finished': 'Reproducción terminada', 'audit.archived': 'Auditoría archivada y reiniciada', 'project.cleared': 'Proyecto vaciado', 'auth.logout': 'Cierre de sesión', 'auth.denied': 'Acceso denegado', 'user.created': 'Usuario creado',
  'user.updated': 'Usuario modificado', 'user.deleted': 'Usuario eliminado', 'policy.updated': 'Política modificada', 'project.members': 'Miembros del proyecto',
};
const eventGroups = [['', 'Todos los eventos'], ['task', 'Tareas'], ['review', 'Revisiones'], ['critic', 'Revisor independiente'], ['repair', 'Autocorrección'], ['replay', 'Reproducciones'], ['file', 'Archivos modificados'], ['execution', 'Ejecuciones'], ['document', 'Documentos'], ['project', 'Proyectos'], ['auth', 'Accesos'], ['user', 'Usuarios']];
const statusNames = { completed: 'completada', failed: 'fallida', cancelled: 'cancelada', approved: 'aprobada', rejected: 'rechazada', aprobable: 'aprobable', con_objeciones: 'con objeciones', rechazar: 'rechazar' };
const agentName = (id) => agents.find((agent) => agent.id === id)?.name ?? id;
const time = (value) => new Date(value).toLocaleString('es', { dateStyle: 'short', timeStyle: 'medium' });

function Entry({ entry, projectName }) {
  const files = entry.files ?? [];
  const sources = entry.sources ?? [];
  const hasDetail = files.length || sources.length || entry.skills?.length || entry.modelsUsed?.length || entry.error || entry.detail || entry.findings?.length || entry.archiveFile;
  return (
    <li className={`audit-entry${entry.status === 'failed' ? ' audit-entry--failed' : ''}`}>
      <div className="audit-entry__head">
        <time dateTime={entry.at}>{time(entry.at)}</time>
        <strong>{eventLabels[entry.event] ?? entry.event}</strong>
        {entry.agent && <span className="audit-chip">{agentName(entry.agent)}</span>}
        {entry.status && <span className={`audit-chip audit-chip--${entry.status}`}>{statusNames[entry.status] ?? entry.status}</span>}
        {entry.model && <span className="audit-chip">Modelo {entry.modelsUsed?.[0] ?? entry.model}</span>}
        {sources.length > 0 && <span className="audit-chip">{sources.length} fuente(s)</span>}
        {entry.skills?.length > 0 && <span className="audit-chip" title={entry.skills.map((skill) => `${skill.name}@${skill.version}`).join(', ')}>{entry.skills.length} skill(s)</span>}
        {files.length > 0 && <span className="audit-chip">{files.length} archivo(s)</span>}
        {entry.tools?.total > 0 && <span className="audit-chip" title={Object.entries(entry.tools.calls).map(([name, count]) => `${name} ×${count}`).join(', ')}>{entry.tools.total} lectura(s) con herramientas</span>}
        {entry.objections && <span className="audit-chip">{entry.objections.total} objeción(es)</span>}
        {entry.independent === false && <span className="audit-chip audit-chip--failed">sin modelo distinto</span>}
      </div>
      <small>
        {entry.actor.user}@{entry.actor.host}{entry.actor.role ? ` · ${entry.actor.role}` : ''}{entry.actor.actingAs ? ` · actuando como ${entry.actor.actingAs.user} (${entry.actor.actingAs.role})` : ''}{entry.projectId ? ` · ${projectName(entry.projectId)}` : ''}
        {entry.durationMs != null ? ` · ${Math.round(entry.durationMs / 1000)} s` : ''}
        {entry.calls ? ` · ${entry.calls} llamada(s) a Copilot` : ''}{entry.retries ? ` · ${entry.retries} reintento(s)` : ''}
      </small>
      {hasDetail && (
        <details>
          <summary>Ver detalle</summary>
          <dl>
            {entry.detail && <><dt>Detalle</dt><dd>{entry.detail}</dd></>}
            {entry.error && <><dt>Error</dt><dd>{entry.error}</dd></>}
            {entry.modelsUsed?.length > 0 && <><dt>Modelo usado</dt><dd>{entry.modelsUsed.join(', ')} (solicitado: {entry.model})</dd></>}
            {entry.skills?.length > 0 && <><dt>Skills cargadas</dt>
              <dd>{entry.skills.map((skill) => `${skill.name}@${skill.version} (${skill.source}, ${skill.sha256.slice(0, 8)})`).join('; ')}
                {entry.skillsInvoked?.length ? ` · usadas por el agente: ${entry.skillsInvoked.join(', ')}` : ' · el agente no reportó cuáles usó'}</dd></>}
            {entry.generatorModels?.length > 0 && <><dt>Modelo del autor</dt><dd>{entry.generatorModels.join(', ')}</dd></>}
            {entry.archiveFile && <><dt>Archivo archivado</dt><dd>{entry.archiveFile} · {entry.archivedEntries} registros · SHA-256 {entry.archiveSha256?.slice(0, 12)} · hash final anterior {entry.previousHead?.slice(0, 12)}</dd></>}
            {entry.findings?.length > 0 && <><dt>Objeciones</dt><dd>{entry.findings.map((item) => `${item.severidad} · ${item.referencia} (${item.tipo})`).join('; ')}</dd></>}
            {sources.length > 0 && <><dt>Fuentes</dt><dd>{[...new Set(sources.map((source) => `${source.name} · ${source.location}`))].join('; ')}</dd></>}
            {files.map((file) => (
              <React.Fragment key={`${file.ruta}-${file.after}`}>
                <dt>{file.operacion || file.tipo || 'Archivo'}</dt>
                <dd><code>{file.ruta}</code>{file.after || file.before ? <small> antes {file.before?.slice(0, 10) ?? '—'} → después {file.after?.slice(0, 10) ?? '—'} (SHA-256)</small> : null}</dd>
              </React.Fragment>
            ))}
            {entry.runId && <><dt>Ejecución</dt><dd><code>{entry.runId}</code></dd></>}
          </dl>
        </details>
      )}
    </li>
  );
}

// Registro de auditoría: quién, cuándo, qué agente, qué modelo, qué fuentes y qué archivos tocó cada tarea.
export default function AuditPanel({ token, projects }) {
  const [filters, setFilters] = useState({ agent: '', projectId: '', event: '' });
  const [data, setData] = useState(null);
  const [integrity, setIntegrity] = useState(null);
  const [error, setError] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const confirm = useConfirm();
  const can = useCan();
  const projectName = (id) => projects.find((project) => project.id === id)?.name ?? 'Proyecto eliminado';

  const load = useCallback(async () => {
    if (!token) return;
    const query = new URLSearchParams({ limit: '300', ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) });
    try {
      const response = await request(`/api/audit?${query}`, token);
      setData(await response.json());
      setError('');
    } catch (failure) {
      setError(failure.message);
    }
  }, [token, filters]);

  useEffect(() => { load(); }, [load]);

  async function verify() {
    try {
      setIntegrity(await (await request('/api/audit/verify', token)).json());
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function resetAudit() {
    setResetMessage('');
    if (!await confirm({
      title: 'Archivar y reiniciar la auditoría', tone: 'danger', confirmLabel: 'Continuar',
      message: 'Se limpiará el registro de auditoría de todo el hub: el registro actual se guarda aparte y empieza una cadena nueva.',
      details: ['La copia archivada se conserva en el equipo con su huella SHA-256.', 'La primera entrada nueva deja constancia de quién lo hizo, cuántas entradas se archivaron y el hash final de la cadena anterior.', 'Esta acción no se puede deshacer desde la aplicación.'],
    })) return;
    if (!await confirm({ title: 'Última confirmación', tone: 'danger', confirmLabel: 'Sí, archivar y reiniciar',
      message: '¿Seguro que quieres archivar el registro de auditoría actual y empezar uno nuevo?' })) return;
    try {
      const result = await (await request('/api/audit/reset', token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true, reconfirm: true }),
      })).json();
      setIntegrity(null);
      setResetMessage(`Se archivaron ${result.archivedEntries} registros en ${result.archiveFile}. La auditoría nueva empieza con la constancia de esta limpieza.`);
      await load();
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function exportCsv() {
    try {
      const query = new URLSearchParams({ format: 'csv', limit: '1000', ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) });
      const blob = await (await request(`/api/audit?${query}`, token)).blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'auditoria-qa-hub.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure.message);
    }
  }

  const select = (name, label, options) => (
    <label className="audit-filter">{label}
      <select value={filters[name]} onChange={(event) => setFilters((current) => ({ ...current, [name]: event.target.value }))}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );

  return (
    <section className="audit-panel" aria-label="Auditoría de agentes">
      <div className="audit-panel__heading">
        <div>
          <span className="eyebrow">TRAZABILIDAD</span>
          <h2>Auditoría de agentes</h2>
          <p>Quién, cuándo, qué agente, qué modelo, qué fuentes y qué archivos. No se guardan consultas, respuestas ni contenido de archivos: solo huellas y conteos.</p>
        </div>
        <div className="audit-panel__actions">
          <button className="analyst-button analyst-button--secondary" type="button" onClick={verify} disabled={!token}>Verificar integridad</button>
          <button className="analyst-button analyst-button--secondary" type="button" onClick={exportCsv} disabled={!token || !data?.total}>Exportar CSV</button>
          {can('audit:reset') && <button className="analyst-button analyst-button--danger" type="button" onClick={resetAudit} disabled={!token || !data?.total}>Eliminar todo (archivar)</button>}
        </div>
      </div>
      {resetMessage && <p role="status" className="audit-integrity audit-integrity--ok">{resetMessage}</p>}
      {integrity && (
        <p role="status" className={`audit-integrity audit-integrity--${integrity.ok ? 'ok' : 'broken'}`}>
          {integrity.ok ? `Cadena de ${integrity.entries} registros íntegra: ninguno fue editado ni eliminado.` : `Se detectó una alteración en el registro ${integrity.brokenAt}.`}
        </p>
      )}
      <div className="audit-filters">
        {select('agent', 'Agente', [['', 'Todos'], ...agents.filter((agent) => agent.id !== 'manager').map((agent) => [agent.id, agent.name])])}
        {select('projectId', 'Proyecto', [['', 'Todos'], ...projects.map((project) => [project.id, project.name])])}
        {select('event', 'Tipo', eventGroups)}
        <button type="button" className="audit-refresh" onClick={load}>Actualizar</button>
      </div>
      {!token ? <p className="audit-note">Conecta un agente para consultar la auditoría.</p>
        : error ? <p role="alert" className="audit-note">{error}</p>
          : !data ? <p className="audit-note">Cargando…</p>
            : !data.entries.length ? <p className="audit-note">Todavía no hay registros con este filtro.</p> : (
              <>
                <p className="audit-note">{data.total} registro(s){data.total > data.entries.length ? ` · se muestran los ${data.entries.length} más recientes` : ''}</p>
                <ol className="audit-list">{data.entries.map((entry) => <Entry key={entry.id} entry={entry} projectName={projectName} />)}</ol>
              </>
            )}
    </section>
  );
}
