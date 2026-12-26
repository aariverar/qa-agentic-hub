// Ciclo de vida común de las tareas de los agentes, compartido por el servidor y la interfaz.
//
// Una tarea en ejecución pasa por: running → (pausing → paused → running)* → completed | failed | cancelled.
// Las entregas de análisis y diseño siguen después con la aprobación humana: awaiting_approval → approved | rejected.

export const lifecycleLabels = {
  running: 'En ejecución',
  pausing: 'Pausando…',
  paused: 'En pausa',
  cancelling: 'Cancelando…',
  completed: 'Completada',
  awaiting_approval: 'Esperando aprobación',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  failed: 'Fallida',
  cancelled: 'Cancelada',
  interrupted: 'Interrumpida',
};

// Estado de una ejecución guardada en el historial (activity.json).
export function runLifecycle(run) {
  switch (run?.status) {
    case 'working': return 'running';
    case 'failed': return 'failed';
    case 'cancelled': return 'cancelled';
    case 'interrupted': return 'interrupted';
    case 'completed':
      if (run.review === 'pending') return 'awaiting_approval';
      if (run.review === 'approved') return 'approved';
      if (run.review === 'rejected') return 'rejected';
      return 'completed';
    default: return 'completed';
  }
}

export const isFinalState = (state) => ['completed', 'failed', 'cancelled'].includes(state);

// Acciones que el usuario puede pedir en cada estado de una tarea viva.
export function allowedActions(state, controls = { pause: true, cancel: true }) {
  return {
    pause: Boolean(controls.pause) && state === 'running',
    resume: Boolean(controls.pause) && (state === 'paused' || state === 'pausing'),
    cancel: Boolean(controls.cancel) && ['running', 'pausing', 'paused'].includes(state),
  };
}
