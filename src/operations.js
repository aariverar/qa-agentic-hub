export function summarizeRuns(runs) {
  const completed = runs.filter((run) => run.status === 'completed');
  const failed = runs.filter((run) => run.status === 'failed');
  const timed = [...completed, ...failed].filter((run) => Number.isFinite(run.durationMs));
  return {
    started: runs.length,
    completed: completed.length,
    failed: failed.length,
    interrupted: runs.filter((run) => run.status === 'interrupted').length,
    cancelled: runs.filter((run) => run.status === 'cancelled').length,
    working: runs.filter((run) => run.status === 'working').length,
    averageMs: timed.length ? timed.reduce((sum, run) => sum + run.durationMs, 0) / timed.length : null,
    approved: runs.filter((run) => run.review === 'approved').length,
    rejected: runs.filter((run) => run.review === 'rejected').length,
    pending: runs.filter((run) => run.review === 'pending').length,
  };
}

// Ejecuciones iniciadas por día en los últimos `days` días (el último elemento es hoy).
export function runsPerDay(runs, days = 14, now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const counts = Array(days).fill(0);
  for (const run of runs) {
    const time = Date.parse(run.startedAt);
    if (!Number.isFinite(time)) continue;
    const day = new Date(time);
    day.setHours(0, 0, 0, 0);
    const index = Math.round((day.getTime() - start.getTime()) / 86400000);
    if (index >= 0 && index < days) counts[index] += 1;
  }
  return counts;
}

// Completadas sobre las que terminaron (completadas + fallidas); null si todavía no terminó ninguna.
export function successRate(summary) {
  const finished = summary.completed + summary.failed;
  return finished ? summary.completed / finished : null;
}

export function agentStatus(connected, liveRecord, runs, trackingReady = true) {
  if (liveRecord?.status === 'working' || runs.some((run) => run.status === 'working')) return 'Trabajando';
  const latest = runs[runs.length - 1];
  if ((liveRecord?.status === 'failed' && (!latest || liveRecord.startedAt >= Date.parse(latest.startedAt)))
    || latest?.status === 'failed' || latest?.status === 'interrupted') return 'Bloqueado';
  if (latest?.review === 'pending') return 'Esperando aprobación';
  if (!connected) return 'No conectado';
  return trackingReady ? 'Disponible' : 'No disponible';
}

// Estado visual de un agente: trabajando (azul), activo (verde) o sin conexión (gris).
export function agentPresence(connected, working) {
  if (working) return 'working';
  return connected ? 'online' : 'offline';
}

export const presenceLabels = { working: 'Trabajando', online: 'Activo', offline: 'Sin conexión' };

export const taskNames = {
  analyst: 'Análisis de requerimientos y riesgos',
  designer: 'Diseño de pruebas',
  automation: 'Preparación de automatización WEB',
  executor: 'Ejecución de pruebas WEB',
  intelligence: 'Consulta conversacional',
};
