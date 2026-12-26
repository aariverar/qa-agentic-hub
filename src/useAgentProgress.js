import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from './api.js';
import { lifecycleLabels } from '../shared/lifecycle.js';

const creepLimit = 10;
const creepSeconds = 20;

// Avance de una tarea larga: el servidor informa la etapa real y, mientras una etapa dura, la barra avanza
// con suavidad (sin pasar de 97 %) para que se vea que el agente sigue trabajando.
export function estimateProgress(serverPercent, secondsSinceUpdate) {
  const creep = creepLimit * (1 - Math.exp(-Math.max(0, secondsSinceUpdate) / creepSeconds));
  return Math.min(97, serverPercent + creep);
}

export function useAgentProgress(token, onChange) {
  const [task, setTask] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const shown = useRef(0);
  const running = task?.status === 'running';
  const taskId = task?.id;

  const start = useCallback(() => {
    const id = crypto.randomUUID();
    const at = Date.now();
    shown.current = 0;
    setNow(at);
    setTask({ id, status: 'running', state: 'running', actions: {}, startedAt: at, percent: 0, label: 'Iniciando la tarea', updatedAt: at });
    return id;
  }, []);

  const finish = useCallback((ok) => {
    setTask((current) => (current ? { ...current, status: ok ? 'done' : 'failed', percent: ok ? 100 : current.percent } : current));
  }, []);

  // Pausar, reanudar o cancelar la tarea en el servidor (motor de agentes).
  const act = useCallback(async (action) => {
    if (!taskId) return;
    const response = await request(`/api/tasks/${taskId}/${action}`, token, { method: 'POST' });
    const value = await response.json();
    setTask((current) => (current && current.id === taskId ? { ...current, state: value.state, actions: value.actions } : current));
  }, [taskId, token]);

  useEffect(() => {
    if (!running) return undefined;
    let active = true;
    const poll = () => request(`/api/progress/${taskId}`, token).then((response) => response.json()).then((value) => {
      if (!active) return;
      setTask((current) => {
        if (!current || current.id !== taskId || current.status !== 'running') return current;
        const state = value.state === 'unknown' ? current.state : value.state;
        if (value.percent <= current.percent && value.label === current.label && state === current.state) return current;
        return { ...current, state, actions: value.actions ?? current.actions, percent: Math.max(current.percent, value.percent), label: value.label || current.label, updatedAt: Date.now() };
      });
    }).catch(() => {});
    const pollTimer = setInterval(poll, 1000);
    const tickTimer = setInterval(() => setNow(Date.now()), 500);
    return () => {
      active = false;
      clearInterval(pollTimer);
      clearInterval(tickTimer);
    };
  }, [running, taskId, token]);

  useEffect(() => {
    if (!task || task.status === 'running') return undefined;
    const timer = setTimeout(() => setTask(null), task.status === 'done' ? 2500 : 600);
    return () => clearTimeout(timer);
  }, [task]);

  const done = task?.status === 'done';
  // En pausa (o cancelando) la barra no avanza sola: solo refleja lo que informa el servidor.
  const frozen = ['pausing', 'paused', 'cancelling'].includes(task?.state);
  const target = !task ? 0 : done ? 100 : frozen ? task.percent : estimateProgress(task.percent, (now - task.updatedAt) / 1000);
  shown.current = task ? Math.max(shown.current, target) : 0;
  const view = task
    ? {
      visible: task.status !== 'failed',
      percent: Math.round(done ? 100 : shown.current),
      label: done ? 'Completado' : frozen ? lifecycleLabels[task.state] : task.label,
      elapsed: Math.max(0, Math.round((now - task.startedAt) / 1000)),
      status: task.status,
      state: task.state,
      actions: task.actions ?? {},
    }
    : { visible: false, percent: 0, label: '', elapsed: 0, status: 'idle', state: 'idle', actions: {} };

  // Comparte el avance con la oficina 3D para que cada agente muestre su barra.
  const { visible, percent, label } = view;
  useEffect(() => {
    onChange?.(visible ? { percent, label } : null);
  }, [onChange, visible, percent, label]);

  return { ...view, start, finish, act };
}
