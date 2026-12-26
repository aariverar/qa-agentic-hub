import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from './app.js';
import { ActivityStore } from './activityStore.js';
import { AuditLog } from './auditLog.js';
import { AuthStore } from './authStore.js';
import { DocumentStore } from './documents.js';
import { principalActor } from './http/principal.js';

const ownerToken = 'this-is-a-test-only-token-123456';
const origin = 'http://127.0.0.1:5173';
const answer = {
  respuesta: 'Análisis de ejemplo.',
  requerimientos: [{ id: 'RF-1', descripcion: 'Permitir ingreso', tipo: 'Funcional', fuente: 'doc.txt', estado: 'Confirmado' }],
  riesgos: [], vacios_contradicciones: [],
  criterios_propuestos: [{ id: 'CP-1', requerimiento_relacionado: 'RF-1', criterio_verificable: 'Ingreso válido', origen: 'Propuesta', fuente: 'doc.txt', estado_aprobacion: 'Pendiente' }],
};

let directory;
let server;
let base;
let authStore;
let audit;
let documentId;
let account = { id: 101, login: 'ana-qa', name: 'Ana' };
let pollResult = { status: 'ok', accessToken: 'gh-token' };

const github = {
  enabled: () => true,
  startDevice: async () => ({ deviceCode: 'device-code', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 0 }),
  pollDevice: async () => pollResult,
  fetchUser: async () => account,
};

const call = (route, { token = ownerToken, method = 'GET', body, act } = {}) => fetch(`${base}${route}`, {
  method,
  headers: { ...(token && { Authorization: `Bearer ${token}` }), Origin: origin, 'Content-Type': 'application/json', ...(act && { 'X-Act-As': act }) },
  ...(body !== undefined && { body: JSON.stringify(body) }),
});
const json = async (response) => response.json();

async function loginWith(githubAccount) {
  account = githubAccount;
  const started = await json(await call('/api/auth/github/start', { token: null, method: 'POST', body: {} }));
  return call('/api/auth/github/poll', { token: null, method: 'POST', body: { loginId: started.loginId } });
}

before(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'office-auth-test-'));
  const store = new DocumentStore(path.join(directory, 'documents'));
  await store.initialize();
  documentId = (await store.add(Buffer.from('El sistema permite el ingreso del usuario.'), 'doc.txt')).id;
  const activityStore = new ActivityStore(directory);
  await activityStore.initialize();
  audit = new AuditLog(directory, { actor: principalActor });
  await audit.initialize();
  authStore = new AuthStore(directory);
  await authStore.initialize();
  const app = createApp({
    store, activityStore, audit, authStore, github, reportDirectory: path.join(directory, 'reports'), accessToken: ownerToken,
    askAgent: async () => answer,
    askIntelligence: async () => 'Respuesta de ejemplo.',
  });
  server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
});

test('sin credenciales solo se ve la configuración pública', async () => {
  assert.deepEqual(await json(await call('/api/auth/config', { token: null })), { github: true, accessCode: true, multiUser: true });
  assert.equal((await call('/api/activity', { token: null })).status, 401);
  assert.equal((await call('/api/activity', { token: 'x'.repeat(40) })).status, 401);
  const me = await json(await call('/api/auth/me'));
  assert.equal(me.user.role, 'admin');
  assert.equal(me.user.source, 'local');
  assert.equal(me.policy.separateApproval, false, 'sin otras personas registradas no se bloquea a quien trabaja solo');
});

test('GitHub solo deja entrar a las cuentas registradas y liga la cuenta a su identificador', async () => {
  const denied = await loginWith({ id: 101, login: 'ana-qa', name: 'Ana' });
  assert.equal(denied.status, 403);
  assert.match((await json(denied)).error, /no está autorizada/);

  const created = await call('/api/admin/users', { method: 'POST', body: { login: 'ana-qa', name: 'Ana', role: 'qa' } });
  assert.equal(created.status, 201);
  const ok = await json(await loginWith({ id: 101, login: 'ana-qa', name: 'Ana' }));
  assert.equal(ok.status, 'ok');
  assert.equal(ok.user.role, 'qa');
  const me = await json(await call('/api/auth/me', { token: ok.token }));
  assert.equal(me.user.login, 'ana-qa');
  assert.ok(me.user.capabilities.includes('analyst:run') && !me.user.capabilities.includes('users:manage'));

  const impostor = await loginWith({ id: 999, login: 'ana-qa', name: 'Otra persona' });
  assert.equal(impostor.status, 403, 'otra cuenta con el mismo nombre no hereda el acceso');
  const renamed = await json(await loginWith({ id: 101, login: 'ana-renombrada', name: 'Ana' }));
  assert.equal(renamed.status, 'ok', 'la misma cuenta sigue entrando si cambia de nombre de usuario');

  pollResult = { status: 'pending' };
  assert.equal((await json(await loginWith({ id: 101, login: 'ana-qa' }))).status, 'pending');
  pollResult = { status: 'denied' };
  assert.equal((await loginWith({ id: 101, login: 'ana-qa' })).status, 403);
  pollResult = { status: 'ok', accessToken: 'gh-token' };
  assert.equal((await call('/api/auth/github/poll', { token: null, method: 'POST', body: { loginId: 'no-valido' } })).status, 410);
});

test('cada rol solo puede lo que le corresponde y el administrador puede actuar como otro rol', async () => {
  const ana = (await json(await loginWith({ id: 101, login: 'ana-renombrada' }))).token;
  assert.equal((await call('/api/projects', { token: ana, method: 'POST', body: { name: 'No' } })).status, 403);
  assert.equal((await call('/api/admin/users', { token: ana })).status, 403);
  assert.equal((await call('/api/audit', { token: ana })).status, 403);
  assert.equal((await call('/api/automation', { token: ana, method: 'POST', body: {} })).status, 403);
  assert.equal((await call('/api/intelligence', { token: ana, method: 'POST', body: { messages: [{ role: 'user', content: 'Hola' }], consent: true } })).status, 200);
  assert.equal((await call('/api/auth/me', { token: ana, act: 'cualquiera' })).status, 403, 'solo el administrador actúa como otro usuario');

  const reader = await json(await call('/api/admin/users', { method: 'POST', body: { login: 'lector-demo', role: 'reader', simulated: true } }));
  assert.equal((await call('/api/admin/users', { method: 'POST', body: { login: 'admin-demo', role: 'admin', simulated: true } })).status, 400);
  const asReader = await call('/api/analyst', { method: 'POST', act: reader.id, body: { question: 'x', documentIds: [documentId], consent: true } });
  assert.equal(asReader.status, 403);
  assert.match((await json(asReader)).error, /Lector/);
  assert.equal((await loginWith({ id: 7, login: 'lector-demo' })).status, 403, 'un usuario simulado no inicia sesión');
  assert.equal((await call('/api/auth/me', { act: randomId() })).status, 403);

  const entries = (await audit.list({ event: 'user', limit: 50 })).entries;
  assert.ok(entries.some((entry) => entry.event === 'user.created' && entry.actor.user && entry.actor.role === 'admin'));
  const acting = await call('/api/auth/me', { act: reader.id });
  assert.equal((await json(acting)).acting, true);
});

const randomId = () => '00000000-0000-4000-8000-000000000000';

test('los proyectos solo los ven sus miembros, el administrador y el Quality Manager', async () => {
  const ana = (await json(await loginWith({ id: 101, login: 'ana-renombrada' }))).token;
  const users = (await json(await call('/api/admin/users'))).users;
  const anaId = users.find((user) => user.login === 'ana-renombrada').id;
  const manager = await json(await call('/api/admin/users', { method: 'POST', body: { login: 'gerente-demo', role: 'manager', simulated: true } }));
  const project = await json(await call('/api/projects', { method: 'POST', body: { name: 'Proyecto privado' } }));

  assert.deepEqual((await json(await call('/api/activity', { token: ana }))).projects, []);
  assert.equal((await call(`/api/trace?projectId=${project.id}`, { token: ana })).status, 403);
  assert.equal((await call('/api/intelligence', { token: ana, method: 'POST', body: { messages: [{ role: 'user', content: 'Hola' }], consent: true, projectId: project.id } })).status, 403);
  assert.equal((await json(await call('/api/activity', { act: manager.id }))).projects.length, 1, 'el Quality Manager ve todos');
  assert.equal((await call(`/api/projects/${project.id}/members`, { token: ana, method: 'PUT', body: { members: [anaId] } })).status, 403);
  assert.equal((await call(`/api/projects/${project.id}/members`, { method: 'PUT', body: { members: ['no-existe'] } })).status, 400);

  const updated = await call(`/api/projects/${project.id}/members`, { method: 'PUT', body: { members: [anaId] } });
  assert.equal(updated.status, 200);
  assert.deepEqual((await json(await call('/api/activity', { token: ana }))).projects.map((item) => item.id), [project.id]);
  assert.equal((await call(`/api/trace?projectId=${project.id}`, { token: ana })).status, 200, 'ya no se le niega el acceso');
});

test('el autor no aprueba su propio trabajo: por rol y, para quien tiene ambos permisos, por la política', async () => {
  const ana = (await json(await loginWith({ id: 101, login: 'ana-renombrada' }))).token;
  const users = (await json(await call('/api/admin/users'))).users;
  const manager = users.find((user) => user.login === 'gerente-demo');
  const project = (await json(await call('/api/activity'))).projects.find((item) => item.name === 'Proyecto privado');
  const generate = async (token = ownerToken) => json(await call('/api/analyst', { token, method: 'POST', body: { question: 'Analiza', documentIds: [documentId], consent: true, projectId: project.id } }));

  const byAna = await generate(ana);
  const roleDenied = await call(`/api/executions/${byAna.executionId}/review`, { token: ana, method: 'PATCH', body: { decision: 'approved' } });
  assert.equal(roleDenied.status, 403, 'QA no aprueba: ese permiso es del Quality Manager');
  assert.match((await json(roleDenied)).error, /no tiene permiso/);

  const first = await generate();
  assert.ok(first.executionId);
  const own = await call(`/api/executions/${first.executionId}/review`, { method: 'PATCH', body: { decision: 'approved' } });
  assert.equal(own.status, 403);
  assert.match((await json(own)).error, /no puede aprobarla/);
  const rejected = await call(`/api/executions/${first.executionId}/review`, { method: 'PATCH', body: { decision: 'rejected', notes: 'La retiro.' } });
  assert.equal(rejected.status, 200, 'retirar el propio trabajo sí se permite');

  const second = await generate(ana);
  const approved = await call(`/api/executions/${second.executionId}/review`, { method: 'PATCH', act: manager.id, body: { decision: 'approved' } });
  assert.equal(approved.status, 200);
  const run = (await json(approved));
  assert.equal(run.reviewedBy.login, 'gerente-demo');
  assert.equal(run.createdBy.login, 'ana-renombrada');
  const { entries } = await audit.list({ event: 'review', limit: 5 });
  assert.equal(entries[0].actor.actingAs.user, 'gerente-demo', 'la auditoría registra quién actuó y como quién');

  const policy = await json(await call('/api/admin/policy', { method: 'PUT', body: { separateApproval: false } }));
  assert.equal(policy.separateApproval, false);
  const third = await generate();
  assert.equal((await call(`/api/executions/${third.executionId}/review`, { method: 'PATCH', body: { decision: 'approved' } })).status, 200);
  await call('/api/admin/policy', { method: 'PUT', body: { separateApproval: true } });
});


test('vaciar un proyecto borra su historial y archivos del hub sin tocar el proyecto; la auditoría se archiva sin perder la cadena', async () => {
  const ana = (await json(await loginWith({ id: 101, login: 'ana-renombrada' }))).token;
  const project = (await json(await call('/api/activity'))).projects.find((item) => item.name === 'Proyecto privado');
  const before = (await json(await call('/api/activity'))).runs.filter((run) => run.projectId === project.id);
  assert.ok(before.length >= 3 && before.some((run) => run.reportId));
  const reportFile = path.join(directory, 'reports', `${before.find((run) => run.reportId).reportId}.xlsx`);
  await access(reportFile);

  assert.equal((await call(`/api/projects/${project.id}/clear`, { token: ana, method: 'POST', body: { confirm: true, reconfirm: true } })).status, 403, 'QA no vacía proyectos');
  assert.equal((await call(`/api/projects/${project.id}/clear`, { method: 'POST', body: { confirm: true } })).status, 400, 'exige reconfirmación');
  const cleared = await json(await call(`/api/projects/${project.id}/clear`, { method: 'POST', body: { confirm: true, reconfirm: true } }));
  assert.equal(cleared.runs, before.length);
  assert.ok(cleared.reports >= 1);
  await assert.rejects(access(reportFile), 'el Excel de la entrega se elimina');
  const after = await json(await call('/api/activity'));
  assert.equal(after.runs.filter((run) => run.projectId === project.id).length, 0);
  assert.ok(after.projects.some((item) => item.id === project.id), 'el proyecto sigue existiendo');
  assert.ok(Array.isArray(after.projects.find((item) => item.id === project.id).members), 'conserva sus miembros');
  assert.equal((await call(`/api/projects/${randomId()}/clear`, { method: 'POST', body: { confirm: true, reconfirm: true } })).status, 404);
  assert.ok((await audit.list({ event: 'project', limit: 5 })).entries.some((entry) => entry.event === 'project.cleared' && entry.projectId === project.id));

  const total = (await audit.list({ limit: 1000 })).total;
  assert.equal((await call('/api/audit/reset', { token: ana, method: 'POST', body: { confirm: true, reconfirm: true } })).status, 403);
  assert.equal((await call('/api/audit/reset', { method: 'POST', body: { confirm: true } })).status, 400);
  const reset = await json(await call('/api/audit/reset', { method: 'POST', body: { confirm: true, reconfirm: true } }));
  assert.ok(reset.archivedEntries >= total);
  const archived = (await readFile(reset.archiveFile, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(archived.length, reset.archivedEntries, 'el registro anterior se conserva completo');
  const verification = await json(await call('/api/audit/verify'));
  assert.deepEqual([verification.ok, verification.entries], [true, 1], 'la cadena nueva es íntegra');
  const [first] = (await audit.list({ limit: 5 })).entries;
  assert.equal(first.event, 'audit.archived');
  assert.equal(first.previousHead, archived.at(-1).hash, 'enlaza con el final de la cadena anterior');
  assert.equal(first.archivedEntries, archived.length);
  assert.equal(first.actor.role, 'admin');
});

test('las ejecuciones hechas sin proyecto se pueden limpiar aparte, con reconfirmación', async () => {
  const ana = (await json(await loginWith({ id: 101, login: 'ana-renombrada' }))).token;
  await call('/api/intelligence', { method: 'POST', body: { messages: [{ role: 'user', content: 'Sin proyecto' }], consent: true } });
  const orphans = (await json(await call('/api/activity'))).runs.filter((run) => !run.projectId);
  assert.ok(orphans.length > 0);
  assert.equal((await call('/api/activity/unassigned/clear', { token: ana, method: 'POST', body: { confirm: true, reconfirm: true } })).status, 403);
  assert.equal((await call('/api/activity/unassigned/clear', { method: 'POST', body: { confirm: true } })).status, 400);
  const result = await json(await call('/api/activity/unassigned/clear', { method: 'POST', body: { confirm: true, reconfirm: true } }));
  assert.equal(result.runs, orphans.length);
  const { runs, projects } = await json(await call('/api/activity'));
  assert.equal(runs.filter((run) => !run.projectId).length, 0);
  assert.ok(projects.length > 0, 'los proyectos siguen existiendo');
});

test('nunca se queda el hub sin un administrador y las sesiones se cierran o caducan', async () => {
  const off = await call('/api/admin/policy', { method: 'PUT', body: { accessCodeEnabled: false } });
  assert.equal(off.status, 409, 'sin administradores de GitHub no se puede desactivar el código de acceso');
  assert.equal((await call('/api/admin/policy', { method: 'PUT', body: { githubClientId: 'no válido' } })).status, 400);

  await call('/api/admin/users', { method: 'POST', body: { login: 'root-gh', role: 'admin' } });
  const root = (await json(await loginWith({ id: 1, login: 'root-gh' }))).token;
  assert.equal((await call('/api/admin/policy', { token: root, method: 'PUT', body: { accessCodeEnabled: false } })).status, 200);
  assert.equal((await call('/api/activity')).status, 401, 'el código de acceso queda desactivado');
  const users = (await json(await call('/api/admin/users', { token: root }))).users;
  const rootId = users.find((user) => user.login === 'root-gh').id;
  assert.equal((await call(`/api/admin/users/${rootId}`, { token: root, method: 'PATCH', body: { role: 'qa' } })).status, 409);
  assert.equal((await call(`/api/admin/users/${rootId}`, { token: root, method: 'DELETE' })).status, 409);
  assert.equal((await call('/api/admin/policy', { token: root, method: 'PUT', body: { accessCodeEnabled: true } })).status, 200);

  const ana = (await json(await loginWith({ id: 101, login: 'ana-renombrada' }))).token;
  const anaId = users.find((user) => user.login === 'ana-renombrada').id;
  assert.equal((await call('/api/auth/logout', { token: ana, method: 'POST' })).status, 204);
  assert.equal((await call('/api/activity', { token: ana })).status, 401, 'cerrar sesión invalida el token');
  const again = (await json(await loginWith({ id: 101, login: 'ana-renombrada' }))).token;
  assert.equal((await call(`/api/admin/users/${anaId}`, { method: 'PATCH', body: { active: false } })).status, 200);
  assert.equal((await call('/api/activity', { token: again })).status, 401, 'desactivar a alguien corta su acceso');
  assert.equal((await loginWith({ id: 101, login: 'ana-renombrada' })).status, 403);
  const serialized = JSON.stringify((await audit.list({ limit: 1000 })).entries);
  assert.ok(!serialized.includes('gh-token') && !/"token"/.test(serialized), 'la auditoría no guarda tokens');
});
