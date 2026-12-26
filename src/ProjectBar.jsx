import React, { useState } from 'react';
import { useCan } from './auth/session.js';

export default function ProjectBar({ projects, projectId, onChange, onCreate, disabled, token }) {
  const can = useCan();
  const canCreate = can('project:create');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);

  async function create(event) {
    event.preventDefault();
    setCreating(true);
    try {
      if (await onCreate(name.trim())) setName('');
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="project-bar" aria-label="Proyecto activo">
      <label>
        <strong>Proyecto activo</strong>
        <select value={projectId || ''} disabled={!token || disabled} onChange={(event) => onChange(event.target.value || null)}>
          <option value="">Sin proyecto</option>
          {projectId && !projects.some((project) => project.id === projectId) && <option value={projectId}>Proyecto no encontrado</option>}
          {projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
        </select>
      </label>
      {canCreate && <form onSubmit={create}>
        <input aria-label="Nuevo proyecto" id="project-name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} disabled={!token || disabled || creating} placeholder="Nuevo proyecto" />
        <button type="submit" disabled={!token || disabled || creating || !name.trim()}>{creating ? 'Creando…' : 'Crear'}</button>
      </form>}
      {token && !canCreate && <small>Tu rol no crea proyectos: pide al Quality Manager que te agregue a uno.</small>}
      {!token && <small>Conecta un agente para gestionar proyectos.</small>}
    </section>
  );
}
