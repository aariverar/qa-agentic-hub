import React, { useEffect, useState } from 'react';
import { request } from './api.js';

const approvalNames = { human: 'Aprobación humana', 'per-change': 'Aprobación por cambio' };
const kindNames = { llm: 'Copilot', tool: 'Herramienta', planned: 'Planificado' };

// Catálogo del motor de agentes: lo que define cada agente (modelo, herramientas, límites y controles).
export default function AgentCatalog({ token }) {
  const [agents, setAgents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) {
      setAgents(null);
      return undefined;
    }
    let active = true;
    request('/api/agents', token).then((response) => response.json()).then((value) => {
      if (active) { setAgents(value); setError(''); }
    }).catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [token]);

  return (
    <details className="agent-catalog">
      <summary>Motor de agentes · definición de cada agente</summary>
      {!token ? <p>Conecta un agente para consultar el catálogo.</p>
        : error ? <p role="alert">{error}</p>
          : !agents ? <p>Cargando…</p> : (
            <ul>
              {agents.map((agent) => (
                <li key={agent.id} className={`agent-catalog__item${agent.status === 'planificado' ? ' is-planned' : ''}`}>
                  <strong>{agent.label}</strong>
                  <span className="agent-catalog__kind">{kindNames[agent.kind] ?? agent.kind}</span>
                  {agent.status === 'planificado' ? <small>Aún sin motor: está planificado.</small> : (
                    <small>
                      {agent.model ? `Modelo ${agent.model} · ` : ''}
                      Herramientas: {agent.tools.length ? agent.tools.join(', ') : 'ninguna'}
                      {agent.limits?.timeoutMs ? ` · hasta ${Math.round(agent.limits.timeoutMs / 60000)} min por llamada` : ''}
                      {agent.limits?.retries ? ` · ${agent.limits.retries} reintento(s)` : ''}
                      {` · ${[agent.controls.pause && 'pausar', agent.controls.cancel && 'cancelar'].filter(Boolean).join(' y ') || 'sin controles'}`}
                      {agent.approval ? ` · ${approvalNames[agent.approval]}` : ''}
                    </small>
                  )}
                  {agent.permissions?.length > 0 && (
                    <small title={agent.permissions.map((item) => `${item.id}: ${item.description}`).join('\n')}>
                      Permisos de lectura: {agent.permissions.map((item) => item.id).join(', ')} · solo lectura y acotados a la tarea
                    </small>
                  )}
                  {agent.skills?.length > 0 && (
                    <small>
                      Skills ({agent.skills.length}): {agent.skills.join(', ')}
                      {agent.kind === 'tool' ? ' · publicadas para Defect Analyst y QA Intelligence' : agent.kind === 'planned' ? ' · listas para cuando el agente se active' : ''}
                      {' · '}{agent.skillRepositories.join(', ')}
                    </small>
                  )}
                </li>
              ))}
            </ul>
          )}
    </details>
  );
}
