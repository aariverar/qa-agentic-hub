import test from 'node:test';
import assert from 'node:assert/strict';
import { agentPresence, agentStatus, summarizeRuns } from './operations.js';

test('resume ejecuciones y calcula el promedio solo con duraciones terminadas', () => {
  const runs = [
    { status: 'completed', durationMs: 2000, review: 'approved' },
    { status: 'completed', durationMs: 4000, review: 'pending' },
    { status: 'failed', durationMs: 6000, review: null },
    { status: 'working', durationMs: null, review: null },
    { status: 'interrupted', durationMs: null, review: null },
    { status: 'completed', durationMs: 8000, review: 'rejected' },
    { status: 'cancelled', durationMs: 1000, review: null },
  ];
  assert.deepEqual(summarizeRuns(runs), {
    started: 7, completed: 3, failed: 1, working: 1, interrupted: 1, cancelled: 1,
    averageMs: 5000, approved: 1, rejected: 1, pending: 1,
  });
  assert.equal(summarizeRuns([]).averageMs, null);
});

test('el estado distingue disponibilidad, fallos y aprobación pendiente', () => {
  assert.equal(agentStatus(false, null, []), 'No conectado');
  assert.equal(agentStatus(true, null, []), 'Disponible');
  assert.equal(agentStatus(true, null, [], false), 'No disponible');
  assert.equal(agentStatus(true, { status: 'working' }, []), 'Trabajando');
  assert.equal(agentStatus(true, null, [{ status: 'failed' }]), 'Bloqueado');
  assert.equal(agentStatus(true, null, [{ status: 'interrupted' }]), 'Bloqueado');
  assert.equal(agentStatus(true, { status: 'failed', startedAt: 2000 }, [{ status: 'completed', startedAt: new Date(1000).toISOString() }]), 'Bloqueado');
  assert.equal(agentStatus(true, { status: 'failed', startedAt: 1000 }, [{ status: 'completed', startedAt: new Date(2000).toISOString() }]), 'Disponible');
  assert.equal(agentStatus(true, null, [{ status: 'completed', review: 'pending' }]), 'Esperando aprobación');
  assert.equal(agentStatus(true, null, [{ status: 'completed', review: 'approved' }]), 'Disponible');
  assert.equal(agentStatus(true, null, [{ status: 'completed', review: 'pending' }, { status: 'working' }]), 'Trabajando');
});

test('el estado visual prioriza trabajar sobre estar activo y distingue los agentes sin conexión', () => {
  assert.equal(agentPresence(true, true), 'working');
  assert.equal(agentPresence(false, true), 'working');
  assert.equal(agentPresence(true, false), 'online');
  assert.equal(agentPresence(false, false), 'offline');
});
