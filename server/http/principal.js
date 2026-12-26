import { AsyncLocalStorage } from 'node:async_hooks';
import { localActor } from '../auditLog.js';
import { seesAllProjects } from '../permissions.js';

// La persona que hace cada solicitud viaja con ella (AsyncLocalStorage) para que la auditoría registre quién actuó
// sin pasar el usuario por cada función.
const storage = new AsyncLocalStorage();

export const runAs = (auth, next) => storage.run(auth, next);
export const currentAuth = () => storage.getStore() ?? null;

export function principalActor() {
  const base = localActor();
  const auth = storage.getStore();
  if (!auth) return base;
  return {
    user: auth.real.login, host: base.host, role: auth.real.role,
    ...(auth.acting && { actingAs: { user: auth.effective.login, role: auth.effective.role } }),
  };
}

export const ownerPrincipal = () => ({ id: 'owner', login: localActor().user, name: 'Propietario de este equipo', role: 'admin', source: 'local' });

// Los proyectos anteriores a los perfiles no tienen miembros: siguen abiertos hasta que alguien los asigne.
export const canAccessProject = (principal, project) => seesAllProjects(principal)
  || !Array.isArray(project?.members) || project.members.includes(principal.id);

export function filterActivity(principal, data) {
  if (seesAllProjects(principal)) return data;
  const projects = data.projects.filter((project) => canAccessProject(principal, project));
  const visible = new Set(projects.map((project) => project.id));
  const runs = data.runs.filter((run) => (run.projectId ? visible.has(run.projectId) : !run.createdBy || run.createdBy.id === principal.id));
  return { ...data, projects, runs };
}
