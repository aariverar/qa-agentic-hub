import assert from 'node:assert/strict';
import test from 'node:test';
import { focusPose, followPose, overviewPose } from './cameraPoses.js';
import { metricsOf } from './textures.js';
import { presenceColors, themes } from './theme.js';

test('metricsOf resume las ejecuciones reales y no inventa datos sin resumen', () => {
  assert.deepEqual(metricsOf(null), []);
  const rows = metricsOf({ started: 5, completed: 3, failed: 1, approved: 2 });
  assert.deepEqual(rows.map((row) => [row.label, row.value]), [['Ejecuciones', 5], ['Completadas', 3], ['Fallidas', 1], ['Aprobadas', 2]]);
});

test('la vista general se aleja en pantallas angostas y la cenital queda sobre la oficina', () => {
  const wide = overviewPose(2, 40);
  const narrow = overviewPose(0.6, 40);
  assert.ok(narrow.position[1] > wide.position[1]);
  assert.deepEqual(wide.target, [0.8, 0.5, 3.25]);
  const top = overviewPose(2, 40, 'top');
  assert.ok(top.position[1] > wide.position[1]);
  assert.ok(Math.abs(top.position[2] - top.target[2]) < 3);
});

test('el enfoque de un agente apunta a su escritorio', () => {
  const pose = focusPose([-4, 0, 2]);
  assert.deepEqual(pose.target, [-4, 1.1, 1.7]);
  assert.ok(pose.position[1] > pose.target[1]);
});

test('el seguimiento encuadra el avatar y se aleja cuando hay varios separados', () => {
  assert.equal(followPose([]), null);
  const one = followPose([[2, 3]]);
  assert.deepEqual(one.target, [2, 1.3, 3]);
  const two = followPose([[-6, 0], [6, 0]]);
  assert.deepEqual(two.target, [0, 1.3, 0]);
  assert.ok(two.position[1] > one.position[1]);
});

test('el tema define los colores de presencia y los modos día y noche', () => {
  assert.deepEqual(Object.keys(presenceColors).sort(), ['offline', 'online', 'working']);
  assert.ok(themes.night.lampLights && !themes.day.lampLights);
});
