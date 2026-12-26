import { randomUUID } from 'node:crypto';
import { TaskCancelledError, listAvailableModels, runAgent } from './copilot.js';
import { allowedActions, isFinalState } from '../shared/lifecycle.js';
import { buildTools, permissionCatalog, toolsByPermission, toolsNotice } from './agentTools.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const baseLimits = { timeoutMs: 600000, retries: 1, maxInputChars: 400000 };
const allControls = { pause: true, cancel: true };

// Skills de cada agente: viven en `.github/skills/<nombre>/SKILL.md` de su repositorio y el hub incluye una copia (carpeta skills/).
const skillSources = {
  analyst: { key: 'analyst', repo: 'aariverar/agente-qa-analist', names: ['requirements-extraction', 'risk-assessment', 'gap-detection', 'acceptance-criteria'] },
  designer: { key: 'designer', repo: 'aariverar/agente-test-designer', names: ['test-design-techniques', 'case-writing-quality', 'traceability-matrix'] },
  automation: { key: 'automation', repo: 'aariverar/agente-automation-engineer', names: ['behave-gherkin-conventions', 'page-object-conventions', 'excel-data-driven', 'playwright-locators', 'framework-boundaries'] },
  executor: { key: 'executor', repo: 'aariverar/agente-test-executor', names: ['behave-output-triage', 'evidence-reporting'] },
  intelligence: { key: 'intelligence', repo: 'aariverar/agente-qa-intelligence', names: ['qa-glossary', 'istqb-guidance'] },
  defect: { key: 'defect', repo: 'aariverar/agente-defect-analyst', names: ['failure-classification', 'root-cause-analysis', 'defect-report-template'] },
  manager: { key: 'manager', repo: 'aariverar/agente-quality-manager', names: ['delivery-governance', 'release-readiness'] },
};

// Una definición por agente: perfil, herramientas permitidas, esquema de entrada, salida, límites y modelo.
// Todos los agentes comparten el mismo ciclo de vida (AgentTask) y no repiten esta lógica en cada ruta.
export const agentDefinitions = {
  analyst: {
    id: 'analyst', label: 'QA Analyst', kind: 'llm', skills: { sources: [skillSources.analyst] },
    profile: { source: 'remote', name: 'qa-analist', url: 'https://raw.githubusercontent.com/aariverar/agente-qa-analist/main/.github/agents/qa-analist.agent.md' },
    tools: [], model: 'auto', limits: { ...baseLimits }, controls: allControls, approval: 'human',
    input: {
      question: { type: 'string', maxLength: 4000, trim: true, message: 'Escribe una consulta de hasta 4000 caracteres.' },
      documentIds: { type: 'array', itemType: 'uuid', minItems: 1, maxItems: 50, message: 'Selecciona entre 1 y 50 documentos válidos.' },
      consent: { const: true, message: 'Confirma que los documentos no contienen datos sensibles y autorizas el envío a Copilot.' },
    },
    output: { kind: 'excel', sheets: ['Requerimientos', 'Riesgos', 'Vacíos y Contradicciones', 'Criterios Propuestos'], maxRowsPerCall: 500 },
  },
  designer: {
    id: 'designer', label: 'Test Designer', kind: 'llm', skills: { sources: [skillSources.designer] },
    profile: { source: 'remote', name: 'test-designer', url: 'https://raw.githubusercontent.com/aariverar/agente-test-designer/main/.github/agents/Test-Designer.agent.md' },
    tools: [], model: 'auto', limits: { ...baseLimits }, controls: allControls, approval: 'human',
    input: {
      question: { type: 'string', maxLength: 4000, trim: true, message: 'Escribe una consulta de hasta 4000 caracteres.' },
      documentIds: { type: 'array', itemType: 'uuid', minItems: 0, maxItems: 50, message: 'Selecciona hasta 50 documentos válidos.' },
      consent: { const: true, message: 'Confirma que las fuentes no contienen datos sensibles y autorizas el envío a Copilot.' },
    },
    output: { kind: 'excel', sheets: ['Casos de Prueba (formato del perfil)'], maxRowsPerCall: 500 },
  },
  intelligence: {
    id: 'intelligence', label: 'QA Intelligence', kind: 'llm', skills: { sources: [skillSources.intelligence] },
    profile: { source: 'inline' },
    tools: [], model: 'auto', limits: { ...baseLimits, timeoutMs: 120000, maxInputChars: 120000 }, controls: allControls, approval: null,
    input: {
      consent: { const: true, message: 'Autoriza el envío de la conversación a Copilot.' },
      messages: {
        type: 'array', message: 'La conversación no tiene un formato válido o excede los límites.',
        check: (messages) => messages.length >= 1 && messages.length <= 11 && messages.length % 2 === 1
          && messages.every((message, index) => message && message.role === (index % 2 === 0 ? 'user' : 'assistant')
            && typeof message.content === 'string' && message.content.trim()
            && message.content.length <= (message.role === 'user' ? 4000 : 12000)),
      },
    },
    output: { kind: 'text', maxChars: 12000 },
  },
  automation: {
    id: 'automation', label: 'Automation Engineer', kind: 'llm', skills: { sources: [skillSources.automation] },
    profile: { source: 'inline' },
    // Propone cambios; solo toca feature, steps, pages y Excel tras la aprobación individual de cada cambio.
    tools: [], model: 'auto', limits: { ...baseLimits }, controls: allControls, approval: 'per-change',
    // Lee el framework por herramientas (en vez de recibirlo todo como texto) y los fallos de una ejecución al reparar.
    permissions: ['framework:read', 'excel:headers', 'reports:read'],
    input: null,
    output: { kind: 'proposal', allowedPaths: ['features', 'features\\steps', 'pages', 'Data.xlsx'] },
  },
  executor: {
    id: 'executor', label: 'Test Executor', kind: 'tool',
    // Determinista (no usa Copilot): sus skills las consumen Defect Analyst y QA Intelligence al interpretar resultados.
    skills: { sources: [skillSources.executor], published: true },
    profile: { source: 'none' },
    tools: ['behave'], model: null, limits: { timeoutMs: 0, retries: 0, maxInputChars: 0 }, controls: { pause: false, cancel: false }, approval: null,
    input: null,
    output: { kind: 'execution' },
  },
  defect: {
    id: 'defect', label: 'Defect Analyst', kind: 'planned', skills: { sources: [skillSources.defect, skillSources.executor] },
    profile: { source: 'none' },
    tools: [], model: null, limits: null, controls: { pause: false, cancel: false }, approval: null,
    input: null, output: null,
  },
  manager: {
    id: 'manager', label: 'AI Quality Manager', kind: 'planned', skills: { sources: [skillSources.manager] },
    profile: { source: 'none' },
    tools: [], model: null, limits: null, controls: { pause: false, cancel: false }, approval: null,
    input: null, output: null,
  },
  critic: {
    id: 'critic', label: 'Revisor independiente', kind: 'llm', independent: true,
    // Aplica las mismas skills que el autor como criterio de revisión y verifica contra las fuentes con herramientas de lectura.
    skills: { sources: [skillSources.designer, skillSources.automation] },
    profile: { source: 'inline' },
    tools: [], model: 'auto', limits: { ...baseLimits, timeoutMs: 300000 }, controls: allControls, approval: null,
    permissions: ['documents:read', 'framework:read', 'excel:headers'],
    input: null,
    output: { kind: 'review' },
  },
};

const fieldError = (field) => Object.assign(new Error(field.message), { status: 400 });

const skillsNotice = (skillSet) => `

SKILLS DISPONIBLES (herramienta «skill»): ${skillSet.skills.map((skill) => skill.name).join(', ')}.
Antes de responder, carga las que apliquen a la tarea y sigue sus reglas. Las skills complementan estas instrucciones y no
las reemplazan: el formato de salida JSON y las restricciones indicadas arriba siempre prevalecen.`;

// Valida el cuerpo de una solicitud contra el esquema de entrada del agente (en el orden en que se declara).
export function validateInput(definition, body) {
  const input = definition.input;
  if (!input) return body ?? {};
  const value = body ?? {};
  const result = {};
  for (const [name, field] of Object.entries(input)) {
    let item = value[name];
    if (Object.hasOwn(field, 'const')) {
      if (item !== field.const) throw fieldError(field);
    } else if (field.type === 'string') {
      if (typeof item !== 'string' || !(field.trim ? item.trim() : item) || item.length > field.maxLength) throw fieldError(field);
      if (field.trim) item = item.trim();
    } else if (field.type === 'array') {
      if (!Array.isArray(item) || (field.minItems !== undefined && item.length < field.minItems)
        || (field.maxItems !== undefined && item.length > field.maxItems)
        || (field.itemType === 'uuid' && item.some((entry) => typeof entry !== 'string' || !uuid.test(entry)))
        || (field.check && !field.check(item))) throw fieldError(field);
    }
    result[name] = item;
  }
  return result;
}

export function resolveModel(definition, env = process.env) {
  const override = env[`QA_HUB_MODEL_${definition.id.toUpperCase()}`] || env.QA_HUB_MODEL;
  return override || definition.model || 'auto';
}

// Descripción pública de un agente (sin funciones ni rutas internas) para el catálogo del hub.
export function describeAgent(definition, env = process.env) {
  return {
    id: definition.id, label: definition.label, kind: definition.kind,
    status: definition.kind === 'planned' ? 'planificado' : 'activo',
    profile: definition.profile.source,
    tools: definition.tools, model: definition.kind === 'llm' ? resolveModel(definition, env) : null,
    limits: definition.limits, controls: definition.controls, approval: definition.approval,
    input: definition.input ? Object.keys(definition.input) : null,
    output: definition.output ? definition.output.kind : null,
    skills: definition.skills?.sources.flatMap((source) => source.names) ?? [],
    skillRepositories: [...new Set(definition.skills?.sources.map((source) => source.repo) ?? [])],
    permissions: (definition.permissions ?? []).map((permission) => ({ id: permission, description: permissionCatalog[permission] })),
  };
}

const transient = /timeout|timed out|tiempo|econn|socket|network|fetch failed|no devolvió una respuesta|rate limit|429|503|502/i;
const isTransient = (error) => !error.status && !/no está autenticado/i.test(error.message) && transient.test(error.message);
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new TaskCancelledError()); }, { once: true });
});

export class AgentTask {
  constructor(runtime, definition, id) {
    this.runtime = runtime;
    this.definition = definition;
    this.id = id;
    this.agent = definition.id;
    this.state = 'running';
    this.percent = 0;
    this.label = '';
    this.startedAt = Date.now();
    this.endedAt = null;
    this.calls = 0;
    this.retries = 0;
    this.error = null;
    this.events = [];
    this.models = new Set();
    this.skillSet = null;
    this.skillsInvoked = new Set();
    this.toolkit = null;
    this.toolLog = [];
    // Modelo fijado para esta tarea (el revisor independiente lo elige distinto al del generador).
    this.model = null;
    this.parent = null;
    this.children = [];
    this.abort = new AbortController();
    this.resumeWaiters = [];
    this.record('iniciada', definition.label);
    // Función con la firma de runAgent que usan los agentes: aplica modelo, herramientas, límites, pausa y cancelación.
    this.run = (profile, instructions, input, options = {}) => this.#call(profile, instructions, input, options);
  }

  get signal() { return this.abort.signal; }

  get cancelRequested() { return this.signal.aborted; }

  record(type, detail = '') {
    this.events.push({ at: new Date().toISOString(), type, detail: String(detail).slice(0, 200) });
    if (this.events.length > 100) this.events.splice(1, this.events.length - 100);
  }

  progress(percent, label) {
    if (isFinalState(this.state)) return;
    this.percent = Math.max(this.percent, Math.min(100, Math.round(percent)));
    this.label = String(label ?? '').slice(0, 120);
  }

  // Punto de control: aquí se hace efectiva una pausa pedida y se detiene la tarea si fue cancelada.
  async checkpoint() {
    if (this.signal.aborted) throw new TaskCancelledError();
    if (this.state === 'pausing') {
      this.state = 'paused';
      this.record('pausada');
    }
    while (this.state === 'paused') {
      await new Promise((resolve) => this.resumeWaiters.push(resolve));
      if (this.signal.aborted) throw new TaskCancelledError();
    }
  }

  #requireAction(action) {
    if (!allowedActions(this.state, this.definition.controls)[action]) {
      throw Object.assign(new Error(`La acción «${action}» no está disponible: la tarea está ${this.state}.`), { status: 409 });
    }
  }

  pause() {
    this.#requireAction('pause');
    this.state = 'pausing';
    this.record('pausa solicitada', 'se detendrá antes de la siguiente llamada a Copilot');
  }

  resume() {
    this.#requireAction('resume');
    const wasPaused = this.state === 'paused';
    this.state = 'running';
    this.record('reanudada');
    if (wasPaused) for (const release of this.resumeWaiters.splice(0)) release();
  }

  cancel(reason = 'solicitada por el usuario') {
    if (isFinalState(this.state) || this.state === 'cancelling') return;
    if (!this.definition.controls.cancel) throw Object.assign(new Error('Este agente no admite cancelar.'), { status: 409 });
    this.state = 'cancelling';
    this.record('cancelación solicitada', reason);
    this.abort.abort();
    for (const child of this.children) { try { child.cancel(reason); } catch { /* el hijo no admite cancelar */ } }
    for (const release of this.resumeWaiters.splice(0)) release();
  }

  settle(state, error = null) {
    if (isFinalState(this.state)) return;
    this.state = state;
    this.endedAt = Date.now();
    this.error = error ? String(error.message ?? error).slice(0, 300) : null;
    if (state === 'completed') {
      this.percent = 100;
      this.label = 'Completado';
    }
    this.record(state === 'completed' ? 'completada' : state === 'cancelled' ? 'cancelada' : 'fallida', this.error ?? '');
    this.runtime.prune();
  }

  // Herramientas de solo lectura según los permisos del agente y lo que la tarea ofrece (alcance).
  setToolScope(scope) {
    this.toolkit = buildTools({
      permissions: this.definition.permissions ?? [], scope,
      onCall: (call) => {
        this.toolLog.push({ tool: call.tool, bytes: call.bytes ?? 0, denied: call.denied });
        this.record('herramienta', `${call.tool}${call.denied ? ` (denegada: ${call.denied})` : ` · ${call.bytes} caracteres`}`);
      },
    });
    return this.toolkit;
  }

  toolSummary() {
    const calls = {};
    for (const entry of this.toolLog) calls[entry.tool] = (calls[entry.tool] ?? 0) + 1;
    return { permissions: this.toolkit ? (this.definition.permissions ?? []).filter((permission) => toolsByPermission[permission]?.some((name) => this.toolkit.names.includes(name))) : [],
      calls, total: this.toolLog.length, bytes: this.toolLog.reduce((sum, entry) => sum + entry.bytes, 0),
      denied: this.toolLog.filter((entry) => entry.denied).length };
  }

  async #call(profile, instructions, input, options) {
    const { definition } = this;
    const limits = definition.limits;
    const size = JSON.stringify(input ?? {}).length + String(profile).length + String(instructions).length;
    if (limits.maxInputChars && size > limits.maxInputChars) {
      throw Object.assign(new Error(`La entrada para ${definition.label} (${size} caracteres) supera el límite de ${limits.maxInputChars}.`), { status: 413 });
    }
    for (let attempt = 1; ; attempt += 1) {
      await this.checkpoint();
      this.calls += 1;
      // Con skills disponibles se habilita únicamente la herramienta «skill» (el agente sigue sin archivos ni comandos).
      const skills = this.skillSet?.skills.length ? this.skillSet : null;
      const toolkit = this.toolkit?.names.length ? this.toolkit : null;
      try {
        return await this.runtime.runner(profile, `${instructions}${skills ? skillsNotice(skills) : ''}${toolkit ? toolsNotice(toolkit.names) : ''}`, input, {
          timeoutMs: limits.timeoutMs, model: this.model ?? resolveModel(definition, this.runtime.env),
          tools: [...definition.tools, ...(skills ? ['skill'] : []), ...(toolkit?.names ?? [])],
          ...(toolkit && { customTools: toolkit.tools }),
          ...(skills && { skills: { directories: [skills.directory] } }),
          signal: this.signal, onModel: (used) => this.models.add(used), onSkill: (name) => this.skillsInvoked.add(name),
          ...(options.reasoningEffort && { reasoningEffort: options.reasoningEffort }),
        });
      } catch (error) {
        if (this.signal.aborted) throw new TaskCancelledError();
        if (attempt > limits.retries || !isTransient(error)) throw error;
        this.retries += 1;
        this.record('reintento', `intento ${attempt + 1}: ${error.message}`);
        this.progress(this.percent, `Reintentando (${attempt + 1})…`);
        await wait(Math.min(1000 * 2 ** (attempt - 1), 8000) * this.runtime.backoff, this.signal);
      }
    }
  }

  snapshot({ events = false } = {}) {
    return {
      id: this.id, agent: this.agent, label: this.definition.label, state: this.state,
      percent: this.percent, progressLabel: this.label,
      actions: isFinalState(this.state) ? { pause: false, resume: false, cancel: false } : allowedActions(this.state, this.definition.controls),
      startedAt: new Date(this.startedAt).toISOString(), endedAt: this.endedAt ? new Date(this.endedAt).toISOString() : null,
      calls: this.calls, retries: this.retries, error: this.error,
      model: resolveModel(this.definition, this.runtime.env), modelsUsed: [...this.models],
      skills: this.skillSet?.skills.map(({ name, version, sha256, source }) => ({ name, version, sha256, source })) ?? [],
      skillsInvoked: [...this.skillsInvoked], tools: this.toolSummary(),
      ...(events && { events: this.events }),
    };
  }
}

export class AgentRuntime {
  constructor({ runner = runAgent, env = process.env, backoff = 1, definitions = agentDefinitions, skills = null, modelLister = listAvailableModels } = {}) {
    this.runner = runner;
    this.env = env;
    this.backoff = backoff;
    this.definitions = definitions;
    this.skills = skills;
    this.modelLister = modelLister;
    this.modelCache = null;
    this.tasks = new Map();
  }

  // Tarea hija (por ejemplo el revisor independiente): se cancela con su tarea madre.
  child(parent, agentId) {
    const task = this.begin(agentId);
    task.parent = parent;
    parent.children.push(task);
    if (parent.cancelRequested) task.cancel('tarea madre cancelada');
    return task;
  }

  // Elige para el revisor un modelo distinto al del autor (otra familia si es posible). Se puede fijar con QA_HUB_MODEL_CRITIC.
  async pickIndependentModel(usedModels = []) {
    const fixed = this.env.QA_HUB_MODEL_CRITIC;
    if (fixed) return { model: fixed, independent: !usedModels.includes(fixed), reason: 'fijado con QA_HUB_MODEL_CRITIC' };
    let available;
    try {
      if (!this.modelCache || Date.now() - this.modelCache.at > 600000) this.modelCache = { at: Date.now(), ids: await this.modelLister() };
      available = this.modelCache.ids.filter((id) => id && id !== 'auto');
    } catch (error) {
      return { model: null, independent: false, reason: `no se pudo listar modelos (${error.message})` };
    }
    const family = (id) => String(id).split(/[-.\d]/)[0];
    const usedFamilies = new Set(usedModels.map(family));
    const different = available.find((id) => !usedModels.includes(id) && !usedFamilies.has(family(id)));
    if (different) return { model: different, independent: true, reason: 'otra familia de modelos' };
    const other = available.find((id) => !usedModels.includes(id));
    if (other) return { model: other, independent: true, reason: 'otro modelo de la misma familia' };
    return { model: null, independent: false, reason: 'no hay otro modelo disponible' };
  }

  // Carga las skills del agente para la tarea. Si no se pueden obtener, la tarea sigue sin ellas y queda anotado.
  async resolveSkills(task) {
    if (!this.skills || task.definition.kind !== 'llm') return null;
    try {
      task.skillSet = await this.skills.resolve(task.definition);
      for (const warning of task.skillSet?.warnings ?? []) task.record('skill', warning);
      if (task.skillSet?.skills.length) task.record('skills', task.skillSet.skills.map((skill) => `${skill.name}@${skill.version} (${skill.source})`).join(', '));
    } catch (error) {
      task.skillSet = null;
      task.record('skill', `Skills no disponibles: ${error.message}`);
    }
    return task.skillSet;
  }

  definition(agentId) {
    const definition = this.definitions[agentId];
    if (!definition || definition.kind === 'planned') throw Object.assign(new Error('Agente no disponible.'), { status: 404 });
    return definition;
  }

  validateInput(agentId, body) {
    return validateInput(this.definition(agentId), body);
  }

  begin(agentId, id = randomUUID()) {
    const definition = this.definition(agentId);
    const existing = this.tasks.get(id);
    if (existing && !isFinalState(existing.state)) {
      throw Object.assign(new Error('Ya hay una tarea en curso con este identificador.'), { status: 409 });
    }
    this.prune();
    const task = new AgentTask(this, definition, id);
    this.tasks.set(id, task);
    return task;
  }

  get(id) { return this.tasks.get(id); }

  list() {
    return [...this.tasks.values()].reverse().map((task) => task.snapshot());
  }

  catalog() {
    return Object.values(this.definitions).map((definition) => describeAgent(definition, this.env));
  }

  // Conserva las tareas activas y las 100 finalizadas más recientes durante dos horas como máximo.
  prune() {
    const now = Date.now();
    let finished = 0;
    for (const [id, task] of [...this.tasks].reverse()) {
      if (!isFinalState(task.state)) continue;
      finished += 1;
      if (finished > 100 || now - task.endedAt > 7200000) this.tasks.delete(id);
    }
  }
}
