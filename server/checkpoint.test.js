import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { askAnalyst } from './analyst.js';
import { CheckpointStore } from './checkpointStore.js';
import { askDesigner } from './designer.js';
import { TaskCancelledError } from './copilot.js';

const fragment = (location, text) => ({ documentId: 'd', name: 'd', uploadedAt: '2026-01-01', location, text });
const fragments = ['a', 'b', 'c', 'd'].map((letter, index) => fragment(`P${index}`, letter.repeat(900)));

const row = (id, desc) => ({ id, descripcion: desc, tipo: 'Funcional', fuente: 'd', estado: 'Documentado' });
const analystAnswer = (id) => JSON.stringify({ respuesta: `Resumen ${id}`, requerimientos: [row(id, `Regla ${id}`)], riesgos: [], vacios_contradicciones: [], criterios_propuestos: [] });
const consolidated = JSON.stringify({ respuesta: 'Global', requerimientos: [], riesgos: [], vacios_contradicciones: [], criterios_propuestos: [] });

async function store(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'checkpoints-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const checkpoints = new CheckpointStore(directory);
  await checkpoints.initialize();
  return { checkpoints, directory };
}

test('QA Analyst reanuda desde el último bloque guardado en vez de repetir todo', async (t) => {
  const { checkpoints, directory } = await store(t);
  const scope = checkpoints.scope('analyst', 'p1');
  const calls = [];
  let failAt = 3;
  const run = async (_profile, instructions) => {
    const block = instructions.match(/bloque (\d) de 4/)?.[1];
    calls.push(block ?? 'transversal');
    if (Number(block) === failAt) throw Object.assign(new Error('Copilot no devolvió una respuesta.'), { status: 502 });
    return block ? analystAnswer(`R${block}`) : consolidated;
  };
  const options = { run, profile: 'perfil', budget: 1000, checkpoint: scope };
  const failure = await askAnalyst('Analiza', fragments, null, options).catch((error) => error);
  assert.deepEqual(calls, ['1', '2', '3'].filter((block) => block !== undefined));
  assert.deepEqual(failure.resumable, { done: 2, total: 4 });
  assert.equal((await readdir(directory)).length, 1, 'el avance queda en disco');

  calls.length = 0;
  failAt = 0;
  const reused = [];
  const result = await askAnalyst('Analiza', fragments, null, { ...options, onProgress: (_, label) => reused.push(label) });
  assert.deepEqual(calls, ['3', '4', 'transversal'], 'los bloques 1 y 2 no se vuelven a pedir');
  assert.equal(reused.filter((label) => /Reutilizando/.test(label)).length, 2);
  assert.deepEqual(result.requerimientos.map((item) => item.id), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(await readdir(directory), [], 'al terminar se borra el avance');

  calls.length = 0;
  const other = await askAnalyst('Otra consulta', fragments, null, options);
  assert.equal(other.requerimientos.length, 4);
  assert.equal(calls.filter((block) => block === '1').length, 1, 'otra consulta no reutiliza el avance');
});

test('cancelar un análisis también deja el avance para reanudarlo', async (t) => {
  const { checkpoints } = await store(t);
  let count = 0;
  const run = async (_profile, instructions) => {
    count += 1;
    if (count === 3) throw new TaskCancelledError();
    return instructions.includes('bloque') ? analystAnswer(`R${count}`) : consolidated;
  };
  const failure = await askAnalyst('Analiza', fragments, null, { run, profile: 'perfil', budget: 1000, checkpoint: checkpoints.scope('analyst', 'p1') })
    .catch((error) => error);
  assert.equal(failure.code, 'task_cancelled');
  assert.deepEqual(failure.resumable, { done: 2, total: 4 });
});

test('Test Designer reutiliza los bloques y grupos de cobertura ya generados', async (t) => {
  const { checkpoints, directory } = await store(t);
  const profile = '## FORMATO OBLIGATORIO\n\n| CDP | Nombre |\n|---|---|\n';
  const calls = [];
  let failAt = 2;
  const answers = {
    1: { respuesta: 'B1', casos: [{ CDP: 'CDP-1', Nombre: 'Uno' }] },
    2: { respuesta: 'B2', casos: [{ CDP: 'CDP-2', Nombre: 'Dos' }] },
    3: { respuesta: 'Extra', casos: [{ CDP: 'CDP-3', Nombre: 'Cubre REQ-5' }], trazabilidad: [{ requerimiento: 'REQ-5', casos: 'CDP-3' }] },
  };
  const run = async (_profile, instructions) => {
    const key = /bloque 2 de 2/.test(instructions) ? 2 : /COMPLETADO/.test(instructions) ? 3 : 1;
    calls.push(key);
    if (key === failAt) throw Object.assign(new Error('Copilot no devolvió una respuesta.'), { status: 502 });
    return JSON.stringify(answers[key]);
  };
  const analyst = { requerimientos: [{ id: 'REQ-5', descripcion: 'Regla' }] };
  const options = { run, profile, budget: 1000, checkpoint: checkpoints.scope('designer', 'p1') };
  const designerFragments = [fragment('P1', 'x'.repeat(900)), fragment('P2', 'y'.repeat(900))];
  const failure = await askDesigner('Diseña', designerFragments, analyst, null, options).catch((error) => error);
  assert.deepEqual(calls, [1, 2]);
  assert.equal(failure.resumable.done, 1);

  calls.length = 0;
  failAt = 0;
  const result = await askDesigner('Diseña', designerFragments, analyst, null, options);
  assert.deepEqual(calls, [2, 3], 'el bloque 1 se reutiliza');
  assert.deepEqual(result.casos.map((item) => item.CDP), ['CDP-1', 'CDP-2', 'CDP-3']);
  assert.deepEqual(await readdir(directory), []);
});

test('descarta avances viejos al iniciar', async (t) => {
  const { checkpoints, directory } = await store(t);
  const handle = await checkpoints.open('analyst', null, { a: 1 });
  await handle.set('block:0', { ok: true });
  assert.equal((await checkpoints.open('analyst', null, { a: 1 })).get('block:0').ok, true);
  assert.equal((await checkpoints.open('analyst', null, { a: 2 })).get('block:0'), undefined);
  assert.equal((await readdir(directory)).length, 1);
  await handle.clear();
  assert.deepEqual(await readdir(directory), []);
});
