import React, { useCallback, useEffect, useState } from 'react';
import { request } from '../api.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { useCan } from './session.js';

const json = { 'Content-Type': 'application/json' };

function Members({ token, projects, onChanged }) {
  const [people, setPeople] = useState([]);
  const [draft, setDraft] = useState({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    request('/api/auth/directory', token).then((response) => response.json()).then((value) => setPeople(value.people ?? [])).catch((failure) => setError(failure.message));
  }, [token]);

  const current = (project) => draft[project.id] ?? project.members ?? [];
  const toggle = (project, id) => setDraft((value) => {
    const members = current(project);
    return { ...value, [project.id]: members.includes(id) ? members.filter((item) => item !== id) : [...members, id] };
  });

  async function save(project) {
    setError('');
    setSaved('');
    try {
      await request(`/api/projects/${project.id}/members`, token, { method: 'PUT', headers: json, body: JSON.stringify({ members: current(project) }) });
      setDraft((value) => { const { [project.id]: _, ...rest } = value; return rest; });
      setSaved(project.id);
      onChanged();
    } catch (failure) {
      setError(failure.message);
    }
  }

  return (
    <section className="team-section" aria-label="Miembros por proyecto">
      <h3>Miembros por proyecto</h3>
      <p>Quien no es miembro no ve el proyecto ni su historial. El administrador y el Quality Manager ven todos. Un proyecto sin lista de miembros sigue abierto para todos hasta que lo asignes.</p>
      {error && <p className="analyst-error" role="alert">{error}</p>}
      {projects.length === 0 && <p>Aún no hay proyectos.</p>}
      {projects.map((project) => (
        <div className="team-card" key={project.id}>
          <strong>{project.name}</strong>
          <small>{Array.isArray(project.members) ? `${project.members.length} miembro(s)` : 'Abierto: lo ve cualquier usuario'}</small>
          <div className="team-card__people">
            {people.map((person) => (
              <label key={person.id}>
                <input type="checkbox" checked={current(project).includes(person.id)} onChange={() => toggle(project, person.id)} />
                {person.login}<em> · {person.role}{person.simulated ? ' · simulado' : ''}</em>
              </label>
            ))}
          </div>
          <button className="analyst-button analyst-button--secondary" type="button" disabled={!draft[project.id]} onClick={() => save(project)}>
            {saved === project.id ? 'Guardado' : 'Guardar miembros'}
          </button>
        </div>
      ))}
    </section>
  );
}

function Administration({ token, actingAs, onActAs, onChanged }) {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ login: '', name: '', role: 'qa', simulated: false });
  const [clientId, setClientId] = useState('');

  const load = useCallback(async () => {
    try {
      const value = await (await request('/api/admin/users', token)).json();
      setData(value);
      setClientId(value.policy.githubClientId ?? '');
      setError('');
    } catch (failure) {
      setError(failure.message);
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  async function act(promise) {
    setError('');
    try {
      await promise();
      await load();
      onChanged();
    } catch (failure) {
      setError(failure.message);
    }
  }

  const send = (route, method, body) => request(route, token, { method, headers: json, ...(body && { body: JSON.stringify(body) }) });
  const savePolicy = (patch) => act(() => send('/api/admin/policy', 'PUT', patch));

  async function remove(user) {
    if (!await confirm({ title: 'Eliminar usuario', tone: 'danger', confirmLabel: 'Eliminar',
      message: `Se eliminará a ${user.login} y se cerrarán sus sesiones.`, details: ['Sus entregas y la auditoría se conservan.'] })) return;
    await act(() => send(`/api/admin/users/${user.id}`, 'DELETE'));
  }

  async function changeApproval(checked) {
    if (!checked && !await confirm({ title: 'Desactivar la aprobación separada', tone: 'warning', confirmLabel: 'Desactivar',
      message: 'Quien genere una entrega podrá aprobarla él mismo.', details: ['Úsalo solo si trabajas solo; la auditoría seguirá registrando quién aprobó.'] })) return;
    await savePolicy({ separateApproval: checked });
  }

  async function changeAccessCode(checked) {
    if (!checked && !await confirm({ title: 'Desactivar el código de acceso', tone: 'warning', confirmLabel: 'Desactivar',
      message: 'Solo se podrá entrar con una cuenta de GitHub registrada.', details: ['El servidor exige que quede al menos un administrador con GitHub.'] })) return;
    await savePolicy({ accessCodeEnabled: checked });
  }

  if (!data) return error ? <p className="analyst-error" role="alert">{error}</p> : <p>Cargando…</p>;
  const { users, policy, roles } = data;

  return (
    <>
      {error && <p className="analyst-error" role="alert">{error}</p>}
      <section className="team-section" aria-label="Políticas de seguridad">
        <h3>Políticas</h3>
        <label className="analyst-consent">
          <input type="checkbox" checked={policy.separateApproval} onChange={(event) => changeApproval(event.target.checked)} />
          <span>Aprobación separada: quien genera una entrega no puede aprobarla.</span>
        </label>
        <label className="analyst-consent">
          <input type="checkbox" checked={policy.accessCodeEnabled} onChange={(event) => changeAccessCode(event.target.checked)} />
          <span>Permitir el código de acceso de este equipo (entra como administrador).</span>
        </label>
        <label htmlFor="github-client-id">Client ID de la OAuth App de GitHub {data.githubConfigured ? '· configurado' : '· sin configurar'}</label>
        <div className="team-inline">
          <input id="github-client-id" value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="Ov23li…" autoComplete="off" />
          <button className="analyst-button analyst-button--secondary" type="button" onClick={() => savePolicy({ githubClientId: clientId })}>Guardar</button>
        </div>
        <details>
          <summary>¿Cómo obtengo el Client ID?</summary>
          <ol>
            <li>En GitHub: Settings → Developer settings → OAuth Apps → New OAuth App.</li>
            <li>Nombre libre y «Homepage/Callback» <code>http://127.0.0.1:4310</code>.</li>
            <li>Marca <strong>Enable Device Flow</strong> y crea la app.</li>
            <li>Copia el Client ID aquí. No hace falta el Client Secret.</li>
          </ol>
        </details>
      </section>

      <section className="team-section" aria-label="Usuarios">
        <h3>Usuarios</h3>
        <p>Solo entran con GitHub quienes están en esta lista. Un usuario simulado no inicia sesión: sirve para probar el flujo con «Actuar como».</p>
        <ul className="team-users">
          <li className="team-user">
            <strong>{data.owner.login}</strong><span className="audit-chip">Propietario · administrador</span><small>Entra con el código de acceso</small>
          </li>
          {users.map((user) => (
            <li className={`team-user${user.active ? '' : ' is-off'}`} key={user.id}>
              <strong>{user.login}</strong>
              {user.name && <small>{user.name}</small>}
              <span className="audit-chip">{user.simulated ? 'simulado' : user.linked ? 'GitHub vinculado' : 'sin primer ingreso'}</span>
              <select aria-label={`Rol de ${user.login}`} value={user.role} onChange={(event) => act(() => send(`/api/admin/users/${user.id}`, 'PATCH', { role: event.target.value }))}>
                {Object.entries(roles).filter(([id]) => !(user.simulated && id === 'admin')).map(([id, role]) => <option key={id} value={id}>{role.label}</option>)}
              </select>
              <button className="analyst-link" type="button" disabled={!user.active} onClick={() => onActAs(actingAs === user.id ? '' : user.id)}>
                {actingAs === user.id ? 'Dejar de actuar' : 'Actuar como'}
              </button>
              <button className="analyst-link" type="button" onClick={() => act(() => send(`/api/admin/users/${user.id}`, 'PATCH', { active: !user.active }))}>{user.active ? 'Desactivar' : 'Activar'}</button>
              <button className="analyst-link analyst-link--danger" type="button" onClick={() => remove(user)}>Eliminar</button>
            </li>
          ))}
        </ul>
        <form className="team-add" onSubmit={(event) => {
          event.preventDefault();
          act(async () => { await send('/api/admin/users', 'POST', form); setForm({ login: '', name: '', role: form.role, simulated: false }); });
        }}>
          <label htmlFor="team-login">Usuario de GitHub</label>
          <input id="team-login" value={form.login} onChange={(event) => setForm({ ...form, login: event.target.value })} maxLength={39} required autoComplete="off" />
          <label htmlFor="team-name">Nombre (opcional)</label>
          <input id="team-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={80} autoComplete="off" />
          <label htmlFor="team-role">Rol</label>
          <select id="team-role" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value, simulated: event.target.value === 'admin' ? false : form.simulated })}>
            {Object.entries(roles).map(([id, role]) => <option key={id} value={id}>{role.label}</option>)}
          </select>
          <label className="analyst-consent">
            <input type="checkbox" checked={form.simulated} disabled={form.role === 'admin'} onChange={(event) => setForm({ ...form, simulated: event.target.checked })} />
            <span>Usuario simulado (para probar el flujo; no inicia sesión)</span>
          </label>
          <button className="analyst-button" type="submit" disabled={!form.login.trim()}>Agregar usuario</button>
        </form>
      </section>

      <section className="team-section" aria-label="Roles">
        <h3>Roles</h3>
        <dl className="team-roles">
          {Object.entries(roles).map(([id, role]) => <React.Fragment key={id}><dt>{role.label}</dt><dd>{role.description}</dd></React.Fragment>)}
        </dl>
      </section>
    </>
  );
}

// Equipo: miembros por proyecto (administrador y Quality Manager) y administración de usuarios, roles y políticas (administrador).
export default function TeamPanel({ token, projects, onChanged, actingAs, onActAs }) {
  const can = useCan();
  return (
    <section className="team-panel" aria-label="Equipo">
      <div>
        <span className="audit-eyebrow">GOBIERNO</span>
        <h2>Equipo y permisos</h2>
      </div>
      {!token ? <p className="audit-note">Conecta un agente para administrar el equipo.</p> : <>
        {can('project:members') && <Members token={token} projects={projects} onChanged={onChanged} />}
        {can('users:manage') && <Administration token={token} actingAs={actingAs} onActAs={onActAs} onChanged={onChanged} />}
      </>}
    </section>
  );
}
