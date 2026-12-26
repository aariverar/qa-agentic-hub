// Roles y permisos del hub. Un solo lugar define quién puede hacer qué; el servidor lo aplica en cada ruta
// (server/http/auth.js) y la pantalla solo lo usa para ocultar lo que no corresponde.

export const capabilities = {
  read: 'Ver proyectos, entregas, trazabilidad, ejecuciones y catálogos a los que tiene acceso',
  'intelligence:use': 'Conversar con QA Intelligence',
  'documents:write': 'Cargar y eliminar documentos de la biblioteca',
  'analyst:run': 'Ejecutar QA Analyst',
  'designer:run': 'Ejecutar Test Designer',
  'automation:propose': 'Pedir propuestas, revisiones y correcciones a Automation Engineer, y grabar flujos',
  'automation:apply': 'Aprobar y aplicar cambios al framework de automatización',
  'executor:run': 'Ejecutar y depurar pruebas con Test Executor',
  'review:decide': 'Aprobar o rechazar entregas de QA Analyst y Test Designer',
  'handoff:delete': 'Eliminar entregas guardadas y observaciones',
  'trace:edit': 'Registrar y quitar defectos en la trazabilidad',
  'task:control': 'Pausar, reanudar y cancelar tareas de agentes',
  'project:create': 'Crear proyectos',
  'project:members': 'Gestionar los miembros de un proyecto',
  'project:delete': 'Eliminar todos los proyectos',
  'project:clear': 'Vaciar un proyecto (ejecuciones, entregas, Excel y trazabilidad)',
  'audit:read': 'Consultar y verificar la auditoría',
  'audit:reset': 'Archivar y reiniciar el registro de auditoría',
  'users:manage': 'Administrar usuarios, roles y políticas',
};

const all = Object.keys(capabilities);

export const roles = {
  admin: {
    label: 'Administrador',
    description: 'Gestiona usuarios, roles, políticas y proyectos. Ve todo.',
    capabilities: all,
  },
  manager: {
    label: 'Quality Manager',
    description: 'Gobierna proyectos y miembros, aprueba entregas y consulta la auditoría. No genera entregas.',
    capabilities: ['read', 'intelligence:use', 'review:decide', 'handoff:delete', 'trace:edit', 'task:control', 'project:create', 'project:members', 'project:clear', 'audit:read'],
  },
  qa: {
    label: 'QA Analyst / Test Designer',
    description: 'Analiza requisitos y diseña casos. No aprueba su propio trabajo.',
    capabilities: ['read', 'intelligence:use', 'documents:write', 'analyst:run', 'designer:run', 'trace:edit', 'task:control'],
  },
  automation: {
    label: 'Automation Engineer',
    description: 'Automatiza flujos, aplica cambios aprobados al framework y ejecuta pruebas.',
    capabilities: ['read', 'intelligence:use', 'automation:propose', 'automation:apply', 'executor:run', 'trace:edit', 'task:control'],
  },
  reader: {
    label: 'Lector',
    description: 'Solo consulta proyectos, trazabilidad e indicadores.',
    capabilities: ['read'],
  },
};

export const roleIds = Object.keys(roles);
export const isRole = (value) => typeof value === 'string' && Object.hasOwn(roles, value);
export const can = (principal, capability) => Boolean(principal && roles[principal.role]?.capabilities.includes(capability));
export const capabilitiesOf = (role) => [...(roles[role]?.capabilities ?? [])];

// Roles que ven todos los proyectos (los demás solo los suyos).
export const seesAllProjects = (principal) => principal?.role === 'admin' || principal?.role === 'manager';

// `cap: null` exige solo estar autenticado; `public` no exige nada. `by` indica cómo se identifica el proyecto de la solicitud
// cuando no viene en el cuerpo o en la consulta: 'run' (ejecución), 'report' (informe), 'project' (identificador de proyecto) o 'defect'.
const rules = [
  ['GET', '/api/auth/config', { public: true }],
  ['POST', '/api/auth/github/start', { public: true }],
  ['POST', '/api/auth/github/poll', { public: true }],
  ['GET', '/api/auth/me', { cap: null }],
  ['GET', '/api/auth/directory', { cap: 'project:members' }],
  ['POST', '/api/auth/logout', { cap: null }],
  ['ALL', '/api/admin/*', { cap: 'users:manage' }],
  ['GET', '/api/agents', { cap: 'read' }],
  ['GET', '/api/skills', { cap: 'read' }],
  ['GET', '/api/tasks', { cap: 'read' }],
  ['GET', '/api/tasks/:id', { cap: 'read' }],
  ['POST', '/api/tasks/:id/:action', { cap: 'task:control' }],
  ['GET', '/api/progress/:id', { cap: 'read' }],
  ['GET', '/api/activity', { cap: 'read' }],
  ['POST', '/api/projects', { cap: 'project:create' }],
  ['DELETE', '/api/projects', { cap: 'project:delete' }],
  ['PUT', '/api/projects/:id/members', { cap: 'project:members', by: 'project' }],
  ['POST', '/api/projects/:id/clear', { cap: 'project:clear', by: 'project' }],
  ['POST', '/api/activity/unassigned/clear', { cap: 'project:clear' }],
  ['PATCH', '/api/executions/:id/review', { cap: 'review:decide', by: 'run' }],
  ['GET', '/api/executions/:id/handoff', { cap: 'read' }],
  ['DELETE', '/api/executions/:id/handoff', { cap: 'handoff:delete', by: 'run' }],
  ['DELETE', '/api/executions/:id/notes', { cap: 'handoff:delete', by: 'run' }],
  ['GET', '/api/reports/:id', { cap: 'read', by: 'report' }],
  ['GET', '/api/trace', { cap: 'read' }],
  ['POST', '/api/trace/defects', { cap: 'trace:edit' }],
  ['DELETE', '/api/trace/defects/:id', { cap: 'trace:edit', by: 'defect' }],
  ['GET', '/api/documents', { cap: 'read' }],
  ['POST', '/api/documents', { cap: 'documents:write' }],
  ['GET', '/api/documents/:id/download', { cap: 'read' }],
  ['DELETE', '/api/documents/:id', { cap: 'documents:write' }],
  ['POST', '/api/analyst', { cap: 'analyst:run' }],
  ['POST', '/api/designer', { cap: 'designer:run' }],
  ['POST', '/api/intelligence', { cap: 'intelligence:use' }],
  ['POST', '/api/automation', { cap: 'automation:propose' }],
  ['POST', '/api/automation/review', { cap: 'automation:propose' }],
  ['POST', '/api/automation/repair', { cap: 'automation:propose' }],
  ['POST', '/api/automation/drafts', { cap: 'automation:propose' }],
  ['POST', '/api/automation/proposals/:id/test-plan', { cap: 'automation:propose' }],
  ['POST', '/api/automation/proposals/:id/changes/:changeId/apply', { cap: 'automation:apply' }],
  ['POST', '/api/automation/recordings/start', { cap: 'automation:propose' }],
  ['POST', '/api/automation/replays', { cap: 'automation:propose' }],
  ['GET', '/api/automation/replays/:id', { cap: 'read' }],
  ['GET', '/api/automation/replays/:id/report', { cap: 'read' }],
  ['GET', '/api/automation/replays/:id/steps/:index/screenshot', { cap: 'read' }],
  ['DELETE', '/api/automation/replays/:id', { cap: 'automation:propose' }],
  ['GET', '/api/automation/recordings/current', { cap: 'read' }],
  ['GET', '/api/automation/recordings/:id', { cap: 'read' }],
  ['POST', '/api/automation/recordings/:id/stop', { cap: 'automation:propose' }],
  ['DELETE', '/api/automation/recordings/:id', { cap: 'automation:propose' }],
  ['GET', '/api/framework/web/tags', { cap: 'read' }],
  ['GET', '/api/framework/web/scenarios', { cap: 'read' }],
  ['GET', '/api/framework/web/cases', { cap: 'read' }],
  ['POST', '/api/executor/web/depuration', { cap: 'executor:run' }],
  ['POST', '/api/executor/web/proposals', { cap: 'executor:run' }],
  ['POST', '/api/executor/web', { cap: 'executor:run' }],
  ['GET', '/api/executor/web/runs/:runId/report-assets', { cap: 'read', by: 'run' }],
  ['GET', '/api/executor/web/runs/:runId/report-assets/:fileId', { cap: 'read', by: 'run' }],
  ['GET', '/api/executor/web/runs/:runId/evidence', { cap: 'read', by: 'run' }],
  ['GET', '/api/executor/web/runs/:runId/evidence/:fileId', { cap: 'read', by: 'run' }],
  ['GET', '/api/audit', { cap: 'audit:read' }],
  ['GET', '/api/audit/verify', { cap: 'audit:read' }],
  ['POST', '/api/audit/reset', { cap: 'audit:reset' }],
];

const compile = (pattern) => new RegExp(`^${pattern.replace(/\*/g, '.*').replace(/:[A-Za-z]+/g, '([^/]+)')}/?$`);
const names = (pattern) => [...pattern.matchAll(/:([A-Za-z]+)/g)].map((match) => match[1]);
const compiled = rules.map(([method, pattern, rule]) => ({ method, pattern, regex: compile(pattern), names: names(pattern), rule }));

export const routeRules = rules.map(([method, pattern, rule]) => ({ method, pattern, ...rule }));

// Devuelve la regla de la ruta o null si no está definida (las rutas sin regla se deniegan).
export function routeRule(method, requestPath) {
  for (const entry of compiled) {
    if (entry.method !== 'ALL' && entry.method !== method) continue;
    const match = entry.regex.exec(requestPath);
    if (!match) continue;
    return { ...entry.rule, params: Object.fromEntries(entry.names.map((name, index) => [name, match[index + 1]])) };
  }
  return null;
}
