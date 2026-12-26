import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedActions, isFinalState, runLifecycle } from './lifecycle.js';

test('deriva el estado del ciclo de vida de una ejecución guardada, incluida la aprobación', () => {
  assert.equal(runLifecycle({ status: 'working' }), 'running');
  assert.equal(runLifecycle({ status: 'completed', review: 'pending' }), 'awaiting_approval');
  assert.equal(runLifecycle({ status: 'completed', review: 'approved' }), 'approved');
  assert.equal(runLifecycle({ status: 'completed', review: 'rejected' }), 'rejected');
  assert.equal(runLifecycle({ status: 'completed', review: null }), 'completed');
  assert.deepEqual(['failed', 'cancelled', 'interrupted'].map((status) => runLifecycle({ status })), ['failed', 'cancelled', 'interrupted']);
});

test('solo permite acciones coherentes con el estado y con los controles del agente', () => {
  assert.deepEqual(allowedActions('running'), { pause: true, resume: false, cancel: true });
  assert.deepEqual(allowedActions('paused'), { pause: false, resume: true, cancel: true });
  assert.deepEqual(allowedActions('cancelling'), { pause: false, resume: false, cancel: false });
  assert.deepEqual(allowedActions('running', { pause: false, cancel: false }), { pause: false, resume: false, cancel: false });
  assert.equal(isFinalState('cancelled') && !isFinalState('paused'), true);
});
