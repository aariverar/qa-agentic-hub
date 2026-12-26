import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAutomationChanges } from './automationSummary.js';

test('agrupa los cambios de implementación y distingue pages de Objects', () => {
  const paths = [
    'src\\test\\features\\carrito.feature',
    'src\\test\\features\\steps\\carrito.py',
    'src\\test\\pages\\carrito.py',
    'src\\test\\pages\\Objects\\carrito.py',
  ];
  const changes = paths.map((ruta) => ({ tipo: 'texto', ruta }));
  changes.push({ tipo: 'excel', ruta: 'Data.xlsx' });
  const summary = summarizeAutomationChanges(changes);
  assert.deepEqual(summary.map((component) => component.changes.map((item) => item.ruta)),
    [...paths.map((ruta) => [ruta]), [], ['Data.xlsx']]);
});

test('incluye reparaciones de soporte y eliminaciones en el resumen', () => {
  const changes = [
    { tipo: 'eliminar', ruta: 'src\\test\\features\\steps\\carrito.py' },
    { tipo: 'texto', ruta: 'src\\test\\library\\util_web.py' },
  ];
  const summary = summarizeAutomationChanges(changes);
  assert.deepEqual(summary.find((item) => item.label === 'Steps').changes, [changes[0]]);
  assert.deepEqual(summary.find((item) => item.label === 'Soporte').changes, [changes[1]]);
});
