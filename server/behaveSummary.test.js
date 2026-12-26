import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readRunFailures, summarizeBehaveOutput, verifyBehaveRun } from './behaveSummary.js';

test('extrae el paso y el error que Behave guardó para la ejecución actual y descarta resultados antiguos', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'behave-failures-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'WEB'));
  const file = path.join(root, 'WEB', 'json.pretty.output');
  await writeFile(file, JSON.stringify([{ elements: [{ name: 'Buscar producto', steps: [
    { keyword: 'Given', name: 'Usuario ingresa', result: { status: 'failed', error_message: 'Traceback (most recent call last):\n  File "x.py"\nValueError: La fila no coincide\n' } },
    { keyword: 'When', name: 'Usuario busca' },
  ] }, { name: 'Correcto', steps: [{ keyword: 'Given', name: 'ok', result: { status: 'passed' } }] }] }]));
  const failures = await readRunFailures(root, Date.now() - 1000);
  assert.deepEqual(failures, [{ scenario: 'Buscar producto', step: 'Given Usuario ingresa', error: 'ValueError: La fila no coincide' }]);
  const old = new Date(Date.now() - 3600000);
  await utimes(file, old, old);
  assert.deepEqual(await readRunFailures(root, Date.now() - 1000), []);
  assert.deepEqual(await readRunFailures(path.join(root, 'inexistente'), 0), []);
});

const output = (scenarios, steps) => `Feature: Flujo\n${scenarios}\n${steps}\nTook 0m1.000s\n`;

test('lee el último resumen de Behave, incluso con pasos sin definición', () => {
  const summary = summarizeBehaveOutput(output('3 scenarios passed, 1 failed, 2 skipped, 1 untested', '12 steps passed, 1 failed, 4 skipped, 3 undefined, 2 untested'));
  assert.deepEqual(summary.scenarios, { passed: 3, failed: 1, skipped: 2, undefined: 0, untested: 1 });
  assert.deepEqual(summary.steps, { passed: 12, failed: 1, skipped: 4, undefined: 3, untested: 2 });
  assert.equal(summarizeBehaveOutput('sin resumen'), null);
  assert.equal(summarizeBehaveOutput(undefined), null);
});

test('solo aprueba cuando pasan exactamente los casos esperados sin omitidos ni pasos sin definir', () => {
  const clean = output('2 scenarios passed, 0 failed, 0 skipped', '8 steps passed, 0 failed, 0 skipped, 0 undefined');
  assert.equal(verifyBehaveRun({ output: clean, exitCode: 0, signal: null }, 2).status, 'aprobado');
  assert.equal(verifyBehaveRun({ output: clean, exitCode: 0, signal: null }, 3).status, 'incompleto');
  assert.equal(verifyBehaveRun({ output: clean, exitCode: 1, signal: null }, 2).status, 'fallido');
  const undefinedSteps = output('0 scenarios passed, 0 failed, 3 skipped, 1 untested', '0 steps passed, 0 failed, 15 skipped, 3 undefined, 2 untested');
  assert.equal(verifyBehaveRun({ output: undefinedSteps, exitCode: 0, signal: null }, 2).status, 'fallido');
  assert.equal(verifyBehaveRun({ output: 'Proceso terminado', exitCode: 0, signal: null }, 1).status, 'sin_resumen');
});
