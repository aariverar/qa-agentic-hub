import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentRuntime } from './agentRuntime.js';
import { automationFindings, createCritic, designFindings, mergeReports } from './critic.js';

const design = (cases, requirements = []) => ({
  formato: { columnas: ['CDP', 'Nombre', 'Resultado Esperado'] },
  casos: cases.map((item) => ({ id: item.CDP, titulo: item.Nombre, ...item })),
  trace: { requirements },
});

test('los controles deterministas detectan requerimientos sin caso, duplicados y resultados vagos', () => {
  const findings = designFindings(design([
    { CDP: 'CP-1', Nombre: 'Ingreso', 'Resultado Esperado': 'Ingreso permitido al sistema' },
    { CDP: 'CP-2', Nombre: 'ingreso', 'Resultado Esperado': 'ok' },
    { CDP: 'CP-3', Nombre: 'Salida', 'Resultado Esperado': '' },
  ], [{ id: 'RF-1', cases: ['CP-1'], cobertura: 'completa' }, { id: 'RF-2', cases: [], cobertura: 'sin_cobertura' }]), { requerimientos: [{ id: 'RF-2', descripcion: 'Cerrar sesión' }] });
  assert.ok(findings.some((item) => item.tipo === 'cobertura' && item.referencia === 'RF-2' && item.severidad === 'alta' && /Cerrar sesión/.test(item.problema)));
  assert.ok(findings.some((item) => item.tipo === 'duplicado' && item.referencia === 'CP-2'));
  assert.ok(findings.some((item) => item.tipo === 'ambiguedad' && item.referencia === 'CP-2'));
  assert.ok(findings.some((item) => /celdas vacías/.test(item.problema) && item.referencia === 'CP-3'));
});

test('detecta propuestas de automatización sin verificación, solo con Excel o con validación fallida', () => {
  const findings = automationFindings([
    { ruta: 'src\\test\\features\\a.feature', tipo: 'texto', contenido: 'Feature: A\n  Scenario: B\n    Given algo\n', validacion: { ok: true } },
    { ruta: 'src\\test\\features\\steps\\a.py', tipo: 'texto', contenido: 'x', validacion: { ok: false, message: 'SyntaxError' } },
  ]);
  assert.ok(findings.some((item) => item.referencia.endsWith('a.feature') && /Entonces\/Then/.test(item.problema)));
  assert.ok(findings.some((item) => item.severidad === 'alta' && /SyntaxError/.test(item.problema)));
  assert.ok(automationFindings([{ ruta: 'Data.xlsx', tipo: 'excel' }]).some((item) => item.tipo === 'alcance'));
});

test('une informes: renumera, ordena por severidad y nunca aprueba con una objeción alta', () => {
  const report = (veredicto, objeciones) => ({ veredicto, resumen: `r-${veredicto}`, objeciones });
  const item = (severidad, referencia) => ({ id: 'X', severidad, tipo: 'otro', referencia, problema: 'p', sugerencia: 's' });
  const merged = mergeReports([report('aprobable', [item('baja', 'CP-1')]), report('con_objeciones', [item('media', 'CP-9')])], [item('alta', 'RF-2')]);
  assert.deepEqual(merged.objeciones.map((entry) => [entry.id, entry.severidad, entry.origen]), [['OBJ-1', 'alta', 'determinista'], ['OBJ-2', 'media', 'revisor'], ['OBJ-3', 'baja', 'revisor']]);
  assert.equal(merged.veredicto, 'con_objeciones');
  assert.equal(mergeReports([report('aprobable', [])]).veredicto, 'aprobable');
  assert.equal(mergeReports([report('rechazar', [item('media', 'a')])]).veredicto, 'rechazar');
});

test('el revisor usa otro modelo que el autor, revisa por bloques y se cancela con su tarea madre', async () => {
  const calls = [];
  const runner = async (_profile, _instructions, input, { model, onModel }) => {
    calls.push({ model, bloque: input.bloque });
    onModel?.(model);
    return JSON.stringify({ veredicto: 'con_objeciones', resumen: 'Revisado', objeciones: [{ id: 'OBJ-1', severidad: 'media', tipo: 'otro', referencia: 'CP-1', problema: 'p', sugerencia: 's' }] });
  };
  const runtime = new AgentRuntime({ runner, modelLister: async () => ['auto', 'gpt-5', 'claude-sonnet-4.5', 'gpt-5-mini'], backoff: 0 });
  const parent = runtime.begin('designer');
  parent.models.add('gpt-5');
  const cases = Array.from({ length: 130 }, (_, index) => ({ CDP: `CP-${index + 1}`, Nombre: `Caso ${index + 1}`, 'Resultado Esperado': 'Resultado observable completo' }));
  const report = await createCritic({ runtime })({ kind: 'designer', parent, design: design(cases), analyst: { requerimientos: [] } });
  assert.equal(calls.length, 3, '130 casos se revisan en 3 bloques');
  assert.ok(calls.every((entry) => entry.model === 'claude-sonnet-4.5'), 'elige otra familia de modelos');
  assert.equal(report.meta.independent, true);
  assert.equal(report.meta.blocks, 3);
  assert.equal(report.objeciones.length, 3);

  const hanging = new AgentRuntime({ runner: (_p, _i, _in, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { code: 'task_cancelled' })))),
    modelLister: async () => ['gpt-5', 'claude-sonnet-4.5'], backoff: 0 });
  const owner = hanging.begin('designer');
  const pending = createCritic({ runtime: hanging })({ kind: 'designer', parent: owner, design: design(cases.slice(0, 2)) });
  await new Promise((resolve) => setTimeout(resolve, 20));
  owner.cancel('prueba');
  await assert.rejects(pending, { code: 'task_cancelled' });
});

test('sin otro modelo disponible lo declara como no independiente', async () => {
  const runtime = new AgentRuntime({ modelLister: async () => ['auto', 'gpt-5'] });
  assert.deepEqual(await runtime.pickIndependentModel(['gpt-5']), { model: null, independent: false, reason: 'no hay otro modelo disponible' });
  assert.equal((await new AgentRuntime({ modelLister: async () => { throw new Error('sin red'); } }).pickIndependentModel(['gpt-5'])).independent, false);
  assert.deepEqual(await new AgentRuntime({ env: { QA_HUB_MODEL_CRITIC: 'gpt-4.1' } }).pickIndependentModel(['gpt-5']), { model: 'gpt-4.1', independent: true, reason: 'fijado con QA_HUB_MODEL_CRITIC' });
});
