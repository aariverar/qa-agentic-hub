import test from 'node:test';
import assert from 'node:assert/strict';
import { activityReducer, initialActivity } from './activity.js';

test('registra la solicitud, el resultado y la entrega usada por Test Designer', () => {
  const received = { question: 'Diseñar pruebas', documents: ['requisitos.txt'], analystInput: true };
  const started = activityReducer(initialActivity, { type: 'start', agent: 'designer', received });
  assert.deepEqual(started.meeting.participants, ['designer']);
  assert.equal(started.records.designer.status, 'working');
  assert.deepEqual(started.records.designer.received, received);

  const delivered = { answer: 'Casos generados', report: true, usedAnalystInput: true };
  const completed = activityReducer(started, { type: 'success', agent: 'designer', usedAnalystInput: true, delivered });
  assert.deepEqual(completed.meeting.participants, ['designer', 'analyst']);
  assert.equal(completed.records.designer.status, 'completed');
  assert.deepEqual(completed.records.designer.delivered, delivered);
});

test('un fallo no muestra una entrega ni incorpora al agente de origen', () => {
  const started = activityReducer(initialActivity, {
    type: 'start', agent: 'designer', received: { question: 'Consulta', analystInput: true },
  });
  const failed = activityReducer(started, { type: 'failure', agent: 'designer', error: 'Error de consulta' });
  assert.equal(failed.records.designer.status, 'failed');
  assert.equal(failed.records.designer.delivered, null);
  assert.deepEqual(failed.meeting.participants, ['designer']);
});

test('salir del perfil cierra la reunión sin perder el estado ni reabrirla al terminar', () => {
  const started = activityReducer(initialActivity, {
    type: 'start', agent: 'designer', received: { question: 'Consulta', analystInput: true },
  });
  const left = activityReducer(started, { type: 'select', agent: 'manager' });
  const completed = activityReducer(left, {
    type: 'success', agent: 'designer', usedAnalystInput: true, delivered: { answer: 'Resultado', report: true },
  });
  assert.equal(completed.meeting, null);
  assert.equal(completed.records.designer.status, 'completed');
  assert.equal(activityReducer(completed, { type: 'select', agent: 'designer' }).meeting, null);
});

test('limpiar un chat conserva la actividad de los demás agentes', () => {
  const analyst = activityReducer(initialActivity, {
    type: 'start', agent: 'analyst', received: { question: 'Analizar' },
  });
  const chat = activityReducer(analyst, {
    type: 'start', agent: 'intelligence', received: { question: 'Hola', historyCount: 0 },
  });
  const cleared = activityReducer(chat, { type: 'clearAgent', agent: 'intelligence' });
  assert.equal(cleared.records.intelligence, undefined);
  assert.equal(cleared.records.analyst.status, 'working');
  assert.equal(cleared.meeting, null);
});
