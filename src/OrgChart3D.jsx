import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, PerformanceMonitor } from '@react-three/drei';
import { ACESFilmicToneMapping, NoToneMapping } from 'three';
import { agents } from './agents.js';
import { conferenceSeats, makeDeskTransition, makeMeetingTransition, makeRoute, makeVisibilityRoute, makeVisibilityTransition, sampleAgentMotion, sampleMeetingTransition, sampleVisibilityTransition } from './officeMotion.js';
import Avatar from './office3d/Avatar.jsx';
import CameraRig from './office3d/CameraRig.jsx';
import { ThemeContext } from './office3d/context.js';
import Effects from './office3d/Effects.jsx';
import { Chair, Desk, PendantLamp } from './office3d/furniture.jsx';
import { Offices, RoomShell, SharedRooms } from './office3d/rooms.jsx';
import { presenceColors, qualityPresets, themes } from './office3d/theme.js';

const presenceText = { working: 'Trabajando', online: 'Activo', offline: 'Sin conexión' };
const taskHints = {
  analyst: 'Analizando requerimientos…', designer: 'Diseñando pruebas…', intelligence: 'Respondiendo…',
  automation: 'Preparando automatización…', executor: 'Ejecutando pruebas…',
};

// Anillo en el suelo que repite el color del estado y late cuando el agente está activo o trabajando.
function StatusHalo({ presence, emphasis }) {
  const ring = useRef();
  const outer = useRef();
  const color = presenceColors[presence];
  useFrame(({ clock }) => {
    const pulse = presence === 'offline' ? 0 : presence === 'working' ? Math.sin(clock.elapsedTime * 5) : Math.sin(clock.elapsedTime * 2.4);
    if (ring.current) ring.current.material.opacity = (presence === 'offline' ? 0.32 : 0.62) + pulse * 0.18 + (emphasis ? 0.15 : 0);
    if (outer.current) {
      const scale = 1 + (presence === 'offline' ? 0 : (pulse * 0.5 + 0.5) * 0.12);
      outer.current.scale.set(scale, scale, 1);
      outer.current.material.opacity = presence === 'offline' ? 0 : Math.max(0, 0.28 - (scale - 1) * 1.2);
    }
  });
  return (
    <group position={[0, 0.075, -0.35]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh ref={ring}>
        <ringGeometry args={[1.14, 1.26, 64]} />
        <meshBasicMaterial color={color} transparent opacity={0.6} toneMapped={false} />
      </mesh>
      <mesh ref={outer}>
        <ringGeometry args={[1.3, 1.36, 64]} />
        <meshBasicMaterial color={color} transparent opacity={0.25} toneMapped={false} />
      </mesh>
    </group>
  );
}

function StationCard({ agent, presence, progress, selected, hovered, meeting, visible, onSelect }) {
  const working = presence === 'working';
  const percent = Number.isFinite(progress?.percent) ? Math.round(progress.percent) : null;
  const task = progress?.label || taskHints[agent.id] || 'Trabajando…';
  return (
    <Html position={[0, 2.95, 0]} center distanceFactor={14} zIndexRange={[20, 0]}>
      <div
        className={`agent-card agent-card--${presence}${selected ? ' is-selected' : ''}${hovered ? ' is-hovered' : ''}${meeting ? ' agent-card--meeting' : ''}`}
        style={{ '--agent-color': agent.color, '--presence-color': presenceColors[presence] }}
      >
        <button
          aria-label={agent.name}
          className={`agent-label ${selected ? 'is-selected' : ''}${meeting ? ' agent-label--meeting' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            if (visible) onSelect(agent.id);
          }}
          disabled={!visible}
          title={agent.name}
          type="button"
        >
          {meeting ? agent.initials : agent.name}
        </button>
        {!meeting && (
          <span className="agent-card__status">
            <i className="agent-card__dot" aria-hidden="true" />
            {presenceText[presence]}{working && percent !== null ? ` · ${percent}%` : ''}
          </span>
        )}
        {!meeting && working && (
          <span className={`agent-card__bar${percent === null ? ' agent-card__bar--indeterminate' : ''}`} aria-hidden="true">
            <i style={percent === null ? undefined : { width: `${percent}%` }} />
          </span>
        )}
        {!meeting && working && <span className="agent-card__task" role="status">{task}</span>}
        {!meeting && (hovered || selected) && !working && <span className="agent-card__task">{agent.description}</span>}
      </div>
    </Html>
  );
}

function AgentStation({ agent, index, selectedId, hoveredId, onSelect, onHover, stayAtDesk, presence, progress, visible, inMeeting, waveToken, positions }) {
  const selected = selectedId === agent.id;
  const hovered = hoveredId === agent.id;
  const working = presence === 'working';
  const [x, , z] = agent.position;
  const actor = useRef();
  const walking = useRef({ standing: false, moving: false });
  const gamesRoute = useMemo(() => makeRoute(agent, 'games'), [agent]);
  const loungeRoute = useMemo(() => makeRoute(agent, 'lounge'), [agent]);
  const visibilityRoute = useMemo(() => makeVisibilityRoute(agent), [agent]);
  const target = !visible ? 'hidden' : inMeeting ? 'meeting' : 'desk';
  const [phase, setPhase] = useState('present');
  const phaseRef = useRef('present');
  const previousTarget = useRef('desk');
  const transition = useRef(null);
  const resumeOffset = useRef(0);

  useLayoutEffect(() => {
    if (previousTarget.current === target) return;
    const wasHidden = previousTarget.current === 'hidden';
    previousTarget.current = target;
    const position = actor.current
      ? [actor.current.position.x + x, actor.current.position.z + z]
      : visibilityRoute[0];
    const route = target === 'hidden'
      ? makeVisibilityTransition(visibilityRoute, position, false)
      : target === 'meeting'
        ? makeMeetingTransition(agent, index, position)
        : wasHidden
          ? makeVisibilityTransition(visibilityRoute, position, true)
          : makeDeskTransition(agent, position);
    transition.current = { route, elapsed: 0, target, visibilityAnimation: target === 'hidden' || wasHidden };
    phaseRef.current = target === 'hidden' ? 'exiting' : wasHidden ? 'entering' : 'present';
    setPhase(phaseRef.current);
  }, [agent, index, target, visibilityRoute, x, z]);

  useFrame(({ clock }, delta) => {
    let motion;
    if (transition.current) {
      transition.current.elapsed += Math.min(delta, 0.1);
      motion = transition.current.visibilityAnimation
        ? sampleVisibilityTransition(transition.current.route, transition.current.elapsed)
        : sampleMeetingTransition(transition.current.route, transition.current.elapsed);
      if (motion.done) {
        const destination = transition.current.target;
        transition.current = null;
        phaseRef.current = destination === 'hidden' ? 'hidden' : 'present';
        setPhase(phaseRef.current);
        if (destination !== 'hidden') {
          motion.standing = false;
          motion.angle = destination === 'meeting' ? conferenceSeats[index].angle : 0;
        }
        if (destination === 'desk') resumeOffset.current = clock.elapsedTime + index * 13;
      }
    } else if (phaseRef.current === 'hidden') {
      return;
    } else if (target === 'meeting') {
      const seat = conferenceSeats[index];
      motion = { x: seat.x, z: seat.z, angle: seat.angle, standing: false, moving: false };
    } else {
      motion = sampleAgentMotion(agent, index, clock.elapsedTime - resumeOffset.current, gamesRoute, loungeRoute, stayAtDesk || working);
    }
    walking.current.standing = motion.standing;
    walking.current.moving = motion.moving;
    positions.current[agent.id] = [motion.x, motion.z];
    if (actor.current) {
      actor.current.position.set(motion.x - x, 0, motion.z - z);
      actor.current.rotation.y = motion.angle;
    }
  });

  return (
    <group
      position={[x, 0, z]}
      onClick={(event) => {
        event.stopPropagation();
        if (visible) onSelect(agent.id);
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        if (!visible) return;
        document.body.style.cursor = 'pointer';
        onHover(agent.id);
      }}
      onPointerOut={() => {
        document.body.style.cursor = 'auto';
        onHover(null);
      }}
    >
      <mesh position={[0, 0.03, 0]} receiveShadow>
        <boxGeometry args={[2.72, 0.05, 2.6]} />
        <meshStandardMaterial
          color={selected || hovered ? '#b7bfff' : '#6a73c9'}
          emissive={agent.color}
          emissiveIntensity={selected ? 0.22 : hovered ? 0.14 : 0.02}
          transparent
          opacity={selected || hovered ? 0.7 : 0.38}
          roughness={0.95}
        />
      </mesh>
      <StatusHalo presence={presence} emphasis={selected || hovered} />
      <Desk agent={agent} working={working} online={presence !== 'offline'} />
      <Chair />
      <PendantLamp position={[0, 3.55, 0.1]} />
      <group ref={actor} position={[0, 0, -0.354]} visible={phase !== 'hidden'}>
        <Avatar agent={agent} index={index} walking={walking} phase={phase} working={working} waveToken={waveToken} />
        {phase !== 'hidden' && (
          <StationCard agent={agent} presence={presence} progress={progress} selected={selected} hovered={hovered}
            meeting={target === 'meeting'} visible={visible} onSelect={onSelect} />
        )}
      </group>
    </group>
  );
}

function Scene({ theme, quality, selectedId, onSelect, presence, progress, stayAtDeskMap, visibleAgents, meetingParticipants, metrics, team, cameraRequest, positions }) {
  const controls = useRef();
  const { gl } = useThree();
  const [hoveredId, setHoveredId] = useState(null);
  const [wave, setWave] = useState({});
  const preset = qualityPresets[quality];
  const agentsById = useMemo(() => Object.fromEntries(agents.map((agent) => [agent.id, agent])), []);

  useEffect(() => {
    gl.toneMapping = preset.effects ? NoToneMapping : ACESFilmicToneMapping;
    gl.toneMappingExposure = theme.exposure;
  }, [gl, preset.effects, theme.exposure]);

  useEffect(() => {
    if (selectedId && selectedId !== 'manager') setWave((current) => ({ ...current, [selectedId]: (current[selectedId] || 0) + 1 }));
  }, [selectedId]);

  return (
    <>
      <color attach="background" args={[theme.background]} />
      <ambientLight intensity={theme.ambient} />
      <hemisphereLight args={theme.hemisphere} />
      <directionalLight
        position={theme.sun.position}
        intensity={theme.sun.intensity}
        color={theme.sun.color}
        castShadow
        shadow-mapSize-width={preset.shadowMap}
        shadow-mapSize-height={preset.shadowMap}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={4}
        shadow-camera-left={-17}
        shadow-camera-right={17}
        shadow-camera-top={19}
        shadow-camera-bottom={-15}
        shadow-camera-near={1}
        shadow-camera-far={48}
      />
      <directionalLight position={theme.fill.position} intensity={theme.fill.intensity} color={theme.fill.color} />
      <RoomShell metrics={metrics} />
      <Offices />
      <SharedRooms team={team} />
      {agents.map((agent, index) => (
        <AgentStation
          key={agent.id}
          agent={agent}
          index={index}
          selectedId={selectedId}
          hoveredId={hoveredId}
          onSelect={onSelect}
          onHover={setHoveredId}
          stayAtDesk={Boolean(stayAtDeskMap[agent.id])}
          presence={presence[agent.id] || 'offline'}
          progress={progress[agent.id]}
          visible={agent.id === 'manager' || Boolean(visibleAgents[agent.id])}
          inMeeting={meetingParticipants.includes(agent.id)}
          waveToken={wave[agent.id] || 0}
          positions={positions}
        />
      ))}
      <ContactShadows position={[0, 0.05, 3.25]} opacity={0.22} scale={32} blur={2.4} far={10} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={theme === themes.day ? 2.4 : 0.9} color="#dfe4ff" position={[-6, 8, 6]} scale={[12, 6, 1]} />
        <Lightformer form="rect" intensity={theme === themes.day ? 1 : 1.1} color="#8f7dff" position={[9, 5, -6]} scale={[9, 4, 1]} />
        <Lightformer form="ring" intensity={1.2} color="#7fd4ff" position={[0, 9, 0]} rotation={[Math.PI / 2, 0, 0]} scale={8} />
      </Environment>
      <CameraRig controls={controls} request={cameraRequest} agentsById={agentsById} positions={positions} />
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={8}
        maxDistance={100}
        maxPolarAngle={Math.PI * 0.48}
      />
      {preset.effects && <Effects theme={theme} ao={preset.ao} />}
    </>
  );
}

function readSetting(key, fallback, allowed) {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function saveSetting(key, value) {
  try { localStorage.setItem(key, value); } catch { /* el almacenamiento puede estar bloqueado */ }
}

const qualityLabels = { auto: 'Auto', high: 'Alta', low: 'Baja' };

export default function OrgChart3D({
  selectedId, onSelect, analystConnected, analystAnalyzing, designerConnected, designerAnalyzing, intelligenceConnected, intelligenceAnalyzing,
  visibleAgents, meetingParticipants, presence = {}, agentProgress = {}, metrics = { projectName: '', summary: null },
}) {
  const [mode, setMode] = useState(() => readSetting('office-3d-mode', 'night', ['day', 'night']));
  const [quality, setQuality] = useState(() => readSetting('office-3d-quality', 'auto', ['auto', 'high', 'low']));
  const [autoQuality, setAutoQuality] = useState('high');
  const [cameraRequest, setCameraRequest] = useState(null);
  const [viewMode, setViewMode] = useState('iso');
  const previousSelection = useRef(selectedId);
  const livePositions = useRef({});
  const workingKey = agents.filter((agent) => presence[agent.id] === 'working' && (agent.id === 'manager' || visibleAgents[agent.id])).map((agent) => agent.id).join(',');
  const effective = quality === 'auto' ? autoQuality : quality;
  const theme = themes[mode];

  const stayAtDeskMap = {
    analyst: analystConnected || analystAnalyzing,
    designer: designerConnected || designerAnalyzing,
    intelligence: intelligenceConnected || intelligenceAnalyzing,
  };
  const team = useMemo(() => agents.filter((agent) => agent.id === 'manager' || visibleAgents[agent.id]).map((agent) => ({
    name: agent.name,
    presence: presence[agent.id] || 'offline',
    percent: Number.isFinite(agentProgress[agent.id]?.percent) ? Math.round(agentProgress[agent.id].percent) : null,
  })), [visibleAgents, presence, agentProgress]);

  useEffect(() => {
    if (previousSelection.current === selectedId) return;
    previousSelection.current = selectedId;
    if (selectedId && selectedId !== 'manager') {
      setCameraRequest({ kind: 'follow', ids: [selectedId], nonce: Date.now() });
      setViewMode('iso');
    } else if (selectedId === 'manager') {
      setCameraRequest({ kind: 'iso', nonce: Date.now() });
      setViewMode('iso');
    }
  }, [selectedId]);

  // La cámara acompaña a los avatares que están ejecutando; si la persona mueve la cámara, deja de seguir.
  useEffect(() => {
    if (!workingKey) return;
    setCameraRequest({ kind: 'follow', ids: workingKey.split(','), nonce: Date.now() });
    setViewMode('iso');
  }, [workingKey]);

  useEffect(() => {
    const reset = () => setCameraRequest({ kind: viewMode === 'top' ? 'top' : 'iso', nonce: Date.now() });
    window.addEventListener('org-chart-reset', reset);
    return () => window.removeEventListener('org-chart-reset', reset);
  }, [viewMode]);

  function changeMode() {
    const next = mode === 'day' ? 'night' : 'day';
    setMode(next);
    saveSetting('office-3d-mode', next);
  }

  function changeQuality() {
    const order = ['auto', 'high', 'low'];
    const next = order[(order.indexOf(quality) + 1) % order.length];
    setQuality(next);
    saveSetting('office-3d-quality', next);
  }

  function changeView(kind) {
    setViewMode(kind);
    setCameraRequest({ kind, nonce: Date.now() });
  }

  return (
    <>
      <Canvas
        camera={{ position: [0, 14, 16], fov: 40 }}
        dpr={qualityPresets[effective].dpr}
        gl={{ antialias: !qualityPresets[effective].effects, alpha: false, powerPreference: 'high-performance' }}
        shadows="soft"
        onPointerMissed={() => onSelect(null)}
      >
        <PerformanceMonitor onDecline={() => setAutoQuality('low')} flipflops={2} />
        <ThemeContext.Provider value={theme}>
          <Scene
            theme={theme}
            quality={effective}
            selectedId={selectedId}
            onSelect={onSelect}
            presence={presence}
            progress={agentProgress}
            stayAtDeskMap={stayAtDeskMap}
            visibleAgents={visibleAgents}
            meetingParticipants={meetingParticipants}
            metrics={metrics}
            team={team}
            cameraRequest={cameraRequest}
            positions={livePositions}
          />
        </ThemeContext.Provider>
      </Canvas>
      <div className="office3d-toolbar" role="toolbar" aria-label="Controles de la oficina 3D">
        <button type="button" className={viewMode === 'iso' ? 'is-active' : ''} onClick={() => changeView('iso')} aria-pressed={viewMode === 'iso'} title="Vista isométrica general">Isométrica</button>
        <button type="button" className={viewMode === 'top' ? 'is-active' : ''} onClick={() => changeView('top')} aria-pressed={viewMode === 'top'} title="Vista cenital">Cenital</button>
        <span className="office3d-toolbar__divider" aria-hidden="true" />
        <button type="button" onClick={changeMode} aria-pressed={mode === 'night'} title="Cambiar entre día y noche">{mode === 'day' ? '☀ Día' : '☾ Noche'}</button>
        <button type="button" onClick={changeQuality} title="Calidad gráfica: Auto ajusta según el rendimiento">Calidad: {qualityLabels[quality]}{quality === 'auto' ? ` (${qualityLabels[effective]})` : ''}</button>
      </div>
    </>
  );
}
