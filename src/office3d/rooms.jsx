import React, { useEffect, useMemo } from 'react';
import { Html, RoundedBox, useTexture } from '@react-three/drei';
import { CanvasTexture, SRGBColorSpace } from 'three';
import tsoftLogo from '../assets/logo-tsoft.webp';
import { conferenceSeats } from '../officeMotion.js';
import { useOfficeTheme } from './context.js';
import { Bookshelf, CanvasPanel, FloorLamp, MeetingChair, OfficePlant, PendantLamp, RoundTable } from './furniture.jsx';
import { roomColors } from './theme.js';
import { carpetTexture, drawMetricsBoard, drawTeamBoard, floorTexture, plasterTexture, skylineTexture } from './textures.js';

const tableTop = '#e6e8ff';
const darkMetal = '#1b1f4d';

function Walls({ boxes }) {
  const theme = useOfficeTheme();
  const plaster = useMemo(() => plasterTexture(theme.wall), [theme.wall]);
  return boxes.map((box, index) => (
    <mesh key={index} position={box.position} receiveShadow castShadow>
      <boxGeometry args={box.size} />
      <meshStandardMaterial color={theme.wall} map={plaster} roughness={0.7} metalness={0.05} />
    </mesh>
  ));
}

function DoorFrame({ position, rotation = [0, 0, 0] }) {
  const theme = useOfficeTheme();
  return (
    <group position={position} rotation={rotation}>
      {[-1.05, 1.05].map((x) => (
        <mesh key={x} position={[x, 1.05, 0]} castShadow>
          <boxGeometry args={[0.12, 2.1, 0.14]} />
          <meshStandardMaterial color={theme.metal} roughness={0.35} metalness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 2.08, 0]} castShadow>
        <boxGeometry args={[2.22, 0.12, 0.14]} />
        <meshStandardMaterial color={theme.metal} roughness={0.35} metalness={0.6} />
      </mesh>
      <mesh position={[0, 2.0, 0.01]}>
        <boxGeometry args={[2.0, 0.025, 0.05]} />
        <meshStandardMaterial color={theme.neon} emissive={theme.neon} emissiveIntensity={theme.neonIntensity} toneMapped={false} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 1.0, 0, 0]} rotation={[0, (side * Math.PI) / 2.5, 0]}>
          <mesh position={[-side * 0.42, 1.03, 0]}>
            <boxGeometry args={[0.84, 1.95, 0.04]} />
            <meshStandardMaterial color={theme.glass} transparent opacity={0.28} metalness={0.3} roughness={0.08} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function RoomShell({ metrics }) {
  const theme = useOfficeTheme();
  const floor = useMemo(() => floorTexture(theme.floor, 7, 5), [theme.floor]);
  const skyline = useMemo(() => skylineTexture({ sky: theme.sky, night: theme.skyline }), [theme.sky, theme.skyline]);
  const windows = [-9.6, -6.4, -3.2, 3.2, 6.4, 9.6];
  return (
    <group>
      <mesh position={[0, -0.19, -0.4]} receiveShadow>
        <boxGeometry args={[22.4, 0.38, 15.2]} />
        <meshStandardMaterial color={theme.slab} roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.004, -0.4]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[22.15, 14.95]} />
        <meshStandardMaterial map={floor} roughness={0.28} metalness={0.25} />
      </mesh>
      <Walls boxes={[
        { position: [0, 1.42, -8], size: [22.4, 2.85, 0.24] },
        { position: [-11.23, 1.42, -0.4], size: [0.24, 2.85, 15.2] },
        { position: [11.23, 1.42, -1.9], size: [0.24, 2.85, 12.2] },
        { position: [11.23, 1.42, 6.8], size: [0.24, 2.85, 0.8] },
      ]} />
      {[
        { position: [0, 0.1, -7.86], size: [22, 0.12, 0.06] },
        { position: [-11.09, 0.1, -0.4], size: [0.06, 0.12, 15] },
        { position: [11.09, 0.1, -1.9], size: [0.06, 0.12, 12] },
        { position: [0, 2.78, -7.86], size: [22, 0.05, 0.06] },
        { position: [-11.09, 2.78, -0.4], size: [0.06, 0.05, 15] },
        { position: [11.09, 2.78, -1.9], size: [0.06, 0.05, 12] },
      ].map((strip) => (
        <mesh key={strip.position.join()} position={strip.position}>
          <boxGeometry args={strip.size} />
          <meshStandardMaterial color={theme.baseboard} emissive={theme.baseboard} emissiveIntensity={theme.neonIntensity} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[12.3, -0.19, 5.3]} receiveShadow>
        <boxGeometry args={[2.4, 0.38, 2.2]} />
        <meshStandardMaterial color={theme.slab} roughness={0.8} />
      </mesh>
      <DoorFrame position={[11.23, 0, 5.3]} rotation={[0, Math.PI / 2, 0]} />
      <Html position={[11.23, 2.75, 5.3]} center distanceFactor={17}>
        <span className="room-sign room-sign--social">ENTRADA / SALIDA</span>
      </Html>
      {windows.map((x) => (
        <group key={x} position={[x, 1.57, -7.86]}>
          <mesh>
            <boxGeometry args={[2.65, 1.35, 0.045]} />
            <meshStandardMaterial color="#ffffff" map={skyline} emissive="#ffffff" emissiveMap={skyline} emissiveIntensity={theme.skyEmissive} roughness={0.3} />
          </mesh>
          {[-1.4, 1.4].map((dx) => (
            <mesh key={dx} position={[dx, 0, 0.03]}>
              <boxGeometry args={[0.08, 1.45, 0.08]} />
              <meshStandardMaterial color={theme.metal} roughness={0.35} metalness={0.6} />
            </mesh>
          ))}
          {[-0.7, 0.7].map((dy) => (
            <mesh key={dy} position={[0, dy, 0.03]}>
              <boxGeometry args={[2.85, 0.08, 0.08]} />
              <meshStandardMaterial color={theme.metal} roughness={0.35} metalness={0.6} />
            </mesh>
          ))}
          <mesh position={[0, 0, 0.03]}>
            <boxGeometry args={[0.05, 1.35, 0.06]} />
            <meshStandardMaterial color={theme.metal} roughness={0.35} metalness={0.6} />
          </mesh>
        </group>
      ))}
      <CanvasPanel size={[3.3, 1.45]} pixels={[1024, 450]} position={[0, 1.62, -7.82]} frame={theme.metal}
        deps={[metrics.projectName, metrics.summary]} draw={(context, width, height) => drawMetricsBoard(context, width, height, metrics)} />
    </group>
  );
}

function Office({ position, width, depth, color, entrance = 'front', doorway = 1.55, children }) {
  const theme = useOfficeTheme();
  const frontWidth = (width - doorway) / 2;
  const entranceZ = entrance === 'back' ? -depth / 2 : depth / 2;
  const carpet = useMemo(() => carpetTexture(color, Math.max(2, Math.round(width / 1.6))), [color, width]);
  const walls = [
    { position: [-width / 2, 0.9, 0], size: [0.09, 1.8, depth] },
    { position: [width / 2, 0.9, 0], size: [0.09, 1.8, depth] },
    { position: [0, 0.9, -entranceZ], size: [width, 1.8, 0.09] },
    { position: [-(width + doorway) / 4, 0.9, entranceZ], size: [frontWidth, 1.8, 0.09] },
    { position: [(width + doorway) / 4, 0.9, entranceZ], size: [frontWidth, 1.8, 0.09] },
  ];

  return (
    <group position={position}>
      <mesh position={[0, 0.02, 0]} receiveShadow>
        <boxGeometry args={[width - 0.1, 0.035, depth - 0.1]} />
        <meshStandardMaterial color="#ffffff" map={carpet} roughness={0.9} />
      </mesh>
      {walls.map((wall) => (
        <group key={wall.position.join(',')} position={wall.position}>
          <mesh>
            <boxGeometry args={wall.size} />
            <meshStandardMaterial color={theme.glass} transparent opacity={theme.glassOpacity} roughness={0.05} metalness={0.35} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.9, 0]}>
            <boxGeometry args={[wall.size[0] + 0.02, 0.05, wall.size[2] + 0.04]} />
            <meshStandardMaterial color={theme.rail} emissive={theme.rail} emissiveIntensity={0.35} roughness={0.4} metalness={0.2} />
          </mesh>
          <mesh position={[0, -0.9, 0]}>
            <boxGeometry args={[wall.size[0] + 0.02, 0.06, wall.size[2] + 0.04]} />
            <meshStandardMaterial color={theme.neon} emissive={theme.neon} emissiveIntensity={theme.neonIntensity} toneMapped={false} />
          </mesh>
        </group>
      ))}
      {children}
    </group>
  );
}

export function Offices() {
  return (
    <>
      <Office position={[0, 0, -5]} width={7.4} depth={5.8} color={roomColors.manager}>
        <OfficePlant position={[-2.9, 0.04, -2.2]} scale={1.1} tall variant={1} />
        <OfficePlant position={[2.95, 0.04, -2.3]} scale={0.9} variant={3} />
        <RoundTable position={[1.8, 0.04, 1.3]} />
      </Office>
      <Office position={[-7.2, 0, -5.1]} width={7} depth={4.9} color={roomColors.west}>
        <OfficePlant position={[-3.1, 0.04, 2]} scale={0.95} variant={2} />
      </Office>
      <Office position={[7.2, 0, -5.1]} width={7} depth={4.9} color={roomColors.east}>
        <OfficePlant position={[3.1, 0.04, 2]} scale={0.95} tall variant={4} />
      </Office>
      <Office position={[-6.4, 0, -0.1]} width={5.6} depth={3.5} color={roomColors.westLow}>
        <OfficePlant position={[-2.4, 0.04, 1.3]} scale={0.8} variant={5} />
      </Office>
      <Office position={[6.4, 0, -0.1]} width={5.6} depth={3.5} color={roomColors.eastLow}>
        <OfficePlant position={[2.4, 0.04, 1.3]} scale={0.8} variant={6} />
      </Office>
    </>
  );
}

function WallBrand({ position, scale = 1, sloganOnly = false }) {
  const logo = useTexture(tsoftLogo);
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = sloganOnly ? 1024 : 930;
    canvas.height = sloganOnly ? 256 : 300;
    const context = canvas.getContext('2d');
    if (sloganOnly) {
      context.fillStyle = '#12154a';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.strokeStyle = '#8f7dff';
      context.lineWidth = 5;
      context.strokeRect(4, 4, 1016, 248);
      context.fillStyle = '#f1f2ff';
      context.font = 'italic bold 128px Arial, sans-serif';
      context.textAlign = 'center';
      context.fillText('Make IT Real', 512, 171);
    } else {
      context.drawImage(logo.image, 140, 180, 930, 300, 0, 0, 930, 300);
    }
    const result = new CanvasTexture(canvas);
    result.colorSpace = SRGBColorSpace;
    return result;
  }, [logo, sloganOnly]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh position={position} scale={scale}>
      <planeGeometry args={sloganOnly ? [6.8, 0.9] : [3.5, (3.5 * 300) / 930]} />
      <meshBasicMaterial map={texture} toneMapped={false} transparent />
    </mesh>
  );
}

function GamesRoom() {
  return (
    <Office position={[-8.15, 0, 11.55]} width={5.4} depth={6.4} color={roomColors.games} entrance="back">
      <RoundedBox args={[3.2, 0.16, 1.8]} radius={0.05} smoothness={3} position={[0, 0.8, 0.3]} castShadow>
        <meshStandardMaterial color={tableTop} roughness={0.3} metalness={0.1} />
      </RoundedBox>
      <mesh position={[0, 0.89, 0.3]} receiveShadow>
        <boxGeometry args={[2.85, 0.035, 1.45]} />
        <meshStandardMaterial color="#1f7a6a" roughness={0.9} />
      </mesh>
      {[-1.3, 1.3].flatMap((x) => [-0.3, 0.9].map((z) => (
        <mesh key={`${x}-${z}`} position={[x, 0.4, z]} castShadow>
          <cylinderGeometry args={[0.07, 0.055, 0.8, 12]} />
          <meshStandardMaterial color={darkMetal} metalness={0.6} roughness={0.35} />
        </mesh>
      )))}
      {['#f5f1ff', '#ff7aa8', '#6cc4ff', '#9a8cff'].map((color, index) => (
        <mesh key={color} position={[-0.55 + index * 0.23, 0.96, 0.2 + (index % 2) * 0.18]}>
          <sphereGeometry args={[0.07, 14, 14]} />
          <meshStandardMaterial color={color} roughness={0.35} />
        </mesh>
      ))}
      {[-1.5, 1.5].map((x) => (
        <group key={x} position={[x, 0, -2.25]}>
          <RoundedBox args={[0.8, 1.5, 0.75]} radius={0.05} smoothness={3} position={[0, 0.75, 0]} castShadow>
            <meshStandardMaterial color="#2a2f7a" roughness={0.4} metalness={0.3} />
          </RoundedBox>
          <mesh position={[0, 1.13, 0.39]}>
            <planeGeometry args={[0.62, 0.48]} />
            <meshStandardMaterial color="#35d0ff" emissive="#35d0ff" emissiveIntensity={0.9} toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.65, 0.41]}>
            <boxGeometry args={[0.6, 0.08, 0.2]} />
            <meshStandardMaterial color="#d9dcff" />
          </mesh>
        </group>
      ))}
      <OfficePlant position={[2.2, 0.04, 2.5]} scale={0.9} variant={2} />
      <Html position={[0, 2.25, 1.4]} center distanceFactor={17}>
        <span className="room-sign room-sign--social">SALA DE JUEGOS</span>
      </Html>
    </Office>
  );
}

function LoungeRoom() {
  return (
    <Office position={[8.15, 0, 11.55]} width={5.4} depth={6.4} color={roomColors.lounge} entrance="back">
      <group position={[0, 0, -1.3]}>
        <RoundedBox args={[3.4, 0.5, 1.05]} radius={0.12} smoothness={4} position={[0, 0.43, 0]} castShadow>
          <meshStandardMaterial color="#6a5cff" roughness={0.8} />
        </RoundedBox>
        <RoundedBox args={[3.4, 0.75, 0.22]} radius={0.1} smoothness={4} position={[0, 0.86, -0.44]} castShadow>
          <meshStandardMaterial color="#5446e0" roughness={0.8} />
        </RoundedBox>
        {[-1.55, 1.55].map((x) => (
          <RoundedBox key={x} args={[0.3, 0.65, 1.05]} radius={0.1} smoothness={4} position={[x, 0.68, 0]} castShadow>
            <meshStandardMaterial color="#5446e0" roughness={0.8} />
          </RoundedBox>
        ))}
        {[-0.95, 0.95].map((x, index) => (
          <mesh key={x} position={[x, 0.75, -0.18]} rotation={[0.2, 0, 0]}>
            <boxGeometry args={[0.6, 0.48, 0.14]} />
            <meshStandardMaterial color={index ? '#35d0ff' : '#ff7aa8'} roughness={0.9} />
          </mesh>
        ))}
      </group>
      <mesh position={[0, 0.43, 0.65]} castShadow receiveShadow>
        <cylinderGeometry args={[0.7, 0.7, 0.1, 32]} />
        <meshStandardMaterial color={tableTop} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.2, 0.65]}>
        <cylinderGeometry args={[0.09, 0.18, 0.4, 16]} />
        <meshStandardMaterial color={darkMetal} metalness={0.5} />
      </mesh>
      <OfficePlant position={[-2.05, 0.04, -2.35]} scale={1.1} tall variant={1} />
      <OfficePlant position={[2.05, 0.04, -2.35]} scale={0.85} variant={4} />
      <Bookshelf position={[2.6, 0, 0.6]} rotation={[0, -Math.PI / 2, 0]} />
      <FloorLamp position={[-2.3, 0.04, 1.2]} />
      <Html position={[0, 2.25, 1.4]} center distanceFactor={17}>
        <span className="room-sign room-sign--social">ZONA DE DESCANSO</span>
      </Html>
    </Office>
  );
}

function ConferenceRoom({ team }) {
  return (
    <Office position={[0, 0, 11.55]} width={10.4} depth={6.4} color={roomColors.conference} entrance="back" doorway={2.2}>
      <DoorFrame position={[0, 0, -3.2]} />
      <RoundedBox args={[5.6, 0.14, 2]} radius={0.05} smoothness={3} position={[0, 0.78, 0.2]} castShadow receiveShadow>
        <meshStandardMaterial color={tableTop} roughness={0.25} metalness={0.1} />
      </RoundedBox>
      {[-2.35, 2.35].flatMap((x) => [-0.5, 0.9].map((z) => (
        <mesh key={`${x}-${z}`} position={[x, 0.38, z]} castShadow>
          <cylinderGeometry args={[0.07, 0.055, 0.76, 12]} />
          <meshStandardMaterial color={darkMetal} metalness={0.6} />
        </mesh>
      )))}
      {conferenceSeats.map(({ x, z, angle }) => (
        <group key={`${x}-${z}`} position={[x, 0, z - 11.55]} rotation={[0, angle, 0]}>
          <MeetingChair position={[0, 0, 0]} />
        </group>
      ))}
      <PendantLamp position={[-1.4, 2.6, 0.2]} />
      <PendantLamp position={[1.4, 2.6, 0.2]} />
      <CanvasPanel size={[3.2, 1.35]} pixels={[1024, 432]} position={[5.12, 1.5, 0]} rotation={[0, -Math.PI / 2, 0]} frame="#1b1f4d"
        deps={[JSON.stringify(team)]} draw={(context, width, height) => drawTeamBoard(context, width, height, team)} />
      <OfficePlant position={[-4.5, 0.04, -2.55]} scale={0.85} variant={2} />
      <OfficePlant position={[4.5, 0.04, -2.55]} scale={0.85} tall variant={5} />
      <Html position={[0, 2.4, 2.1]} center distanceFactor={17}>
        <span className="room-sign room-sign--social">SALA DE CONFERENCIAS</span>
      </Html>
    </Office>
  );
}

export function SharedRooms({ team }) {
  const theme = useOfficeTheme();
  const floor = useMemo(() => floorTexture(theme.floor, 7, 2.4), [theme.floor]);
  return (
    <>
      <mesh position={[0, -0.19, 11.05]} receiveShadow>
        <boxGeometry args={[22.4, 0.38, 7.7]} />
        <meshStandardMaterial color={theme.slab} roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.004, 11.05]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[22.15, 7.7]} />
        <meshStandardMaterial map={floor} roughness={0.28} metalness={0.25} />
      </mesh>
      <GamesRoom />
      <ConferenceRoom team={team} />
      <LoungeRoom />
      <WallBrand position={[-7.2, 2.25, -7.77]} />
      <WallBrand position={[7.2, 2.25, -7.77]} />
      <WallBrand position={[0, 2.35, 14.81]} scale={0.85} />
      <WallBrand position={[0, 1.25, 14.81]} sloganOnly />
    </>
  );
}
