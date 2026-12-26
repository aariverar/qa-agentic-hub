import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { focusPose, overviewPose } from './cameraPoses.js';

// Mueve la cámara con suavidad hacia una vista pedida y suelta el control si la persona orbita.
export default function CameraRig({ controls, request, agentsById }) {
  const { camera, size } = useThree();
  const animation = useRef(null);
  const aspect = size.width / size.height;
  const poseFor = useMemo(() => (current) => {
    if (current.kind === 'focus' && agentsById[current.id]) return focusPose(agentsById[current.id].position);
    return overviewPose(aspect, camera.fov, current.kind === 'top' ? 'top' : 'iso');
  }, [aspect, camera, agentsById]);

  useEffect(() => {
    const pose = overviewPose(aspect, camera.fov, 'iso');
    camera.position.set(...pose.position);
    camera.updateProjectionMatrix();
    controls.current?.target.set(...pose.target);
    controls.current?.update();
    // Solo se coloca la cámara al montar o al cambiar el tamaño del lienzo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);

  useEffect(() => {
    if (!request) return;
    animation.current = poseFor(request);
  }, [request, poseFor]);

  useEffect(() => {
    const instance = controls.current;
    const stop = () => { animation.current = null; };
    instance?.addEventListener('start', stop);
    return () => instance?.removeEventListener('start', stop);
  }, [controls]);

  useFrame((_, delta) => {
    const pose = animation.current;
    const instance = controls.current;
    if (!pose || !instance) return;
    const amount = 1 - Math.exp(-Math.min(delta, 0.1) * 3.4);
    camera.position.x += (pose.position[0] - camera.position.x) * amount;
    camera.position.y += (pose.position[1] - camera.position.y) * amount;
    camera.position.z += (pose.position[2] - camera.position.z) * amount;
    instance.target.x += (pose.target[0] - instance.target.x) * amount;
    instance.target.y += (pose.target[1] - instance.target.y) * amount;
    instance.target.z += (pose.target[2] - instance.target.z) * amount;
    instance.update();
    const remaining = Math.hypot(pose.position[0] - camera.position.x, pose.position[1] - camera.position.y, pose.position[2] - camera.position.z);
    if (remaining < 0.04) animation.current = null;
  });

  return null;
}
