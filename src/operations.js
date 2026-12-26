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
