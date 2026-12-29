import React, { useEffect, useId, useRef, useState } from 'react';
import { agents } from './agents.js';
import { runsPerDay, successRate, summarizeRuns, taskNames } from './operations.js';

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Cuenta desde el valor anterior hasta el nuevo con una curva suave; sin animación si la persona la desactivó.
function useCountUp(target, duration = 800) {
  const [shown, setShown] = useState(reduceMotion() ? target : 0);
  const from = useRef(0);
  useEffect(() => {
    if (!Number.isFinite(target)) return undefined;
    if (reduceMotion()) { setShown(target); return undefined; }
    const start = performance.now();
    const origin = from.current;
    let frame;
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      setShown(origin + (target - origin) * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
      else from.current = target;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return shown;
}

const icons = {
  play: 'M8 5v14l11-7z',
  check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-.75 3v5.4l4 2.4.75-1.2-3.25-1.9V7z',
  hourglass: 'M6 2v6l4 4-4 4v6h12v-6l-4-4 4-4V2zm10 14.5V20H8v-3.5l4-4z',
};

function Icon({ name }) {
  return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d={icons[name]} fill="currentColor" fillRule="evenodd" /></svg>;
}

function Sparkline({ values }) {
  const id = useId();
  const width = 120;
  const height = 34;
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => [(index / Math.max(1, values.length - 1)) * width, height - 3 - (value / max) * (height - 8)]);
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const [lastX, lastY] = points.at(-1);
  return <svg className="kpi__spark" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Ejecuciones por día en los últimos ${values.length} días`} preserveAspectRatio="none">
    <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".38" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
    <path d={`${line} L${width} ${height} L0 ${height} Z`} fill={`url(#${id})`} />
    <path d={line} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx={lastX} cy={lastY} r="2.6" fill="currentColor" />
  </svg>;
}

function Ring({ value }) {
  const radius = 26;
  const length = 2 * Math.PI * radius;
  return <svg className="kpi__ring" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r={radius} fill="none" stroke="rgba(255,255,255,.09)" strokeWidth="7" />
    <circle cx="32" cy="32" r={radius} fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" transform="rotate(-90 32 32)"
      strokeDasharray={length} strokeDashoffset={length * (1 - (value ?? 0))} />
  </svg>;
}

function Kpi({ tone, icon, label, value, suffix = '', hint, delay = 0, children }) {
  const numeric = Number.isFinite(value);
  const counted = useCountUp(numeric ? value : NaN);
  return <article className={`kpi kpi--${tone}`} style={{ '--delay': `${delay}ms` }}>
    <header><span className="kpi__icon"><Icon name={icon} /></span><span className="kpi__label">{label}</span></header>
    <div className="kpi__body">
      <strong className="kpi__value">{numeric ? Math.round(counted) : value}{numeric && suffix}</strong>
      {children}
    </div>
    {hint && <small className="kpi__hint">{hint}</small>}
  </article>;
}

const seconds = (ms) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)} s`);

export function KpiGrid({ summary, runs }) {
  const rate = successRate(summary);
  const perDay = runsPerDay(runs);
  return <div className="kpi-grid">
    <Kpi tone="violet" icon="play" label="Iniciadas" value={summary.started} delay={0} hint={`${summary.working} en curso · últimos 14 días`}>
      <Sparkline values={perDay} />
    </Kpi>
    <Kpi tone="green" icon="check" label="Finalizadas con éxito" value={rate === null ? '—' : Math.round(rate * 100)} suffix="%" delay={70}
      hint={`${summary.completed} completadas · ${summary.failed} fallidas`}>
      <Ring value={rate} />
    </Kpi>
    <Kpi tone="blue" icon="clock" label="Tiempo promedio" value={seconds(summary.averageMs)} delay={140} hint="Completadas y fallidas" />
    <Kpi tone="amber" icon="hourglass" label="Pendientes de aprobación" value={summary.pending} delay={210} hint={`${summary.approved} aprobadas · ${summary.rejected} rechazadas`} />
  </div>;
}

export function StatusBar({ summary }) {
  const parts = [
    ['Completadas', summary.completed, 'green'], ['Fallidas', summary.failed, 'red'], ['En curso', summary.working, 'blue'],
    ['Interrumpidas o canceladas', summary.interrupted + summary.cancelled, 'gray'],
  ];
  const total = parts.reduce((sum, [, count]) => sum + count, 0);
  return <section className="status-bar" aria-label="Distribución de ejecuciones por estado">
    <div className="status-bar__track" role="img" aria-label={parts.map(([label, count]) => `${label}: ${count}`).join(', ')}>
      {total === 0 ? <i className="status-bar__empty" /> : parts.filter(([, count]) => count).map(([label, count, tone]) => (
        <i key={label} className={`status-bar__part status-bar__part--${tone}`} style={{ flexGrow: count }} title={`${label}: ${count}`} />
      ))}
    </div>
    <ul>{parts.map(([label, count, tone]) => <li key={label}><i className={`status-bar__dot status-bar__dot--${tone}`} />{label}<strong>{count}</strong></li>)}</ul>
  </section>;
}

export function AgentCards({ runs }) {
  return <div className="agent-kpis">
    {Object.keys(taskNames).map((id, index) => {
      const agent = agents.find((item) => item.id === id);
      const summary = summarizeRuns(runs.filter((run) => run.agent === id));
      const done = summary.completed + summary.failed;
      return <article className="agent-kpi" key={id} style={{ '--agent-color': agent?.color ?? '#a99aff', '--delay': `${index * 60}ms` }}>
        <header><span className="agent-kpi__avatar">{agent?.initials ?? id.slice(0, 2).toUpperCase()}</span><div><strong>{agent?.name ?? id}</strong><small>{taskNames[id]}</small></div></header>
        <div className="agent-kpi__numbers">
          <span><b>{summary.started}</b>iniciadas</span><span><b>{summary.completed}</b>completadas</span><span><b>{summary.failed}</b>fallidas</span>
        </div>
        <div className="agent-kpi__bar" role="img" aria-label={`${summary.completed} completadas y ${summary.failed} fallidas`}>
          {done === 0 ? <i className="agent-kpi__empty" /> : <><i className="agent-kpi__ok" style={{ flexGrow: summary.completed }} /><i className="agent-kpi__bad" style={{ flexGrow: summary.failed }} /></>}
        </div>
        <small>Promedio {seconds(summary.averageMs)}</small>
      </article>;
    })}
  </div>;
}
