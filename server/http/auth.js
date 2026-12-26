import { timingSafeEqual } from 'node:crypto';
import { can, capabilitiesOf, roles, routeRule, seesAllProjects } from '../permissions.js';
import { canAccessProject, ownerPrincipal, runAs } from './principal.js';

const deny = (res, status, error) => res.status(status).json({ error });
const safeEqual = (provided, expected) => provided.length === expected.length && timingSafeEqual(provided, expected);

export const describePrincipal = (principal) => ({
  id: principal.id, login: principal.login, name: principal.name, role: principal.role, source: principal.source,
  roleLabel: roles[principal.role]?.label ?? principal.role, capabilities: capabilitiesOf(principal.role),
});

// Autenticación y autorización por solicitud:
//  1. identifica a la persona (código de acceso del equipo o sesión de GitHub) y, para el administrador, a quién representa;
//  2. exige el permiso de la ruta (server/permissions.js) y el acceso al proyecto. Una ruta sin regla se deniega.
export function createAuth({ accessToken, authStore = null, activityStore, traceStore = null }) {
  const expected = Buffer.from(accessToken);
  const owner = ownerPrincipal();

  async function authenticate(req, res, next) {
    const rule = routeRule(req.method, req.path);
    if (rule?.public) return next();
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const policy = authStore ? await authStore.policy() : { accessCodeEnabled: true, separateApproval: false };
    // La aprobación separada solo tiene sentido si hay alguien más a quien pedírsela: sola, una persona no queda bloqueada.
    if (authStore && policy.separateApproval && !(await authStore.users()).some((user) => user.active)) policy.separateApproval = false;
    let real = null;
    if (policy.accessCodeEnabled && safeEqual(Buffer.from(token), expected)) real = owner;
    else if (authStore) {
      const user = await authStore.resolveSession(token);
      if (user) real = { id: user.id, login: user.login, name: user.name, role: user.role, source: 'github' };
    }
    if (!real) return deny(res, 401, 'Código de acceso incorrecto o ausente.');
    let effective = real;
    const actAs = req.headers['x-act-as'];
    if (actAs) {
      if (!can(real, 'users:manage') || !authStore) return deny(res, 403, 'Solo un administrador puede actuar como otro usuario.');
      const target = await authStore.get(String(actAs));
      if (!target?.active) return deny(res, 403, 'No se puede actuar como ese usuario.');
      effective = { id: target.id, login: target.login, name: target.name, role: target.role, source: target.simulated ? 'simulado' : 'github' };
    }
    req.auth = { real, effective, acting: effective !== real, policy };
    req.principal = effective;
    return runAs(req.auth, next);
  }

  async function projectIdOf(req, rule) {
    const { params } = rule;
    if (rule.by === 'project') return params.id;
    if (rule.by === 'run' || rule.by === 'report') {
      const { runs } = await activityStore.list();
      const run = rule.by === 'run' ? runs.find((item) => item.id === (params.runId ?? params.id)) : runs.find((item) => item.reportId === params.id);
      return run?.projectId ?? null;
    }
    if (rule.by === 'defect') return (await traceStore?.read())?.defects?.find((item) => item.id === params.id)?.projectId ?? null;
    const projectId = req.body?.projectId ?? req.query?.projectId;
    return typeof projectId === 'string' ? projectId : null;
  }

  async function authorize(req, res, next) {
    const rule = routeRule(req.method, req.path);
    if (rule?.public || !req.path.startsWith('/api/')) return next();
    if (!rule) return deny(res, 403, 'Esta ruta no tiene un permiso definido.');
    const { effective } = req.auth;
    if (rule.cap && !can(effective, rule.cap)) {
      return deny(res, 403, `Tu rol (${roles[effective.role]?.label ?? effective.role}) no tiene permiso para esta acción.`);
    }
    if (!seesAllProjects(effective)) {
      const projectId = await projectIdOf(req, rule);
      if (projectId) {
        const project = (await activityStore.list()).projects.find((item) => item.id === projectId);
        if (project && !canAccessProject(effective, project)) return deny(res, 403, 'No tienes acceso a este proyecto. Pide que te agreguen como miembro.');
      }
    }
    return next();
  }

  return { authenticate, authorize, owner };
}
