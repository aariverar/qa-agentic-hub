import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assertContract, contractVersion, isLegacyHandoff, validateContract } from './contracts.js';
import { TraceStore } from './traceStore.js';
import { buildTraceability, deriveTrace, featureOf, summarize } from './traceability.js';

const req = (id, descripcion = `Regla ${id}`) => ({ id, descripcion, tipo: 'Funcional', fuente: 'doc', estado: 'Documentado' });
const analystHandoff = (requerimientos, criterios = []) => ({ contractVersion, respuesta: 'ok', requerimientos, riesgos: [], vacios_contradicciones: [], criterios_propuestos: criterios });

test('el contrato de QA Analyst exige versión, tablas completas e identificadores únicos', () => {
  assert.equal(validateContract('analyst-handoff', analystHandoff([req('R-1'), req('R-2')])).ok, true);
  assert.match(validateContract('analyst-handoff', { ...analystHandoff([req('R-1')]), contractVersion: 2 }).errors[0], /constant|const/i);
  assert.equal(validateContract('analyst-handoff', { respuesta: 'x' }).ok, false);
  assert.match(validateContract('analyst-handoff', analystHandoff([req('R-1'), req('R-1')])).errors[0], /duplicado/);
  const orphan = [{ id: 'C-1', requerimiento_relacionado: 'R-9', criterio_verificable: 'x', origen: 'propuesto', fuente: 'doc', estado_aprobacion: 'pendiente' }];
  const checked = validateContract('analyst-handoff', analystHandoff([req('R-1')], orphan));
  assert.equal(checked.ok, true, 'un criterio huérfano no descarta el trabajo del analista');
  assert.match(checked.warnings[0], /1 criterio\(s\) citan requerimientos.*R-9/);
  assert.throws(() => assertContract('analyst-handoff', {}, 'La entrega'), { status: 422, message: /La entrega no cumple el contrato analyst-handoff\/v1/ });
  assert.equal(isLegacyHandoff({ respuesta: 'x' }), true);
  assert.equal(isLegacyHandoff(analystHandoff([])), false);
});

test('el contrato de Test Designer exige la cadena requerimiento → caso con casos existentes y el del crítico, veredicto y severidades', () => {
  const design = { contractVersion, respuesta: 'ok', formato: { hoja: 'Casos', columnas: ['CDP', 'Nombre'] }, casos: [{ id: 'CDP-1', titulo: 'Uno' }],
    trace: { analystRunId: null, requirements: [{ id: 'R-1', cases: ['CDP-1'], cobertura: 'completa' }] } };
  assert.equal(validateContract('designer-handoff', design).ok, true);
  const broken = { ...design, trace: { analystRunId: null, requirements: [{ id: 'R-1', cases: ['CDP-9'], cobertura: 'completa' }] } };
  assert.match(validateContract('designer-handoff', broken).errors[0], /caso inexistente/);
  assert.equal(validateContract('critic-report', { contractVersion, veredicto: 'aprobable', resumen: 'bien', objeciones: [] }).ok, true);
  assert.equal(validateContract('critic-report', { contractVersion, veredicto: 'quizás', resumen: 'x', objeciones: [] }).ok, false);
});

test('deriva qué casos cubren cada requerimiento por la trazabilidad del diseño o por el identificador en el caso', () => {
  const result = {
    casos: [{ id: 'CDP-1', titulo: 'Valida monto', Descripción: 'Cubre R-1' }, { id: 'CDP-2', titulo: 'Valida fecha' }, { id: 'CDP-3', titulo: 'Otro' }],
    trazabilidad: [{ requerimiento: 'R-2', casos: 'CDP-2, CDP-3' }, { requerimiento: 'R-10', casos: 'CDP-3' }],
  };
  const trace = deriveTrace(result, analystHandoff([req('R-1'), req('R-2'), req('R-3')]), 'run-1');
  assert.deepEqual(trace.requirements.map((item) => [item.id, item.cases, item.cobertura]), [
    ['R-1', ['CDP-1'], 'completa'], ['R-2', ['CDP-2', 'CDP-3'], 'completa'], ['R-3', [], 'sin_cobertura'],
  ]);
});

const run = (extra) => ({ projectId: 'p1', status: 'completed', review: null, hasHandoff: false, startedAt: '2026-01-01T00:00:00Z', ...extra });

test('la matriz muestra la etapa real de cada requerimiento: casos, feature, ejecución y defectos', async () => {
  const runs = [
    run({ id: 'a1', agent: 'analyst', version: 1, review: 'approved', hasHandoff: true }),
    run({ id: 'd1', agent: 'designer', version: 1, review: 'approved', hasHandoff: true, analystRunId: 'a1' }),
    run({ id: 'x1', agent: 'executor', startedAt: '2026-01-02T00:00:00Z', designerRunId: 'd1', execution: { scenarios: [{ name: 'Pago', file: 'pago.feature' }], verdict: 'fallido' } }),
    run({ id: 'x2', agent: 'executor', startedAt: '2026-01-03T00:00:00Z', execution: { scenarios: [{ name: 'Pago', file: 'pago.feature' }], verdict: 'aprobado' } }),
    run({ id: 'x3', agent: 'executor', startedAt: '2026-01-04T00:00:00Z', execution: { scenarios: [{ name: 'Fecha', file: 'fecha.feature' }], verdict: 'fallido' } }),
  ];
  const handoffs = {
    a1: analystHandoff([req('R-1'), req('R-2'), req('R-3'), req('R-4')]),
    d1: { casos: [{ id: 'CDP-1', titulo: 'Monto' }, { id: 'CDP-2', titulo: 'Fecha' }, { id: 'CDP-3', titulo: 'Solo caso' }],
      trace: { analystRunId: 'a1', requirements: [{ id: 'R-1', cases: ['CDP-1'] }, { id: 'R-2', cases: ['CDP-2'] }, { id: 'R-3', cases: ['CDP-3'] }, { id: 'R-4', cases: [] }] } },
  };
  const trace = {
    features: [
      { projectId: 'p1', designerRunId: 'd1', caseIds: ['CDP-1'], file: 'pago.feature' },
      { projectId: 'p1', designerRunId: 'd1', caseIds: ['CDP-2'], file: 'fecha.feature' },
      { projectId: 'p1', designerRunId: 'd1', caseIds: ['CDP-3'], file: 'solo.feature' },
      { projectId: 'p1', designerRunId: null, file: 'suelto.feature' },
    ],
    defects: [{ id: 'bug-1', projectId: 'p1', executionId: 'x3', key: 'PRO-12', title: 'Fecha mal calculada' }],
  };
  const result = await buildTraceability({ runs, trace, projectId: 'p1', getHandoff: async (id) => handoffs[id] });
  const stage = Object.fromEntries(result.requirements.map((row) => [row.id, row.stage]));
  assert.deepEqual(stage, { 'R-1': 'verificado', 'R-2': 'fallando', 'R-3': 'automatizado', 'R-4': 'sin_casos' });
  const r1 = result.requirements[0];
  assert.deepEqual(r1.executions.map((item) => [item.id, item.verdict]), [['x1', 'fallido'], ['x2', 'aprobado']], 'la última ejecución manda: pasó');
  assert.deepEqual(result.requirements[1].defects.map((item) => item.key), ['PRO-12']);
  assert.deepEqual(result.orphans.features, [{ file: 'suelto.feature', designerRunId: null }]);
  assert.deepEqual(result.summary, { requirements: 4, withCases: 3, withFeature: 3, executed: 2, verified: 1, failing: 1, withDefects: 1 });
  assert.deepEqual(summarize([]), { requirements: 0, withCases: 0, withFeature: 0, executed: 0, verified: 0, failing: 0, withDefects: 0 });
  const empty = await buildTraceability({ runs: [], trace, projectId: 'p1', getHandoff: async () => null });
  assert.match(empty.note, /QA Analyst/);
});

test('guarda vínculos de features y defectos, evita duplicados y los retira', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'trace-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new TraceStore(directory);
  await store.initialize();
  await store.linkFeature({ projectId: 'p1', designerRunId: 'd1', caseIds: ['C1'], file: 'a.feature' });
  await store.linkFeature({ projectId: 'p1', designerRunId: 'd1', caseIds: ['C2'], file: 'a.feature' });
  assert.deepEqual((await store.read()).features.map((item) => item.caseIds), [['C1', 'C2']]);
  await store.linkFeature({ projectId: 'p1', designerRunId: 'd1', caseIds: null, file: 'a.feature' });
  assert.equal((await store.read()).features[0].caseIds, null);
  const defect = await store.addDefect({ projectId: 'p1', executionId: 'x', key: 'BUG-1', title: 'Falla' });
  await assert.rejects(() => store.addDefect({ projectId: 'p1', executionId: 'x', key: 'bug-1', title: 'Otra' }), { status: 409 });
  await assert.rejects(() => store.addDefect({ projectId: 'p1', executionId: 'x', key: '', title: 'x' }), { status: 400 });
  await store.removeDefect(defect.id);
  await store.unlinkFeature({ projectId: 'p1', file: 'a.feature' });
  assert.deepEqual(await store.read(), { features: [], defects: [] });
  assert.equal(featureOf({ ruta: 'src\\test\\features\\carrito.feature' }), 'carrito.feature');
  assert.equal(featureOf({ ruta: 'src\\test\\features\\steps\\a.py' }), null);
});
