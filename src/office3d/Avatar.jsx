import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

export const skinTones = ['#d6a17e', '#e3b18d', '#a96f51', '#efc19d', '#c58a68', '#e0ad8e', '#b77b5c'];
export const hairColors = ['#9aa1ab', '#51392d', '#24242a', '#48332c', '#302a28', '#614331', '#29252b'];

const hairStyles = { manager: 'short', analyst: 'long', designer: 'bun', automation: 'short', executor: 'short', defect: 'ponytail', intelligence: 'wavy' };
const shirtColors = {
  manager: '#263650', analyst: '#2f8f85', designer: '#4469c9', automation: '#e6e9f5',
  executor: '#d9507f', defect: '#b83a4b', intelligence: '#3d8fd0',
};
const trousers = '#2f3447';
const shoes = '#1a1c28';
const headRadius = 0.135;
const headScale = [0.88, 1.1, 0.95];

// Accesorio que identifica a cada agente. Se dibuja en las coordenadas de una cabeza grande (radio 0,3) y se reduce al montarlo.
function Accessory({ id, color }) {
  switch (id) {
    case 'analyst':
      return (
        <>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.105, 0.015, 0.325]}>
              <torusGeometry args={[0.068, 0.009, 8, 24]} />
              <meshStandardMaterial color="#5a3f2b" metalness={0.3} />
            </mesh>
          ))}
          <mesh position={[0, 0.02, 0.33]}>
            <boxGeometry args={[0.05, 0.009, 0.01]} />
            <meshStandardMaterial color="#5a3f2b" />
          </mesh>
        </>
      );
    case 'designer':
      return (
        <group position={[0.04, 0.26, 0]} rotation={[0, 0, -0.18]}>
          <mesh scale={[1, 0.34, 1]}>
            <sphereGeometry args={[0.27, 24, 16]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.1, 0]}>
            <cylinderGeometry args={[0.018, 0.022, 0.06, 8]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        </group>
      );
    case 'automation':
      return (
        <>
          <mesh position={[0, 0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
            <torusGeometry args={[0.32, 0.018, 8, 32, Math.PI]} />
            <meshStandardMaterial color="#2a2623" metalness={0.5} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.325, -0.01, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.07, 0.07, 0.05, 16]} />
              <meshStandardMaterial color={color} roughness={0.5} />
            </mesh>
          ))}
          <mesh position={[0.3, -0.1, 0.2]} rotation={[0.6, 0, 0.3]}>
            <cylinderGeometry args={[0.008, 0.008, 0.2, 6]} />
            <meshStandardMaterial color="#2a2623" />
          </mesh>
        </>
      );
    case 'executor':
      return (
        <group position={[0, 0.12, 0.02]}>
          <mesh>
            <sphereGeometry args={[0.31, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.45]} />
            <meshStandardMaterial color={color} roughness={0.8} />
          </mesh>
          <mesh position={[0, 0.035, 0.3]} rotation={[0.15, 0, 0]}>
            <boxGeometry args={[0.36, 0.02, 0.2]} />
            <meshStandardMaterial color={color} roughness={0.8} />
          </mesh>
        </group>
      );
    case 'defect':
      return (
        <group position={[0, 0.2, 0.22]} rotation={[-0.5, 0, 0]}>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.1, 0, 0]}>
              <torusGeometry args={[0.07, 0.016, 8, 20]} />
              <meshStandardMaterial color="#2a2623" metalness={0.5} />
            </mesh>
          ))}
          <mesh>
            <boxGeometry args={[0.06, 0.012, 0.012]} />
            <meshStandardMaterial color="#2a2623" />
          </mesh>
        </group>
      );
    case 'intelligence':
      return (
        <>
          <mesh position={[0, 0.34, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.18, 8]} />
            <meshStandardMaterial color="#2a2623" metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.46, 0]}>
            <sphereGeometry args={[0.05, 14, 14]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.6} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.31, -0.01, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.06, 0.06, 0.03, 16]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} />
            </mesh>
          ))}
        </>
      );
    default:
      return null;
  }
}

function Hair({ style, color }) {
  const material = <meshStandardMaterial color={color} roughness={0.55} />;
  return (
    <group>
      <mesh position={[0, 0.02, -0.012]} scale={headScale} castShadow>
        <sphereGeometry args={[headRadius * 1.07, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
        {material}
      </mesh>
      <mesh position={[0, 0.085, 0.07]} rotation={[0.25, 0, 0]} scale={[1, 0.5, 0.6]}>
        <sphereGeometry args={[0.1, 16, 10]} />
        {material}
      </mesh>
      {(style === 'long' || style === 'wavy') && (
        <>
          <mesh position={[0, -0.09, -0.05]} scale={[0.98, style === 'long' ? 1.5 : 1.15, 0.72]} castShadow>
            <sphereGeometry args={[0.125, 20, 16]} />
            {material}
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.112, -0.035, 0.0]} scale={[0.4, 1.6, 0.8]}>
              <sphereGeometry args={[0.05, 12, 10]} />
              {material}
            </mesh>
          ))}
        </>
      )}
      {style === 'bun' && (
        <>
          <mesh position={[0, 0.17, -0.06]} castShadow>
            <sphereGeometry args={[0.062, 16, 12]} />
            {material}
          </mesh>
          <mesh position={[0, -0.03, -0.075]} scale={[0.95, 1, 0.55]}>
            <sphereGeometry args={[0.12, 16, 12]} />
            {material}
          </mesh>
        </>
      )}
      {style === 'ponytail' && (
        <group position={[0, 0.04, -0.13]} rotation={[0.5, 0, 0]}>
          <mesh position={[0, -0.09, 0]} castShadow>
            <capsuleGeometry args={[0.04, 0.16, 4, 10]} />
            {material}
          </mesh>
        </group>
      )}
    </group>
  );
}

function Face({ skin, hair, working, eyes }) {
  const lips = '#9b4f4a';
  return (
    <group>
      <group ref={eyes} position={[0, 0.02, 0]}>
        {[-1, 1].map((side) => (
          <React.Fragment key={side}>
            <mesh position={[side * 0.05, 0, 0.1]} scale={[1.15, 0.78, 0.55]}>
              <sphereGeometry args={[0.02, 14, 12]} />
              <meshStandardMaterial color="#f4f0ea" roughness={0.35} />
            </mesh>
            <mesh position={[side * 0.05, 0, 0.11]} scale={[1, 1, 0.5]}>
              <sphereGeometry args={[0.0115, 12, 10]} />
              <meshStandardMaterial color="#2a1d17" roughness={0.2} />
            </mesh>
          </React.Fragment>
        ))}
      </group>
      {[-1, 1].map((side) => (
        <mesh key={`brow-${side}`} position={[side * 0.05, 0.057, 0.103]} rotation={[0.2, 0, side * -0.12]}>
          <boxGeometry args={[0.045, 0.008, 0.012]} />
          <meshStandardMaterial color={hair} roughness={0.7} />
        </mesh>
      ))}
      <mesh position={[0, -0.012, 0.124]} scale={[0.8, 1.15, 1]}>
        <sphereGeometry args={[0.02, 14, 12]} />
        <meshStandardMaterial color={skin} roughness={0.6} />
      </mesh>
      {working ? (
        <mesh position={[0, -0.058, 0.112]} scale={[1.8, 0.38, 0.6]}>
          <sphereGeometry args={[0.02, 12, 8]} />
          <meshStandardMaterial color={lips} roughness={0.5} />
        </mesh>
      ) : (
        <mesh position={[0, -0.04, 0.116]} rotation={[-0.12, 0, Math.PI]}>
          <torusGeometry args={[0.02, 0.0045, 6, 14, Math.PI]} />
          <meshStandardMaterial color={lips} roughness={0.5} />
        </mesh>
      )}
      {[-1, 1].map((side) => (
        <mesh key={`ear-${side}`} position={[side * 0.118, -0.005, -0.005]} scale={[0.5, 1, 0.8]}>
          <sphereGeometry args={[0.027, 12, 10]} />
          <meshStandardMaterial color={skin} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function Arm({ side, shirt, skin, group }) {
  return (
    <group ref={group} position={[side * 0.26, 1.52, 0]}>
      <mesh position={[side * 0.015, -0.175, 0.03]} rotation={[2.97, 0, 0]} castShadow>
        <capsuleGeometry args={[0.065, 0.226, 4, 10]} />
        <meshStandardMaterial color={shirt} roughness={0.65} />
      </mesh>
      <mesh position={[side * 0.03, -0.35, 0.06]}>
        <sphereGeometry args={[0.062, 12, 10]} />
        <meshStandardMaterial color={shirt} roughness={0.65} />
      </mesh>
      <mesh position={[side * 0.035, -0.46, 0.23]} rotation={[2.15, 0, 0]} castShadow>
        <capsuleGeometry args={[0.055, 0.295, 4, 10]} />
        <meshStandardMaterial color={shirt} roughness={0.65} />
      </mesh>
      <mesh position={[side * 0.04, -0.57, 0.4]} scale={[0.9, 0.75, 1.1]} castShadow>
        <sphereGeometry args={[0.058, 12, 10]} />
        <meshStandardMaterial color={skin} roughness={0.6} />
      </mesh>
    </group>
  );
}

export default function Avatar({ agent, index, walking, phase, working, waveToken }) {
  const isManager = agent.id === 'manager';
  const shirtColor = shirtColors[agent.id] || agent.color;
  const skin = skinTones[index];
  const hair = hairColors[index];
  const head = useRef();
  const eyes = useRef();
  const leftArm = useRef();
  const rightArm = useRef();
  const torso = useRef();
  const seatedLegs = useRef();
  const standingLegs = useRef();
  const leftLeg = useRef();
  const rightLeg = useRef();
  const wave = useRef({ token: waveToken, start: -10 });

  useFrame(({ clock }) => {
    const time = clock.elapsedTime + index * 1.7;
    const { standing, moving } = walking.current;
    if (wave.current.token !== waveToken) {
      wave.current.token = waveToken;
      wave.current.start = clock.elapsedTime;
    }
    const waving = !standing && phase === 'present' && clock.elapsedTime - wave.current.start < 2.2;
    const typing = working && !standing && phase === 'present';
    if (head.current) {
      head.current.rotation.y = waving ? Math.sin(time * 3) * 0.12 : Math.sin(time * 0.8) * (typing ? 0.06 : 0.18);
      head.current.rotation.x = typing ? 0.2 + Math.sin(time * 2) * 0.03 : Math.sin(time * 1.1) * 0.07;
    }
    if (eyes.current) eyes.current.scale.y = (clock.elapsedTime + index * 1.3) % 4.2 < 0.12 ? 0.1 : 1;
    if (torso.current) torso.current.position.y = 1.22 + Math.sin(time * 1.5) * 0.02;
    const stride = moving ? Math.sin(time * 7) : 0;
    if (leftArm.current) {
      leftArm.current.rotation.x = phase === 'entering' ? 0 : standing ? stride * 0.45 : typing ? -0.1 + Math.sin(time * 15) * 0.1 : Math.sin(time * 5.2) * 0.16;
      leftArm.current.rotation.z = phase === 'entering' ? -2.35 : 0;
    }
    if (rightArm.current) {
      rightArm.current.rotation.x = phase === 'entering' || waving ? 0 : phase === 'exiting' ? -2.1 : standing ? -stride * 0.45 : typing ? -0.1 + Math.sin(time * 16 + 1.4) * 0.1 : Math.sin(time * 5.8 + 1.4) * 0.16;
      rightArm.current.rotation.z = phase === 'entering' ? 2.35 : waving ? 2.2 + Math.sin(clock.elapsedTime * 11) * 0.28 : 0;
    }
    if (seatedLegs.current) seatedLegs.current.visible = !standing;
    if (standingLegs.current) standingLegs.current.visible = standing;
    if (leftLeg.current) leftLeg.current.rotation.x = stride * 0.55;
    if (rightLeg.current) rightLeg.current.rotation.x = -stride * 0.55;
  });

  return (
    <group scale={1.18}>
      <group>
        <mesh position={[0, 0.8, 0.02]} scale={[1.12, 0.62, 0.82]} castShadow>
          <sphereGeometry args={[0.2, 20, 14]} />
          <meshStandardMaterial color={trousers} roughness={0.8} />
        </mesh>
        <group ref={torso} position={[0, 1.22, 0]}>
          <mesh scale={[1.15, 1, 0.78]} castShadow>
            <capsuleGeometry args={[0.2, 0.5, 6, 18]} />
            <meshStandardMaterial color={shirtColor} roughness={0.65} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.225, 0.35, 0]} castShadow>
              <sphereGeometry args={[0.068, 14, 12]} />
              <meshStandardMaterial color={shirtColor} roughness={0.65} />
            </mesh>
          ))}
          <mesh position={[0.1, 0.1, 0.158]}>
            <boxGeometry args={[0.055, 0.035, 0.008]} />
            <meshStandardMaterial color="#f4f0ea" roughness={0.5} />
          </mesh>
          {isManager ? (
            <>
              <mesh position={[0, 0.17, 0.155]}>
                <boxGeometry args={[0.13, 0.3, 0.02]} />
                <meshStandardMaterial color="#f0f1f2" roughness={0.7} />
              </mesh>
              {[-1, 1].map((side) => (
                <mesh key={side} position={[side * 0.085, 0.16, 0.152]} rotation={[0, 0, side * -0.22]}>
                  <boxGeometry args={[0.07, 0.3, 0.025]} />
                  <meshStandardMaterial color="#3a4d6e" roughness={0.7} />
                </mesh>
              ))}
              <mesh position={[0, 0.12, 0.168]}>
                <boxGeometry args={[0.032, 0.24, 0.015]} />
                <meshStandardMaterial color="#963d4c" roughness={0.7} />
              </mesh>
              <mesh position={[0, 0.265, 0.168]}>
                <boxGeometry args={[0.05, 0.04, 0.018]} />
                <meshStandardMaterial color="#963d4c" roughness={0.7} />
              </mesh>
            </>
          ) : null}
        </group>
        <mesh position={[0, 1.69, 0]} castShadow>
          <cylinderGeometry args={[0.052, 0.062, 0.16, 16]} />
          <meshStandardMaterial color={skin} roughness={0.6} />
        </mesh>
        <group ref={head} position={[0, 1.86, 0]}>
          <mesh scale={headScale} castShadow>
            <sphereGeometry args={[headRadius, 40, 32]} />
            <meshStandardMaterial color={skin} roughness={0.6} />
          </mesh>
          <mesh position={[0, -0.075, 0.03]} scale={[0.78, 0.7, 0.9]}>
            <sphereGeometry args={[0.1, 24, 16]} />
            <meshStandardMaterial color={skin} roughness={0.6} />
          </mesh>
          <Hair style={hairStyles[agent.id] || 'short'} color={hair} />
          <Face skin={skin} hair={index === 0 ? '#7d848c' : hair} working={working} eyes={eyes} />
          <group scale={0.45}>
            {isManager && (
              <>
                {[-1, 1].map((side) => (
                  <mesh key={`glasses-${side}`} position={[side * 0.105, 0.015, 0.33]}>
                    <torusGeometry args={[0.065, 0.008, 8, 24]} />
                    <meshStandardMaterial color="#515d68" metalness={0.5} />
                  </mesh>
                ))}
                <mesh position={[0, 0.015, 0.333]}>
                  <boxGeometry args={[0.08, 0.009, 0.01]} />
                  <meshStandardMaterial color="#515d68" metalness={0.5} />
                </mesh>
              </>
            )}
            <Accessory id={agent.id} color={agent.color} />
          </group>
        </group>

        {phase === 'exiting' && (
          <group position={[0.34, 1.7, -0.08]} rotation={[-0.7, 0, -0.12]}>
            <mesh position={[0, 0.18, 0]} castShadow>
              <cylinderGeometry args={[0.025, 0.025, 1.05, 8]} />
              <meshStandardMaterial color="#a47c51" roughness={0.9} />
            </mesh>
            <mesh position={[0, 0.76, 0]} castShadow>
              <sphereGeometry args={[0.22, 16, 12]} />
              <meshStandardMaterial color="#cdb28c" roughness={1} />
            </mesh>
          </group>
        )}
        <Arm side={-1} shirt={shirtColor} skin={skin} group={leftArm} />
        <Arm side={1} shirt={shirtColor} skin={skin} group={rightArm} />
        <group ref={seatedLegs}>
          {[-1, 1].map((side) => (
            <React.Fragment key={side}>
              <mesh position={[side * 0.11, 0.72, 0.1]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <capsuleGeometry args={[0.1, 0.36, 4, 12]} />
                <meshStandardMaterial color={trousers} roughness={0.8} />
              </mesh>
              <mesh position={[side * 0.11, 0.31, 0.34]} castShadow>
                <capsuleGeometry args={[0.075, 0.35, 4, 12]} />
                <meshStandardMaterial color={trousers} roughness={0.8} />
              </mesh>
              <mesh position={[side * 0.11, 0.1, 0.43]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1, 0.75]} castShadow>
                <capsuleGeometry args={[0.07, 0.16, 4, 10]} />
                <meshStandardMaterial color={shoes} roughness={0.5} />
              </mesh>
            </React.Fragment>
          ))}
        </group>
        <group ref={standingLegs} visible={false}>
          {[-1, 1].map((side) => (
            <group key={side} ref={side === -1 ? leftLeg : rightLeg} position={[side * 0.11, 0.91, 0]}>
              <mesh position={[0, -0.4, 0]} castShadow>
                <capsuleGeometry args={[0.092, 0.6, 4, 12]} />
                <meshStandardMaterial color={trousers} roughness={0.8} />
              </mesh>
              <mesh position={[0, -0.8, 0.06]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1, 0.75]} castShadow>
                <capsuleGeometry args={[0.07, 0.16, 4, 10]} />
                <meshStandardMaterial color={shoes} roughness={0.5} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
    </group>
  );
}
