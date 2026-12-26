import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { useOfficeTheme } from './context.js';
import { drawDeskScreen } from './textures.js';

const leafGreens = ['#5f9e5b', '#4d8c52', '#79b06a', '#3f7a4a', '#6aa862'];

// Superficie con contenido dibujado en un canvas (tableros y pantallas).
export function CanvasPanel({ size, pixels = [1024, 420], draw, deps = [], position, rotation, frame = '#1b1f4d', glow = 1 }) {
  const [width, height] = size;
  const { canvas, texture } = useMemo(() => {
    const element = document.createElement('canvas');
    element.width = pixels[0];
    element.height = pixels[1];
    const map = new CanvasTexture(element);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    return { canvas: element, texture: map };
  }, [pixels[0], pixels[1]]);

  useEffect(() => {
    const context = canvas.getContext('2d');
    draw(context, canvas.width, canvas.height);
    texture.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, texture, ...deps]);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <group position={position} rotation={rotation}>
      <RoundedBox args={[width + 0.16, height + 0.16, 0.07]} radius={0.03} smoothness={3} castShadow>
        <meshStandardMaterial color={frame} roughness={0.55} />
      </RoundedBox>
      <mesh position={[0, 0, 0.04]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} color={glow === 1 ? '#ffffff' : '#d8d8d8'} />
      </mesh>
    </group>
  );
}

function DeskScreen({ agent, working, online }) {
  const { canvas, texture } = useMemo(() => {
    const element = document.createElement('canvas');
    element.width = 256;
    element.height = 144;
    const map = new CanvasTexture(element);
    map.colorSpace = SRGBColorSpace;
    return { canvas: element, texture: map };
  }, []);
  const last = useRef(-1);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(({ clock }) => {
    const interval = working ? 0.12 : 1.2;
    if (clock.elapsedTime - last.current < interval) return;
    last.current = clock.elapsedTime;
    drawDeskScreen(canvas.getContext('2d'), canvas.width, canvas.height, { time: clock.elapsedTime, working, color: agent.color, online });
    texture.needsUpdate = true;
  });

  return (
    <mesh position={[0, 1.27, -0.157]}>
      <planeGeometry args={[0.79, 0.46]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  );
}

export function Chair({ color }) {
  const theme = useOfficeTheme();
  const seat = color || theme.chair;
  return (
    <group scale={1.18}>
      <mesh position={[0, 0.5, -0.52]} castShadow>
        <cylinderGeometry args={[0.26, 0.25, 0.1, 28]} />
        <meshStandardMaterial color={seat} roughness={0.6} />
      </mesh>
      <RoundedBox args={[0.6, 0.62, 0.1]} radius={0.05} smoothness={3} position={[0, 0.9, -0.74]} rotation={[-0.08, 0, 0]} castShadow>
        <meshStandardMaterial color={seat} roughness={0.6} />
      </RoundedBox>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.3, 0.72, -0.5]} castShadow>
          <boxGeometry args={[0.05, 0.05, 0.34]} />
          <meshStandardMaterial color="#0d1033" metalness={0.6} roughness={0.4} />
        </mesh>
      ))}
      <mesh position={[0, 0.3, -0.52]}>
        <cylinderGeometry args={[0.04, 0.05, 0.4, 12]} />
        <meshStandardMaterial color="#0d1033" metalness={0.8} roughness={0.3} />
      </mesh>
      {[0, 1, 2, 3, 4].map((spoke) => (
        <group key={spoke} position={[0, 0.1, -0.52]} rotation={[0, (spoke * Math.PI * 2) / 5, 0]}>
          <mesh position={[0.17, 0, 0]}>
            <boxGeometry args={[0.34, 0.035, 0.05]} />
            <meshStandardMaterial color="#0d1033" metalness={0.7} roughness={0.35} />
          </mesh>
          <mesh position={[0.34, -0.03, 0]}>
            <sphereGeometry args={[0.04, 10, 10]} />
            <meshStandardMaterial color="#05061a" roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function Desk({ agent, working, online }) {
  const accent = agent.color;
  const theme = useOfficeTheme();
  return (
    <group>
      <RoundedBox args={[2.3, 0.1, 1.2]} radius={0.04} smoothness={3} position={[0, 0.86, 0.1]} castShadow receiveShadow>
        <meshStandardMaterial color={theme.desk} roughness={0.3} metalness={0.08} />
      </RoundedBox>
      <mesh position={[0, 0.8, 0.1]}>
        <boxGeometry args={[2.18, 0.05, 1.08]} />
        <meshStandardMaterial color={theme.deskUnder} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.775, 0.1]}>
        <boxGeometry args={[2.1, 0.014, 1.0]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={working ? 1.4 : online ? 0.8 : 0.25} toneMapped={false} />
      </mesh>
      {[-1, 1].map((x) => (
        <group key={x} position={[x * 0.98, 0, 0.1]}>
          {[-0.46, 0.46].map((z) => (
            <mesh key={z} position={[0, 0.4, z]} rotation={[0, 0, x * 0.06]} castShadow>
              <cylinderGeometry args={[0.04, 0.032, 0.8, 12]} />
              <meshStandardMaterial color={theme.metal} metalness={0.7} roughness={0.3} />
            </mesh>
          ))}
        </group>
      ))}
      {agent.id === 'manager' ? (
        <group>
          <mesh position={[0, 0.915, 0.05]} castShadow>
            <boxGeometry args={[0.95, 0.03, 0.65]} />
            <meshStandardMaterial color="#c9cdf5" metalness={0.5} roughness={0.35} />
          </mesh>
          <mesh position={[0, 1.23, 0.37]} rotation={[-0.13, 0, 0]} castShadow>
            <boxGeometry args={[0.95, 0.58, 0.045]} />
            <meshStandardMaterial color="#b9bdee" metalness={0.5} roughness={0.35} />
          </mesh>
          <mesh position={[0, 1.23, 0.34]} rotation={[-0.13, Math.PI, 0]}>
            <planeGeometry args={[0.83, 0.47]} />
            <meshStandardMaterial color="#12154a" emissive={accent} emissiveIntensity={0.9} toneMapped={false} />
          </mesh>
        </group>
      ) : (
        <group>
          <RoundedBox args={[0.9, 0.57, 0.06]} radius={0.025} smoothness={3} position={[0, 1.27, -0.2]} castShadow>
            <meshStandardMaterial color="#0d1033" metalness={0.4} roughness={0.35} />
          </RoundedBox>
          <DeskScreen agent={agent} working={working} online={online} />
          <mesh position={[0, 0.98, -0.2]}>
            <cylinderGeometry args={[0.1, 0.12, 0.05, 20]} />
            <meshStandardMaterial color="#0d1033" metalness={0.5} />
          </mesh>
          <mesh position={[0, 1.04, -0.2]}>
            <boxGeometry args={[0.05, 0.2, 0.04]} />
            <meshStandardMaterial color="#0d1033" metalness={0.5} />
          </mesh>
          <RoundedBox args={[0.6, 0.03, 0.22]} radius={0.012} smoothness={2} position={[0, 0.925, 0.33]}>
            <meshStandardMaterial color="#1b1f4d" roughness={0.6} />
          </RoundedBox>
          <mesh position={[0.5, 0.925, 0.33]}>
            <boxGeometry args={[0.07, 0.025, 0.11]} />
            <meshStandardMaterial color="#1b1f4d" roughness={0.5} />
          </mesh>
          <RoundedBox args={[0.38, 0.62, 0.5]} radius={0.03} smoothness={2} position={[0.78, 0.34, -0.18]} castShadow>
            <meshStandardMaterial color={theme.deskUnder} roughness={0.45} metalness={0.2} />
          </RoundedBox>
          {[0.18, 0.4, 0.62].map((y) => (
            <mesh key={y} position={[0.78, y - 0.02, 0.075]}>
              <boxGeometry args={[0.3, 0.012, 0.01]} />
              <meshStandardMaterial color={theme.metal} />
            </mesh>
          ))}
        </group>
      )}
      <group position={[-0.82, 0.91, -0.1]}>
        <mesh position={[0, 0.01, 0]}>
          <cylinderGeometry args={[0.09, 0.1, 0.03, 20]} />
          <meshStandardMaterial color={theme.metal} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.16, 0]} rotation={[0, 0, 0.35]}>
          <cylinderGeometry args={[0.012, 0.012, 0.32, 8]} />
          <meshStandardMaterial color={theme.metal} metalness={0.6} />
        </mesh>
        <mesh position={[0.06, 0.32, 0.01]} rotation={[0, 0, -0.6]}>
          <coneGeometry args={[0.1, 0.14, 20, 1, true]} />
          <meshStandardMaterial color="#cfd6ff" emissive={theme.accentLight} emissiveIntensity={theme.lamps} side={2} toneMapped={false} />
        </mesh>
      </group>
      <mesh position={[0.84, 0.97, 0.34]}>
        <cylinderGeometry args={[0.07, 0.065, 0.12, 16]} />
        <meshStandardMaterial color="#f3f4ff" roughness={0.35} />
      </mesh>
      <mesh position={[0.84, 1.02, 0.34]}>
        <cylinderGeometry args={[0.056, 0.056, 0.012, 16]} />
        <meshStandardMaterial color="#3a2a5c" roughness={0.3} />
      </mesh>
      <mesh position={[-0.75, 0.925, 0.4]} rotation={[0, 0.3, 0]}>
        <boxGeometry args={[0.24, 0.025, 0.17]} />
        <meshStandardMaterial color={accent} roughness={0.7} />
      </mesh>
      <mesh position={[0.62, 0.91, -0.34]}>
        <cylinderGeometry args={[0.065, 0.05, 0.09, 14]} />
        <meshStandardMaterial color="#ecebff" roughness={0.6} />
      </mesh>
      {[0, 1, 2].map((leaf) => (
        <mesh key={leaf} position={[0.62 + (leaf - 1) * 0.03, 0.99 + leaf * 0.015, -0.34]} rotation={[0, leaf * 2, (leaf - 1) * 0.5]}>
          <sphereGeometry args={[0.045, 8, 6]} />
          <meshStandardMaterial color={leafGreens[leaf]} roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

export function OfficePlant({ position, scale = 1, tall = false, variant = 0 }) {
  const leaves = useMemo(() => Array.from({ length: tall ? 12 : 9 }, (_, index) => {
    const angle = index * 2.4 + variant;
    const radius = 0.08 + (index % 3) * 0.06;
    return {
      position: [Math.cos(angle) * radius, (tall ? 0.95 : 0.55) + (index % 4) * (tall ? 0.16 : 0.1), Math.sin(angle) * radius],
      rotation: [0.5 + (index % 3) * 0.18, angle, -0.5 - (index % 2) * 0.25],
      scale: [0.12 + (index % 3) * 0.03, 0.3 + (index % 4) * 0.04, 0.05],
      color: leafGreens[(index + variant) % leafGreens.length],
    };
  }), [tall, variant]);
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.22, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.16, 0.44, 20]} />
        <meshStandardMaterial color="#e6e8ff" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.44, 0]}>
        <cylinderGeometry args={[0.2, 0.2, 0.03, 20]} />
        <meshStandardMaterial color="#1b1f4d" roughness={1} />
      </mesh>
      {tall && (
        <mesh position={[0, 0.8, 0]} castShadow>
          <cylinderGeometry args={[0.025, 0.035, 0.7, 8]} />
          <meshStandardMaterial color="#4a3f6b" roughness={0.9} />
        </mesh>
      )}
      {leaves.map((leaf, index) => (
        <mesh key={index} position={leaf.position} rotation={leaf.rotation} scale={leaf.scale} castShadow>
          <sphereGeometry args={[1, 10, 8]} />
          <meshStandardMaterial color={leaf.color} roughness={0.65} />
        </mesh>
      ))}
    </group>
  );
}

export function FloorLamp({ position }) {
  const theme = useOfficeTheme();
  return (
    <group position={position}>
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.18, 0.2, 0.04, 20]} />
        <meshStandardMaterial color="#0d1033" metalness={0.6} />
      </mesh>
      <mesh position={[0, 0.85, 0]}>
        <cylinderGeometry args={[0.015, 0.015, 1.7, 8]} />
        <meshStandardMaterial color="#0d1033" metalness={0.7} />
      </mesh>
      <mesh position={[0, 1.72, 0]}>
        <cylinderGeometry args={[0.14, 0.24, 0.3, 24, 1, true]} />
        <meshStandardMaterial color="#d6dcff" emissive={theme.accentLight} emissiveIntensity={theme.lamps} side={2} toneMapped={false} />
      </mesh>
    </group>
  );
}

export function PendantLamp({ position, color = '#cfd6ff' }) {
  const theme = useOfficeTheme();
  return (
    <group position={position}>
      <mesh position={[0, 0.5, 0]}>
        <cylinderGeometry args={[0.006, 0.006, 1, 6]} />
        <meshStandardMaterial color="#0d1033" />
      </mesh>
      <mesh>
        <coneGeometry args={[0.3, 0.24, 28, 1, true]} />
        <meshStandardMaterial color={color} emissive={theme.accentLight} emissiveIntensity={theme.lamps} side={2} roughness={0.5} toneMapped={false} />
      </mesh>
      {theme.lampLights && <pointLight position={[0, -0.25, 0]} intensity={7} distance={5.5} color="#8f9bff" />}
    </group>
  );
}

export function Bookshelf({ position, rotation = [0, 0, 0] }) {
  const books = useMemo(() => Array.from({ length: 14 }, (_, index) => ({
    x: -0.5 + (index % 7) * 0.16,
    y: index < 7 ? 1.18 : 0.62,
    height: 0.3 + ((index * 7) % 5) * 0.025,
    color: ['#7c6bff', '#35d0ff', '#ff7aa8', '#5eead4', '#b78bff', '#6cc4ff', '#f1f2ff'][index % 7],
  })), []);
  return (
    <group position={position} rotation={rotation}>
      <RoundedBox args={[1.28, 1.7, 0.38]} radius={0.02} smoothness={2} position={[0, 0.88, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#2a2f7a" roughness={0.45} metalness={0.2} />
      </RoundedBox>
      {[1.22, 0.66].map((y) => (
        <mesh key={y} position={[0, y, 0.05]}>
          <boxGeometry args={[1.14, 0.44, 0.3]} />
          <meshStandardMaterial color="#12154a" roughness={0.9} />
        </mesh>
      ))}
      {books.map((book, index) => (
        <mesh key={index} position={[book.x, book.y - 0.02, 0.07]} castShadow>
          <boxGeometry args={[0.1, book.height, 0.22]} />
          <meshStandardMaterial color={book.color} roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

export function MeetingChair({ position }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.48, 0]} castShadow>
        <cylinderGeometry args={[0.27, 0.25, 0.12, 24]} />
        <meshStandardMaterial color="#303670" roughness={0.6} />
      </mesh>
      <RoundedBox args={[0.5, 0.55, 0.09]} radius={0.04} smoothness={3} position={[0, 0.78, -0.18]} castShadow>
        <meshStandardMaterial color="#262b63" roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, 0.22, 0]}>
        <cylinderGeometry args={[0.045, 0.055, 0.42, 12]} />
        <meshStandardMaterial color="#0d1033" metalness={0.6} />
      </mesh>
      <mesh position={[0, 0.025, 0]}>
        <cylinderGeometry args={[0.24, 0.24, 0.045, 20]} />
        <meshStandardMaterial color="#0d1033" metalness={0.6} />
      </mesh>
    </group>
  );
}

export function RoundTable({ position }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.83, 0.83, 0.1, 40]} />
        <meshStandardMaterial color="#e6e8ff" roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.39, 0]} castShadow>
        <cylinderGeometry args={[0.09, 0.13, 0.72, 16]} />
        <meshStandardMaterial color="#0d1033" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.035, 0]}>
        <cylinderGeometry args={[0.48, 0.48, 0.07, 24]} />
        <meshStandardMaterial color="#0d1033" metalness={0.55} />
      </mesh>
      <MeetingChair position={[-1.03, 0, 0]} />
      <MeetingChair position={[1.03, 0, 0]} />
    </group>
  );
}
