// Posiciones de cámara de la oficina (funciones puras, sin WebGL).
export function overviewPose(aspect, fov, mode = 'iso') {
  const halfFov = (fov * Math.PI) / 360;
  const distance = Math.max(33, 30 / (2 * Math.tan(halfFov) * aspect));
  const target = [0.8, 0.5, 3.25];
  const position = mode === 'top'
    ? [0.8, distance * 1.05, 3.25 + 1.6]
    : [0.8, distance * 0.66, 3.25 + distance * 0.82];
  return { position, target };
}

export function focusPose(deskPosition) {
  const [x, , z] = deskPosition;
  return { position: [x + 5, 8, z + 10.5], target: [x, 1.1, z - 0.3] };
}
