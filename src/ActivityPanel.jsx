import React, { useState } from 'react';
import { agents } from './agents.js';
import { agentStatus, taskNames } from './operations.js';

const activeAgents = agents.filter((agent) => ['analyst', 'designer', 'automation', 'executor', 'intelligence'].includes(agent.id));

const filters = [
  { id: 'all', label: 'Todos' },
  { id: 'working', label: 'Trabajando' },
  { id: 'delivered', label: 'Con entrega' },
  { id: 'failed', label: 'Con error' },
];

function stateOf(record, status) {
  if (record?.status === 'working' || status === 'Trabajando') return 'working';
  if (record?.status === 'failed' || status === 'Bloqueado') return 'failed';
  if (record?.status === 'cancelled') return 'cancelled';
  if (record?.delivered) return 'delivered';
  return 'idle';
}

function Chip({ children, tone }) {
  return <span className={`activity-chip${tone ? ` activity-chip--${tone}` : ''}`}>{children}</span>;
}

export default function ActivityPanel({ records, meeting, visibleAgents, onSelect, runs, projects, connected, trackingReady, progress = {} }) {
  const [filter, setFilter] = useState('all');
  const participants = meeting?.participants.map((id) => agents.find((agent) => agent.id === id));
  const cards = activeAgents.map((agent) => {
    const record = records[agent.id];
    const agentRuns = runs.filter((run) => run.agent === agent.id);
    const latest = agentRuns[agentRuns.length - 1];
    const status = agentStatus(connected[agent.id], record, agentRuns, trackingReady);
    return { agent, record, latest, status, state: stateOf(record, status) };
  });
  const counts = Object.fromEntries(filters.map(({ id }) => [id, id === 'all' ? cards.length : cards.filter((card) => card.state === id).length]));
  const shown = cards.filter((card) => filter === 'all' || card.state === filter);

  return (
    <section className="activity-panel" aria-label="Actividad de los agentes">
      <div className="activity-panel__heading">
        <div>
          <span className="eyebrow">FLUJO REAL · SESIÓN ACTUAL</span>
          <h2>Actividad de los agentes</h2>
        </div>
        <div className="activity-filters" role="group" aria-label="Filtrar actividad">
          {filters.map(({ id, label }) => (
            <button key={id} type="button" className={filter === id ? 'is-active' : ''} aria-pressed={filter === id}
              onClick={() => setFilter(id)}>{label}<b>{counts[id]}</b></button>
          ))}
        </div>
      </div>
      {meeting && (
        <p className="activity-panel__meeting">
          En conferencias: {participants.map((agent) => agent.name).join(' y ')}.
          {meeting.participants.includes('analyst') && meeting.profile === 'designer'
            && ' Test Designer reutiliza una entrega anterior de QA Analyst.'}
          {meeting.participants.includes('designer') && meeting.profile === 'automation'
            && ' Automation Engineer reutiliza un diseño anterior.'}
          {meeting.participants.some((id) => !visibleAgents[id]) && ' Los agentes ocultos no aparecen en la oficina.'}
        </p>
      )}
      <div className="activity-grid">
        {shown.map(({ agent, record, latest, status, state }) => {
          const project = latest?.projectId ? projects.find((item) => item.id === latest.projectId)?.name : 'Sin proyecto';
          const percent = progress[agent.id]?.percent;
          const documents = record?.received.documents ?? [];
          const sources = record?.delivered?.sources ?? [];
          const summary = state === 'working'
            ? (progress[agent.id]?.label || 'Procesando; aún no hay entrega.')
            : state === 'failed' ? (record?.error || 'No se generó una entrega.')
              : state === 'cancelled' ? 'Tarea cancelada.'
              : record?.delivered ? 'Entrega lista.'
                : latest ? `Última tarea: ${taskNames[agent.id]}` : 'Sin consultas en esta sesión.';
          return (
            <article className={`activity-card activity-card--${state}`} key={agent.id} style={{ '--agent-color': agent.color }}>
              <div className="activity-card__heading">
                <button disabled={!visibleAgents[agent.id]} onClick={() => onSelect(agent.id)} type="button" title="Abrir el perfil del agente">{agent.name}</button>
                <span aria-live="polite" className={`activity-card__status activity-card__status--${record?.status || 'idle'}`}>
                  <i aria-hidden="true" />{status}
                </span>
              </div>
              <p className="activity-card__summary" title={summary}>{summary}</p>
              {state === 'working' && (
                <span className={`activity-card__bar${Number.isFinite(percent) ? '' : ' activity-card__bar--indeterminate'}`} aria-hidden="true">
                  <i style={Number.isFinite(percent) ? { width: `${percent}%` } : undefined} />
                </span>
              )}
              <div className="activity-chips">
                {latest && <Chip>{project || 'Proyecto no encontrado'}</Chip>}
                {documents.length > 0 && <Chip>{documents.length} {documents.length === 1 ? 'documento' : 'documentos'}</Chip>}
                {sources.length > 0 && <Chip>{sources.length} {sources.length === 1 ? 'fuente' : 'fuentes'}</Chip>}
                {record?.received.analystInput && <Chip tone="info">Entrega de QA Analyst</Chip>}
                {record?.delivered?.report && <Chip tone="ok">Excel listo</Chip>}
                {record?.delivered?.handoff && <Chip tone="ok">Revisión en Indicadores</Chip>}
                {record?.received.historyCount > 0 && <Chip>{record.received.historyCount} mensajes previos</Chip>}
              </div>
              {record ? (
                <details className="activity-card__details">
                  <summary>Ver detalle</summary>
                  <dl>
                    <dt>Solicitud</dt>
                    <dd className="activity-card__text">{record.received.question}</dd>
                    {record.received.project && <><dt>Proyecto de la consulta</dt><dd>{record.received.project}</dd></>}
                    {documents.length > 0 && <><dt>Documentos</dt><dd>{documents.join(', ')}</dd></>}
                    {sources.length > 0 && (
                      <><dt>Fuentes consultadas</dt>
                        <dd>{[...new Set(sources.map((source) => `${source.name} · ${source.location}`))].join('; ')}</dd></>
                    )}
                    {record.delivered && <><dt>Entregó</dt><dd className="activity-card__text">{record.delivered.answer}</dd></>}
                    {record.status === 'failed' && <><dt>Error</dt><dd>{record.error}</dd></>}
                  </dl>
                </details>
              ) : latest && <p className="activity-card__hint">El detalle no se conserva al recargar.</p>}
            </article>
          );
        })}
        {!shown.length && <p className="activity-empty">Ningún agente coincide con este filtro.</p>}
      </div>
    </section>
  );
}
