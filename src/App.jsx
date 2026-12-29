import React, { Suspense, lazy, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
const OrgChart3D = lazy(() => import('./OrgChart3D.jsx'));
import { agents } from './agents.js';
import AgentWorkspace from './AgentWorkspace.jsx';
import IntelligenceChat from './IntelligenceChat.jsx';
import PromptHistory from './PromptHistory.jsx';
import ActivityPanel from './ActivityPanel.jsx';
import { activityReducer, initialActivity } from './activity.js';
import { getActingAs, request, setActingAs } from './api.js';
import { agentPresence, agentStatus, presenceLabels, summarizeRuns, taskNames } from './operations.js';
import ProjectBar from './ProjectBar.jsx';
import ProductivityDashboard from './ProductivityDashboard.jsx';
import AutomationWorkspace from './AutomationWorkspace.jsx';
import ExecutiveOverview from './ExecutiveOverview.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import AgentCatalog from './AgentCatalog.jsx';
import AuditPanel from './AuditPanel.jsx';
import TraceabilityPanel from './TraceabilityPanel.jsx';
import TeamPanel from './auth/TeamPanel.jsx';
import { SessionProvider, useCan, useSession } from './auth/session.js';
import tsoftIcon from './assets/tsoft-icon.png';

function Icon({ name }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5" /><path d="m3 16 9 5 9-5" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    arrow: <><path d="M7 17 17 7" /><path d="M7 7h10v10" /></>,
    shield: <><path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></>,
    rotate: <><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" /><path d="M3 3v5h5" /></>,
    expand: <><path d="M15 3h6v6" /><path d="M9 21H3v-6" /><path d="M21 3l-7 7" /><path d="m3 21 7-7" /></>,
    spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1.1 2.9L23 18l-2.9 1.1L19 22l-1.1-2.9L15 18l2.9-1.1L19 14Z" /></>,
  };
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="18"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
      width="18"
    >
      {paths[name]}
    </svg>
  );
}

function Sidebar({ selectedId, onSelect, visibleAgents, visibleCount, view, onViewChange, presence }) {
  const can = useCan();
  return (
    <aside className="sidebar">
      <div className="sidebar__heading">
        <span className="eyebrow">ESPACIO DE TRABAJO</span>
        <div className="workspace-switcher">
          <span className="workspace-switcher__icon"><Icon name="layers" /></span>
          <span><strong>QA Agentic Hub</strong><small>Workspace de calidad</small></span>
          <span className="workspace-switcher__dots">···</span>
        </div>
      </div>

      <nav className="main-nav" aria-label="Navegación principal">
        <button className={`nav-item ${view === 'hub' ? 'nav-item--active' : ''}`} onClick={() => onViewChange('hub')} type="button"><Icon name="users" />Neural Hub <span className="nav-item__count">{visibleCount}</span></button>
        <button className={`nav-item ${view === 'executive' ? 'nav-item--active' : ''}`} onClick={() => onViewChange('executive')} type="button"><Icon name="layers" />Mapa Hub</button>
        <button className={`nav-item ${view === 'indicators' ? 'nav-item--active' : ''}`} onClick={() => onViewChange('indicators')} type="button"><Icon name="grid" />Indicadores</button>
        {can('audit:read') && <button className={`nav-item ${view === 'audit' ? 'nav-item--active' : ''}`} onClick={() => onViewChange('audit')} type="button"><Icon name="shield" />Auditoría</button>}
        <button className={`nav-item ${view === 'trace' ? 'nav-item--active' : ''}`} onClick={() => onViewChange('trace')} type="button"><Icon name="layers" />Trazabilidad</button>
        {(can('project:members') || can('users:manage')) && <button className={`nav-item ${view === 'team' ? 'nav-item--active' : ''}`} onClick={() => onViewChange('team')} type="button"><Icon name="users" />Equipo</button>}
      </nav>

      <div className="team-heading">
        <span className="eyebrow">IA AGENTES QA</span>
        <button type="button" aria-label="Más opciones del equipo">···</button>
      </div>
      <div className="agent-list">
        {agents.filter((agent) => agent.id === 'manager' || visibleAgents[agent.id]).map((agent) => (
          <button
            className={`agent-list-item ${selectedId === agent.id ? 'agent-list-item--active' : ''}`}
            key={agent.id}
            title={`Estado: ${presenceLabels[presence[agent.id]]}`}
            onClick={() => onSelect(agent.id)}
            type="button"
          >
            <span className={`agent-list-item__dot agent-list-item__dot--${presence[agent.id]}`} aria-hidden="true" />
            <span>{agent.name}</span>
            {agent.id === 'manager' && <span className="agent-list-item__lead">Líder</span>}
          </button>
        ))}
      </div>

      <ul className="presence-legend" aria-label="Leyenda de estados">
        {['online', 'working', 'offline'].map((state) => <li key={state}><span className={`agent-list-item__dot agent-list-item__dot--${state} agent-list-item__dot--static`} aria-hidden="true" />{presenceLabels[state]}</li>)}
      </ul>

      <div className="sidebar__footer">
        <span className="avatar avatar--small">AR</span>
        <span><strong>Alex Rivera</strong><small>Administrador</small></span>
        <button aria-label="Opciones de perfil" type="button">···</button>
      </div>
    </aside>
  );
}

const detailsMinWidth = 320;
const detailsMaxWidth = 900;

function clampDetailsWidth(width) {
  const room = window.innerWidth - (window.innerWidth >= 1500 ? 260 + 600 : 244 + 500);
  return Math.round(Math.max(detailsMinWidth, Math.min(detailsMaxWidth, room, width)));
}

function PanelResizer({ panelRef, onResize, onReset }) {
  function start(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    const startX = event.clientX;
    const startWidth = panelRef.current.getBoundingClientRect().width;
    target.setPointerCapture(event.pointerId);
    document.body.classList.add('is-resizing');
    const move = (moveEvent) => onResize(startWidth + startX - moveEvent.clientX);
    const stop = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
      document.body.classList.remove('is-resizing');
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
  }

  function key(event) {
    const current = panelRef.current.getBoundingClientRect().width;
    const step = event.shiftKey ? 80 : 24;
    if (event.key === 'ArrowLeft') onResize(current + step);
    else if (event.key === 'ArrowRight') onResize(current - step);
    else if (event.key === 'Home') onReset();
    else return;
    event.preventDefault();
  }

  return <div className="panel-resizer" role="separator" aria-orientation="vertical" tabIndex={0}
    aria-label="Cambiar el ancho del perfil del agente. Flechas izquierda y derecha para ajustar, Inicio para restablecer."
    title="Arrastra para cambiar el ancho (doble clic para restablecer)"
    onPointerDown={start} onKeyDown={key} onDoubleClick={onReset} />;
}

function AgentDetails({
  agent, onSelect, onAnalystConnectedChange, onAnalystAnalyzingChange, onDesignerConnectedChange, onDesignerAnalyzingChange,
  onIntelligenceConnectedChange, onIntelligenceAnalyzingChange,
  token, onTokenChange, libraryVersion, onLibraryChange, onReview,
  analystAnalyzing, designerAnalyzing, intelligenceAnalyzing, visibleAgents, onToggleAgent,
  onAutomationBusyChange, onExecutorBusyChange, progressHandlers,
  onActivity, projectId, projectName, trackingReady, runs, projects, connected, activity,
  onWidthChange, onWidthReset, onDeleteProjects, chain, onChain, onChainConsumed,
}) {
  const confirm = useConfirm();
  const can = useCan();
  const [projectsBusy, setProjectsBusy] = useState(false);
  const [projectsMessage, setProjectsMessage] = useState('');
  async function deleteAllProjects() {
    setProjectsMessage('');
    const count = projects.length;
    if (!await confirm({
      title: 'Eliminar todos los proyectos', tone: 'danger', confirmLabel: 'Continuar',
      message: `Se eliminarán ${count} ${count === 1 ? 'proyecto' : 'proyectos'} del hub con su historial de ejecuciones, entregas y Excel de QA Analyst y Test Designer.`,
      details: ['Se conservan los features, pages, objects y datos Excel ya incorporados al framework de automatización.', 'Esta acción no se puede deshacer.'],
    })) return;
    if (!await confirm({
      title: 'Última confirmación', tone: 'danger', confirmLabel: 'Sí, eliminar todos',
      message: '¿Seguro que quieres eliminar definitivamente todos los proyectos del hub?',
    })) return;
    setProjectsBusy(true);
    try {
      const result = await onDeleteProjects();
      setProjectsMessage(`Se eliminaron ${result.projects} ${result.projects === 1 ? 'proyecto' : 'proyectos'}, ${result.runs} ejecuciones y ${result.reports} Excel del hub. El framework de automatización no se modificó.`);
    } catch (error) {
      setProjectsMessage(error.message);
    } finally {
      setProjectsBusy(false);
    }
  }
  const panelRef = useRef(null);
  const agentRuns = agent ? runs.filter((run) => run.agent === agent.id) : [];
  const latestRun = agentRuns[agentRuns.length - 1];
  const latestProject = latestRun?.projectId ? projects.find((project) => project.id === latestRun.projectId)?.name : 'Sin proyecto';
  return (
    <aside className={`details-panel${agent ? '' : ' details-panel--empty'}`} ref={panelRef}>
      <PanelResizer panelRef={panelRef} onResize={onWidthChange} onReset={onWidthReset} />
      {!agent ? (
        <div className="empty-selection">
          <span className="empty-selection__icon"><Icon name="spark" /></span>
          <strong>Explora el equipo</strong>
          <p>Selecciona un agente para ver sus opciones de interacción.</p>
        </div>
      ) : (
        <>
          <div className="details-panel__top">
            <span className="eyebrow">PERFIL DEL AGENTE</span>
          </div>
          <div className="profile">
            <span className="profile__avatar" style={{ '--agent-color': agent.color }}>{agent.initials}</span>
            <div className="profile__identity">
              <h2>{agent.name}</h2>
              <span>{agent.category}</span>
            </div>
          </div>
          <div className="detail-divider" />
          <div className="profile-status">
            <p><strong>Estado:</strong> {taskNames[agent.id] ? agentStatus(connected[agent.id], activity.records[agent.id], agentRuns, trackingReady) : 'No conectado'}</p>
            {latestRun && <p><strong>Última tarea:</strong> {taskNames[agent.id]} · {latestProject || 'Proyecto no encontrado'}</p>}
          </div>
        </>
      )}
      <div hidden={agent?.id !== 'analyst'}>
        <AgentWorkspace
          kind="analyst" token={token} onTokenChange={onTokenChange} onProgressChange={progressHandlers.analyst}
          onConnectedChange={onAnalystConnectedChange} onAnalyzingChange={onAnalystAnalyzingChange}
          libraryVersion={libraryVersion} onLibraryChange={onLibraryChange}
          otherAnalyzing={designerAnalyzing || intelligenceAnalyzing} onReview={onReview}
          onActivity={onActivity} onChain={onChain}
          projectId={projectId} projectName={projectName} trackingReady={trackingReady} runs={runs}
        />
      </div>
      <div hidden={agent?.id !== 'designer'}>
        <AgentWorkspace
          kind="designer" token={token} onTokenChange={onTokenChange} onProgressChange={progressHandlers.designer}
          onConnectedChange={onDesignerConnectedChange} onAnalyzingChange={onDesignerAnalyzingChange}
          libraryVersion={libraryVersion} onLibraryChange={onLibraryChange}
          otherAnalyzing={analystAnalyzing || intelligenceAnalyzing} onReview={onReview}
          onActivity={onActivity} chain={chain} onChainConsumed={onChainConsumed}
          projectId={projectId} projectName={projectName} trackingReady={trackingReady} runs={runs}
        />
      </div>
      <div hidden={agent?.id !== 'intelligence'}>
        <IntelligenceChat
          token={token} onTokenChange={onTokenChange} onProgressChange={progressHandlers.intelligence}
          onConnectedChange={onIntelligenceConnectedChange} onAnalyzingChange={onIntelligenceAnalyzingChange}
          otherAnalyzing={analystAnalyzing || designerAnalyzing}
          onActivity={onActivity}
          projectId={projectId} projectName={projectName} trackingReady={trackingReady}
        />
      </div>
      <div hidden={agent?.id !== 'automation'}>
        <AutomationWorkspace kind="automation" token={token} projectId={projectId} projectName={projectName}
          runs={runs} onActivity={onActivity} onReview={onReview} onBusyChange={onAutomationBusyChange} onProgressChange={progressHandlers.automation} />
      </div>
      <div hidden={agent?.id !== 'executor'}>
        <AutomationWorkspace kind="executor" token={token} projectId={projectId} projectName={projectName}
          runs={runs} onActivity={onActivity} onReview={onReview} onBusyChange={onExecutorBusyChange} onProgressChange={progressHandlers.executor} />
      </div>
      {agent?.id === 'manager' && (
        <section className="manager-visibility" aria-label="Visibilidad de agentes">
          <strong>Agentes en la oficina</strong>
          <p>Mostrar u ocultar agentes en el menú y la vista 3D no afecta sus tareas ni documentos.</p>
          <div className="manager-visibility__list">
            {agents.filter((member) => member.id !== 'manager').map((member) => (
              <label className="manager-visibility__item" key={member.id}>
                <span>{member.name}</span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={`Mostrar ${member.name} en la oficina`}
                  checked={visibleAgents[member.id]}
                  onChange={() => onToggleAgent(member.id)}
                />
              </label>
            ))}
          </div>
          <small>El Quality Manager permanece en la oficina.</small>
          <AgentCatalog token={token} />
          <PromptHistory />
        </section>
      )}
      {agent && !['analyst', 'designer', 'intelligence', 'manager', 'automation', 'executor'].includes(agent.id) && (
        <div className="interaction-unavailable">
          <span className="interaction-unavailable__icon"><Icon name="spark" /></span>
          <strong>Interacción no disponible</strong>
          <p>Este agente aún no está conectado. Puedes consultar documentos con QA Analyst y Test Designer.</p>
          <button className="analyst-button analyst-button--secondary" onClick={() => onSelect('analyst')} type="button">
            Ir a QA Analyst
          </button>
        </div>
      )}

      {agent && (
        <details className="agent-about" key={agent.id}>
          <summary>Sobre este agente</summary>
          <p>{agent.description}</p>
          <ul>
            {agent.responsibilities.map((responsibility) => <li key={responsibility}>{responsibility}</li>)}
          </ul>
        </details>
      )}
      {agent?.id === 'manager' && (
        <section className="manager-projects" aria-label="Proyectos activos">
          <strong>Proyectos activos</strong>
          <p>
            {projects.length
              ? `${projects.length} ${projects.length === 1 ? 'proyecto creado' : 'proyectos creados'} en el hub.`
              : 'No hay proyectos creados en el hub.'}
            {' '}Eliminarlos borra su historial, entregas y Excel de análisis; no toca los features, pages, objects ni datos Excel del framework de automatización.
          </p>
          <button className="analyst-button analyst-button--danger" disabled={!projects.length || projectsBusy || !onDeleteProjects || !can('project:delete')}
            onClick={deleteAllProjects} type="button">
            {projectsBusy ? 'Eliminando…' : 'Eliminar todos los proyectos'}
          </button>
          {!can('project:delete') && <small>Solo un administrador puede eliminar todos los proyectos.</small>}
          {projectsMessage && <small role="status">{projectsMessage}</small>}
        </section>
      )}
    </aside>
  );
}

// Con la versión instalable el navegador se abre en /#acceso=<código>: se guarda en la sesión y se borra de la dirección.
function initialToken() {
  try {
    const match = /(?:^|[#&])acceso=([^&]+)/.exec(window.location.hash);
    if (match) {
      sessionStorage.setItem('office-analyst-access', decodeURIComponent(match[1]));
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  } catch { /* sin almacenamiento, la persona escribe el código a mano */ }
  return sessionStorage.getItem('office-analyst-access') || '';
}

export default function App() {
  const [selectedId, setSelectedId] = useState('manager');
  const [view, setView] = useState('hub');
  const [detailsWidth, setDetailsWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('office-details-width'));
      return Number.isFinite(saved) && saved >= detailsMinWidth ? Math.min(saved, detailsMaxWidth) : null;
    } catch { return null; }
  });
  const [fullscreen, setFullscreen] = useState(false);
  const [analystConnected, setAnalystConnected] = useState(false);
  const [analystAnalyzing, setAnalystAnalyzing] = useState(false);
  const [designerConnected, setDesignerConnected] = useState(false);
  const [designerAnalyzing, setDesignerAnalyzing] = useState(false);
  const [intelligenceConnected, setIntelligenceConnected] = useState(false);
  const [intelligenceAnalyzing, setIntelligenceAnalyzing] = useState(false);
  const [automationBusy, setAutomationBusy] = useState(false);
  const [executorBusy, setExecutorBusy] = useState(false);
  const [activity, dispatchActivity] = useReducer(activityReducer, initialActivity);
  const [operations, setOperations] = useState(null);
  const [operationsError, setOperationsError] = useState('');
  const [projectError, setProjectError] = useState('');
  const [operationsVersion, setOperationsVersion] = useState(0);
  const [projectId, setProjectId] = useState(() => sessionStorage.getItem('office-project-id') || null);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [token, setToken] = useState(initialToken);
  const [actingAs, setActingAsState] = useState(() => getActingAs());
  const { me, failure: sessionFailure } = useSession(token, actingAs);
  const sessionValue = useMemo(() => ({ me }), [me]);
  const [visibleAgents, setVisibleAgents] = useState(() => Object.fromEntries(
    agents.filter((agent) => agent.id !== 'manager').map((agent) => [agent.id, true]),
  ));
  const selectedAgent = agents.find((agent) => agent.id === selectedId);
  const visibleCount = 1 + Object.values(visibleAgents).filter(Boolean).length;
  const projects = operations?.projects || [];
  const runs = operations?.runs || [];
  const projectName = projectId ? projects.find((project) => project.id === projectId)?.name || 'Proyecto no encontrado' : 'Sin proyecto';
  const projectValid = !projectId || projects.some((project) => project.id === projectId);
  const connected = { analyst: analystConnected, designer: designerConnected, intelligence: intelligenceConnected, automation: Boolean(token), executor: Boolean(token) };
  const trackingReady = Boolean(token && operations && !operationsError && projectValid);
  const working = { analyst: analystAnalyzing, designer: designerAnalyzing, intelligence: intelligenceAnalyzing, automation: automationBusy, executor: executorBusy };
  const presence = Object.fromEntries(agents.map((agent) => [agent.id, agentPresence(Boolean(connected[agent.id]), Boolean(working[agent.id] || activity.records[agent.id]?.status === 'working'))]));
  const [agentProgress, setAgentProgress] = useState({});
  const anyBusy = analystAnalyzing || designerAnalyzing || intelligenceAnalyzing || automationBusy || executorBusy;
  const progressHandlers = useMemo(() => Object.fromEntries(agents.map((agent) => [agent.id, (value) => {
    setAgentProgress((current) => {
      const previous = current[agent.id];
      if (!value && !previous) return current;
      if (value && previous && previous.percent === value.percent && previous.label === value.label) return current;
      const next = { ...current };
      if (value) next[agent.id] = value; else delete next[agent.id];
      return next;
    });
  }])), []);
  const projectRuns = useMemo(() => runs.filter((run) => (projectId ? run.projectId === projectId : true)), [runs, projectId]);
  const officeMetrics = useMemo(() => ({ projectName, summary: operations ? summarizeRuns(projectRuns) : null }), [operations, projectRuns, projectName]);

  useEffect(() => {
    if (!token) {
      setOperations(null);
      setOperationsError('');
      return undefined;
    }
    let active = true;
    let latestRequest = 0;
    async function load() {
      const current = ++latestRequest;
      try {
        const response = await request('/api/activity', token);
        const data = await response.json();
        if (!Array.isArray(data.projects) || !Array.isArray(data.runs)) throw new Error('El historial tiene un formato inválido.');
        if (active && current === latestRequest) {
          setOperations(data);
          setOperationsError('');
        }
      } catch (error) {
        if (active && current === latestRequest) setOperationsError(error.message);
      }
    }
    load();
    const interval = setInterval(load, 5000);
    return () => { active = false; clearInterval(interval); };
  }, [token, operationsVersion]);

  const refreshOperations = useCallback(() => setOperationsVersion((version) => version + 1), []);
  const resizeDetails = useCallback((width) => setDetailsWidth(clampDetailsWidth(width)), []);
  const resetDetails = useCallback(() => setDetailsWidth(null), []);

  useEffect(() => {
    try {
      if (detailsWidth) localStorage.setItem('office-details-width', String(detailsWidth));
      else localStorage.removeItem('office-details-width');
    } catch { /* el ancho solo deja de recordarse */ }
  }, [detailsWidth]);

  useEffect(() => {
    if (!detailsWidth) return undefined;
    const fit = () => setDetailsWidth((current) => (current ? clampDetailsWidth(current) : current));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [detailsWidth !== null]);
  const handleActivity = useCallback((action) => {
    dispatchActivity(action);
    if (action.type === 'success' || action.type === 'failure') refreshOperations();
  }, [refreshOperations]);

  const changeActingAs = useCallback((id) => {
    setActingAs(id);
    setActingAsState(id || '');
    setOperationsVersion((version) => version + 1);
  }, []);

  // Si el usuario representado ya no existe o se desactivó, se vuelve a actuar como uno mismo.
  useEffect(() => {
    if (actingAs && sessionFailure?.status === 403) changeActingAs('');
  }, [actingAs, sessionFailure, changeActingAs]);

  const changeToken = useCallback((value) => {
    if (value) {
      sessionStorage.setItem('office-analyst-access', value);
    } else {
      const previous = sessionStorage.getItem('office-analyst-access');
      if (previous) request('/api/auth/logout', previous, { method: 'POST' }).catch(() => {});
      sessionStorage.removeItem('office-analyst-access');
      setActingAs('');
      setActingAsState('');
      dispatchActivity({ type: 'clear' });
      sessionStorage.removeItem('office-project-id');
      setProjectId(null);
      setProjectError('');
    }
    setToken(value);
  }, []);
  const refreshLibrary = useCallback(() => setLibraryVersion((value) => value + 1), []);

  // Red de agentes: QA Analyst entrega su análisis a Test Designer, que arranca solo (y se muestra su panel).
  const [chain, setChain] = useState(null);
  const startChain = useCallback((payload) => {
    setChain(payload);
    setSelectedId('designer');
    setView('hub');
    dispatchActivity({ type: 'select', agent: 'designer' });
  }, []);
  const consumeChain = useCallback(() => setChain(null), []);

  function selectAgent(id) {
    setSelectedId(id);
    if (id) setView('hub');
    dispatchActivity({ type: 'select', agent: id });
  }

  function changeView(nextView) {
    if (nextView !== 'hub') selectAgent(null);
    setView(nextView);
  }

  function changeProject(id) {
    if (id) sessionStorage.setItem('office-project-id', id);
    else sessionStorage.removeItem('office-project-id');
    setProjectId(id);
  }

  async function createProject(name) {
    setProjectError('');
    try {
      const response = await request('/api/projects', token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
      });
      const project = await response.json();
      setOperations((current) => ({ ...current, projects: [...current.projects, project] }));
      changeProject(project.id);
      refreshOperations();
      return true;
    } catch (error) {
      setProjectError(error.message);
      return false;
    }
  }

  async function deleteProjects() {
    const response = await request('/api/projects', token, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true, reconfirm: true }),
    });
    const result = await response.json();
    changeProject(null);
    setOperations((current) => (current ? { ...current, projects: [], runs: current.runs.filter((run) => !run.projectId) } : current));
    refreshOperations();
    return result;
  }

  function toggleAgent(id) {
    setVisibleAgents((current) => ({ ...current, [id]: !current[id] }));
  }

  function resetView() {
    selectAgent('manager');
    window.dispatchEvent(new CustomEvent('org-chart-reset'));
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.querySelector('.workspace')?.requestFullscreen?.();
      setFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setFullscreen(false);
    }
  }

  return (
    <SessionProvider value={sessionValue}>
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="TSOFT - QA Agentic Hub inicio">
          <img className="brand__mark" src={tsoftIcon} alt="" />
          <span><span className="brand__tsoft">TSOFT</span> <span className="brand__separator">-</span> QA Agentic Hub</span>
        </a>
        <div className="topbar__breadcrumb"><span>Workspace</span><span className="breadcrumb-separator">/</span><strong>{view === 'hub' ? 'Neural Hub' : view === 'executive' ? 'Mapa Hub' : view === 'audit' ? 'Auditoría' : view === 'trace' ? 'Trazabilidad' : view === 'team' ? 'Equipo' : 'Indicadores'}</strong></div>
        <div className="topbar__right">
          <span className="live-status"><i />Todos los sistemas activos</span>
          <span className="topbar__divider" />
          {me && <span className="session-chip" title={`${me.real.login} · ${me.real.roleLabel}`}>
            <b>{me.user.login}</b><small>{me.user.roleLabel}{me.acting ? ' · simulado' : ''}</small>
          </span>}
          <button className="avatar" type="button" aria-label={me ? `Perfil de ${me.user.login}` : 'Perfil de Alex Rivera'}>{me ? me.user.login.slice(0, 2).toUpperCase() : 'AR'}</button>
        </div>
      </header>
      {me?.acting && <div className="acting-banner" role="status">
        Estás actuando como <strong>{me.user.login}</strong> ({me.user.roleLabel}). Lo que hagas queda auditado a nombre de {me.real.login}.
        <button type="button" className="analyst-link" onClick={() => changeActingAs('')}>Dejar de actuar</button>
      </div>}

      <div className={`app-layout${view === 'executive' ? ' app-layout--executive' : ''}`} style={detailsWidth ? { '--details-width': `${detailsWidth}px` } : undefined}>
        <Sidebar selectedId={selectedId} onSelect={selectAgent} visibleAgents={visibleAgents} visibleCount={visibleCount} view={view} onViewChange={changeView} presence={presence} />
        <section className="workspace">
          <ProjectBar projects={projects} projectId={projectId} onChange={changeProject} onCreate={createProject} disabled={!operations || analystAnalyzing || designerAnalyzing || intelligenceAnalyzing || automationBusy || executorBusy} token={token} />
          {operationsError && <p className="analyst-error" role="alert">No se pudo gestionar la actividad: {operationsError}</p>}
          {projectError && <p className="analyst-error" role="alert">No se pudo crear el proyecto: {projectError}</p>}
          {operations && !projectValid && <p className="analyst-error" role="alert">El proyecto seleccionado ya no existe. Selecciona otro antes de continuar.</p>}
          {view === 'hub' ? <>
          <div className="workspace-heading">
            <div>
              <div className="workspace-heading__eyebrow"><span className="heading-dot" />ESTRUCTURA DEL EQUIPO</div>
              <h1>Distribución de los agentes</h1>
              <p>Una vista espacial de cómo trabaja el equipo de calidad.</p>
            </div>
            <div className="workspace-heading__actions">
              <button className="icon-button" onClick={resetView} title="Restablecer vista" type="button"><Icon name="rotate" /></button>
              <button className="icon-button" onClick={toggleFullscreen} title={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'} type="button"><Icon name="expand" /></button>
              <button className="share-button" type="button"><Icon name="arrow" />Compartir vista</button>
            </div>
          </div>

          <div className="visualization">
            <div className="visualization__meta">
              <span className="view-label"><span /> VISTA 3D</span>
              <span className="agent-total"><Icon name="users" />{visibleCount} {visibleCount === 1 ? 'agente' : 'agentes'}</span>
            </div>
            <div className="canvas-wrap">
              <div className="canvas-glow" />
              <div className="canvas-grid" />
              <Suspense fallback={<div className="office3d-loading" role="status"><span className="office3d-loading__spinner" aria-hidden="true" />Cargando la oficina 3D…</div>}>
                <OrgChart3D selectedId={selectedId} onSelect={selectAgent} analystConnected={analystConnected} analystAnalyzing={analystAnalyzing} designerConnected={designerConnected} designerAnalyzing={designerAnalyzing} intelligenceConnected={intelligenceConnected} intelligenceAnalyzing={intelligenceAnalyzing} visibleAgents={visibleAgents} meetingParticipants={activity.meeting?.participants || []} presence={presence} agentProgress={agentProgress} metrics={officeMetrics} />
              </Suspense>
              <div className="chart-caption"><span className="caption-line" />OFICINAS DEL EQUIPO</div>
              <div className="canvas-controls">
                <span className="mouse-icon"><i /></span>
                <span>Paseos simulados <b>·</b> Arrastra para orbitar <b>·</b> Scroll para zoom</span>
              </div>
            </div>
            <div className="visualization__footer">
              <div className="legend"><span className="legend__line" />Oficinas individuales y compartidas <span className="legend__node" />Áreas comunes</div>
              <span className="last-updated">Actualizado ahora</span>
            </div>
          </div>
          <ActivityPanel records={activity.records} meeting={activity.meeting} visibleAgents={visibleAgents} onSelect={selectAgent} runs={runs} projects={projects} connected={connected} trackingReady={trackingReady} progress={agentProgress} />
          </> : view === 'executive' ? <ExecutiveOverview /> : view === 'audit' ? <AuditPanel token={token} projects={projects} /> : view === 'trace' ? <TraceabilityPanel token={token} projectId={projectId} projectName={projectName} /> : view === 'team' ? <TeamPanel token={token} projects={projects} onChanged={refreshOperations} actingAs={actingAs} onActAs={changeActingAs} /> : <ProductivityDashboard data={operations} token={token} onChanged={refreshOperations} unavailable={Boolean(operationsError)} activeProjectId={projectId} activeName={projectName} />}
        </section>
        <AgentDetails
          agent={selectedAgent} onSelect={selectAgent}
          onAnalystConnectedChange={setAnalystConnected} onAnalystAnalyzingChange={setAnalystAnalyzing}
          onDesignerConnectedChange={setDesignerConnected} onDesignerAnalyzingChange={setDesignerAnalyzing}
          onIntelligenceConnectedChange={setIntelligenceConnected} onIntelligenceAnalyzingChange={setIntelligenceAnalyzing}
          onAutomationBusyChange={setAutomationBusy} onExecutorBusyChange={setExecutorBusy} progressHandlers={progressHandlers}
          token={token} onTokenChange={changeToken}
          onReview={() => changeView('indicators')}
          libraryVersion={libraryVersion} onLibraryChange={refreshLibrary}
          analystAnalyzing={analystAnalyzing} designerAnalyzing={designerAnalyzing} intelligenceAnalyzing={intelligenceAnalyzing}
          visibleAgents={visibleAgents} onToggleAgent={toggleAgent}
          onActivity={handleActivity} projectId={projectId} projectName={projectName} trackingReady={trackingReady}
          runs={runs} projects={projects} connected={connected} activity={activity}
          onWidthChange={resizeDetails} onWidthReset={resetDetails} onDeleteProjects={anyBusy ? null : deleteProjects}
          chain={chain} onChain={startChain} onChainConsumed={consumeChain}
        />
      </div>
    </main>
    </SessionProvider>
  );
}
