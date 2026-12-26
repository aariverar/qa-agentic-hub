import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentRuntime, agentDefinitions, describeAgent, resolveModel, validateInput } from './agentRuntime.js';
import { TaskCancelledError } from './copilot.js';

const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('valida las entradas con el esquema del agente y los mismos mensajes de siempre', () => {
  const analyst = agentDefinitions.analyst;
  const valid = { question: '  Analiza  ', documentIds: [uuid(1)], consent: true };
  assert.deepEqual(validateInput(analyst, valid), { question: 'Analiza', documentIds: [uuid(1)], consent: true });
  assert.throws(() => validateInput(analyst, { ...valid, question: '   ' }), { status: 400, message: /consulta de hasta 4000/ });
  assert.throws(() => validateInput(analyst, { ...valid, question: 'x'.repeat(4001) }), /consulta de hasta 4000/);
  assert.throws(() => validateInput(analyst, { ...valid, documentIds: [] }), /entre 1 y 50 documentos/);
  assert.throws(() => validateInput(analyst, { ...valid, documentIds: ['no-uuid'] }), /entre 1 y 50 documentos/);
  assert.throws(() => validateInput(analyst, { ...valid, consent: 'si' }), /Confirma que los documentos/);
  assert.deepEqual(validateInput(agentDefinitions.designer, { ...valid, documentIds: [] }).documentIds, []);
  const message = { role: 'user', content: 'Hola' };
  const intelligence = agentDefinitions.intelligence;
  assert.equal(validateInput(intelligence, { consent: true, messages: [message] }).messages.length, 1);
  assert.throws(() => validateInput(intelligence, { consent: false, messages: [message] }), /Autoriza/);
  assert.throws(() => validateInput(intelligence, { consent: true, messages: [message, message, message] }), /formato válido/);
});

test('cada llamada aplica el modelo, las herramientas permitidas y el límite de tiempo del agente', async () => {
  const seen = [];
  const runtime = new AgentRuntime({ runner: async (...args) => { seen.push(args); return 'ok'; }, env: { QA_HUB_MODEL_DESIGNER: 'modelo-d' } });
  assert.equal(await runtime.begin('analyst', uuid(1)).run('perfil', 'instr', { a: 1 }), 'ok');
  await runtime.begin('designer', uuid(2)).run('perfil', 'instr', {});
  assert.deepEqual([seen[0][3].model, seen[0][3].tools, seen[0][3].timeoutMs], ['auto', [], 600000]);
  assert.equal(seen[1][3].model, 'modelo-d');
  assert.equal(resolveModel(agentDefinitions.analyst, { QA_HUB_MODEL: 'global' }), 'global');
  await assert.rejects(() => runtime.begin('intelligence', uuid(3)).run('p', 'i', { texto: 'x'.repeat(130000) }), { status: 413 });
  assert.throws(() => runtime.begin('defect'), { status: 404 });
});

test('reintenta solo los fallos transitorios hasta el máximo de la definición', async () => {
  let calls = 0;
  const runtime = new AgentRuntime({ backoff: 0, runner: async () => { calls += 1; if (calls < 2) throw new Error('timeout de red'); return 'listo'; } });
  const task = runtime.begin('analyst', uuid(1));
  assert.equal(await task.run('p', 'i', {}), 'listo');
  assert.deepEqual([calls, task.retries], [2, 1]);
  assert.ok(task.events.some((event) => event.type === 'reintento'));

  calls = 0;
  const failing = new AgentRuntime({ backoff: 0, runner: async () => { calls += 1; throw new Error('timeout permanente'); } });
  await assert.rejects(() => failing.begin('analyst', uuid(2)).run('p', 'i', {}), /timeout permanente/);
  assert.equal(calls, 2, 'un reintento y se rinde');

  calls = 0;
  const invalid = new AgentRuntime({ backoff: 0, runner: async () => { calls += 1; throw new Error('Copilot no está autenticado.'); } });
  await assert.rejects(() => invalid.begin('analyst', uuid(3)).run('p', 'i', {}), /autenticado/);
  assert.equal(calls, 1, 'los errores que no mejoran al repetir no se reintentan');
});

test('cancelar interrumpe la llamada en curso y no deja empezar otra', async () => {
  const runtime = new AgentRuntime({
    runner: (_p, _i, _in, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new TaskCancelledError()), { once: true })),
  });
  const task = runtime.begin('analyst', uuid(1));
  const call = task.run('p', 'i', {});
  await wait();
  task.cancel();
  assert.equal(task.state, 'cancelling');
  await assert.rejects(call, { code: 'task_cancelled' });
  task.settle('cancelled');
  assert.deepEqual([task.state, task.cancelRequested], ['cancelled', true]);
  await assert.rejects(() => task.run('p', 'i', {}), { code: 'task_cancelled' });
  assert.deepEqual(task.snapshot().actions, { pause: false, resume: false, cancel: false });
});

test('pausar detiene la tarea antes de la siguiente llamada y reanudar la continúa', async () => {
  const order = [];
  const runtime = new AgentRuntime({ runner: async (_p, _i, input) => { order.push(input.n); return 'ok'; } });
  const task = runtime.begin('designer', uuid(1));
  await task.run('p', 'i', { n: 1 });
  task.pause();
  assert.equal(task.state, 'pausing');
  const second = task.run('p', 'i', { n: 2 });
  await wait();
  assert.equal(task.state, 'paused');
  assert.deepEqual(order, [1], 'la segunda llamada espera');
  task.resume();
  await second;
  assert.deepEqual([task.state, order], ['running', [1, 2]]);

  task.pause();
  const third = task.run('p', 'i', { n: 3 });
  await wait();
  task.cancel();
  await assert.rejects(third, { code: 'task_cancelled' });
  assert.deepEqual(order, [1, 2]);
});

test('los agentes que no admiten controles rechazan pausar y cancelar, y las tareas se conservan acotadas', () => {
  const runtime = new AgentRuntime({ runner: async () => 'ok' });
  const executor = runtime.begin('executor', uuid(1));
  assert.throws(() => executor.pause(), { status: 409 });
  assert.throws(() => executor.cancel(), { status: 409 });
  assert.throws(() => runtime.begin('executor', uuid(1)), { status: 409 });
  executor.settle('completed');
  assert.equal(runtime.begin('executor', uuid(1)).state, 'running');
  for (let index = 0; index < 120; index += 1) runtime.begin('intelligence', uuid(100 + index)).settle('completed');
  assert.ok(runtime.list().length <= 102);
});

test('el catálogo es serializable y marca al Defect Analyst como planificado', () => {
  const catalog = new AgentRuntime().catalog();
  assert.doesNotThrow(() => JSON.stringify(catalog));
  assert.equal(catalog.find((agent) => agent.id === 'defect').status, 'planificado');
  assert.equal(describeAgent(agentDefinitions.executor).model, null);
});
