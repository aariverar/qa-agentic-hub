import test from 'node:test';
import assert from 'node:assert/strict';
import { agentPresence, agentStatus, runsPerDay, successRate, summarizeRuns } from './operations.js';

test('agrupa las ejecuciones por día sin contar las que quedan fuera de la ventana y calcula la tasa de éxito', () => {
  const now = new Date(2026, 11, 27, 15, 0, 0).getTime();
  const at = (day, hour = 10) => new Date(2026, 11, day, hour, 0, 0).toISOString();
  const counts = runsPerDay([{ startedAt: at(27) }, { startedAt: at(27, 1) }, { startedAt: at(26) }, { startedAt: at(14) }, { startedAt: at(13) }, { startedAt: 'no es fecha' }], 14, now);
  assert.equal(counts.length, 14);
  assert.equal(counts[13], 2);
  assert.equal(counts[12], 1);
  assert.equal(counts[0], 1, 'el día 14 es el primero de la ventana');
  assert.equal(counts.reduce((sum, value) => sum + value, 0), 4);
  assert.equal(successRate({ completed: 3, failed: 1 }), 0.75);
  assert.equal(successRate({ completed: 0, failed: 0 }), null);
});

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
