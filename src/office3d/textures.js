import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

const cache = new Map();

function seeded(seed) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function shade(hex, amount) {
  const number = parseInt(hex.slice(1), 16);
  const clamp = (value) => Math.max(0, Math.min(255, Math.round(value)));
  const r = clamp((number >> 16) + amount);
  const g = clamp(((number >> 8) & 255) + amount);
  const b = clamp((number & 255) + amount);
  return `rgb(${r}, ${g}, ${b})`;
}

function finish(canvas, repeatX, repeatY) {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  return texture;
}

// Tarimas de madera: tablones con veta y variación de tono.
export function woodTexture(base, repeatX = 6, repeatY = 4) {
  const key = `wood:${base}:${repeatX}:${repeatY}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  const random = seeded(7);
  const rows = 8;
  const height = 512 / rows;
  for (let row = 0; row < rows; row += 1) {
    let x = -random() * 200;
    while (x < 512) {
      const length = 170 + random() * 180;
      context.fillStyle = shade(base, Math.round((random() - 0.5) * 34));
      context.fillRect(x, row * height, length, height - 2);
      context.strokeStyle = 'rgba(40, 24, 12, 0.18)';
      for (let vein = 0; vein < 5; vein += 1) {
        const y = row * height + 4 + random() * (height - 8);
        context.beginPath();
        context.moveTo(x + 4, y);
        context.lineTo(x + length - 4, y + (random() - 0.5) * 4);
        context.stroke();
      }
      context.fillStyle = 'rgba(30, 18, 8, 0.35)';
      context.fillRect(x + length - 2, row * height, 2, height);
      x += length;
    }
    context.fillStyle = 'rgba(30, 18, 8, 0.3)';
    context.fillRect(0, row * height + height - 2, 512, 2);
  }
  const texture = finish(canvas, repeatX, repeatY);
  cache.set(key, texture);
  return texture;
}

// Alfombra de fibra corta: ruido fino sobre un color base.
export function carpetTexture(base, repeat = 5) {
  const key = `carpet:${base}:${repeat}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = base;
  context.fillRect(0, 0, 256, 256);
  const random = seeded(11);
  for (let index = 0; index < 5200; index += 1) {
    context.fillStyle = random() > 0.5 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.09)';
    context.fillRect(random() * 256, random() * 256, 1.6, 1.6);
  }
  const texture = finish(canvas, repeat, repeat);
  cache.set(key, texture);
  return texture;
}

// Pintura lisa con paneles verticales apenas marcados y un degradado suave.
export function plasterTexture(base) {
  const key = `plaster:${base}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = base;
  context.fillRect(0, 0, 256, 256);
  const gradient = context.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
  gradient.addColorStop(1, 'rgba(0, 0, 20, 0.12)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  context.fillStyle = 'rgba(255, 255, 255, 0.07)';
  for (let x = 0; x < 256; x += 64) context.fillRect(x, 0, 2, 256);
  const texture = finish(canvas, 4, 1);
  cache.set(key, texture);
  return texture;
}

// Suelo pulido en baldosas grandes con juntas finas y un reflejo difuso.
export function floorTexture(base, repeatX = 6, repeatY = 4) {
  const key = `floor:${base}:${repeatX}:${repeatY}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  const random = seeded(23);
  const tiles = 2;
  const size = 512 / tiles;
  for (let row = 0; row < tiles; row += 1) {
    for (let column = 0; column < tiles; column += 1) {
      context.fillStyle = shade(base, Math.round((random() - 0.5) * 10));
      context.fillRect(column * size, row * size, size, size);
      const gloss = context.createLinearGradient(column * size, row * size, (column + 1) * size, (row + 1) * size);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
      gloss.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
      gloss.addColorStop(1, 'rgba(0, 0, 30, 0.14)');
      context.fillStyle = gloss;
      context.fillRect(column * size, row * size, size, size);
    }
  }
  context.fillStyle = 'rgba(150, 160, 255, 0.22)';
  for (let index = 0; index <= tiles; index += 1) {
    context.fillRect(index * size - 1, 0, 2, 512);
    context.fillRect(0, index * size - 1, 512, 2);
  }
  const texture = finish(canvas, repeatX, repeatY);
  cache.set(key, texture);
  return texture;
}

// Horizonte de ciudad que se ve a través de los ventanales.
export function skylineTexture({ sky, night }) {
  const key = `skyline:${sky}:${night}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, night ? '#0c1038' : '#9fb4f0');
  gradient.addColorStop(1, night ? '#3a2b8c' : '#e1e6ff');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 512, 256);
  const random = seeded(31);
  let x = 0;
  while (x < 512) {
    const width = 26 + random() * 38;
    const height = 70 + random() * 120;
    context.fillStyle = night ? '#141846' : '#7f8bcb';
    context.fillRect(x, 256 - height, width, height);
    for (let wy = 256 - height + 8; wy < 248; wy += 11) {
      for (let wx = x + 5; wx < x + width - 6; wx += 9) {
        if (random() > 0.55) {
          context.fillStyle = night ? (random() > 0.5 ? '#ffd88a' : '#8fd2ff') : 'rgba(255, 255, 255, 0.55)';
          context.fillRect(wx, wy, 4, 5);
        }
      }
    }
    x += width + 3;
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  cache.set(key, texture);
  return texture;
}

export function metricsOf(summary) {
  if (!summary) return [];
  return [
    { label: 'Ejecuciones', value: summary.started, color: '#9a8cff' },
    { label: 'Completadas', value: summary.completed, color: '#5eead4' },
    { label: 'Fallidas', value: summary.failed, color: '#ff7b9c' },
    { label: 'Aprobadas', value: summary.approved, color: '#6cc4ff' },
  ];
}

function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

// Tablero de métricas reales del proyecto activo.
export function drawMetricsBoard(context, width, height, { projectName, summary }) {
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#12154a');
  background.addColorStop(1, '#1f1766');
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  const accent = context.createLinearGradient(0, 0, width, 0);
  accent.addColorStop(0, '#7c6bff');
  accent.addColorStop(1, '#35d0ff');
  context.fillStyle = accent;
  context.fillRect(0, 0, width, 8);
  context.fillStyle = '#f1f2ff';
  context.font = '600 34px Arial, sans-serif';
  context.textAlign = 'left';
  context.fillText('Métricas del proyecto', 34, 62);
  context.fillStyle = '#a9b0ec';
  context.font = '24px Arial, sans-serif';
  context.fillText(projectName || 'Sin proyecto seleccionado', 34, 98);
  const rows = metricsOf(summary);
  if (!rows.length) {
    context.fillStyle = '#8b92cf';
    context.font = '26px Arial, sans-serif';
    context.fillText('Conecta un agente para ver las métricas.', 34, height / 2 + 20);
    return;
  }
  const tile = (width - 34 * 2 - 18 * 3) / 4;
  rows.forEach((row, index) => {
    const x = 34 + index * (tile + 18);
    const y = 130;
    context.fillStyle = 'rgba(255, 255, 255, 0.07)';
    roundRect(context, x, y, tile, height - y - 34, 14);
    context.fill();
    context.fillStyle = row.color;
    context.font = '700 64px Arial, sans-serif';
    context.fillText(String(row.value), x + 18, y + 80);
    context.fillStyle = '#c4c9f5';
    context.font = '22px Arial, sans-serif';
    context.fillText(row.label, x + 18, y + 116);
    const total = Math.max(1, rows[0].value);
    context.fillStyle = 'rgba(255, 255, 255, 0.12)';
    roundRect(context, x + 18, y + 138, tile - 36, 10, 5);
    context.fill();
    context.fillStyle = row.color;
    roundRect(context, x + 18, y + 138, Math.max(10, (tile - 36) * Math.min(1, row.value / total)), 10, 5);
    context.fill();
  });
}

// Pantalla de la sala de conferencias con el estado del equipo.
export function drawTeamBoard(context, width, height, team) {
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#12154a');
  background.addColorStop(1, '#1f1766');
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  const accent = context.createLinearGradient(0, 0, width, 0);
  accent.addColorStop(0, '#7c6bff');
  accent.addColorStop(1, '#35d0ff');
  context.fillStyle = accent;
  context.fillRect(0, 0, width, 8);
  context.fillStyle = '#f1f2ff';
  context.font = '600 32px Arial, sans-serif';
  context.textAlign = 'left';
  context.fillText('Estado del equipo', 30, 58);
  const colors = { working: '#4aa3ff', online: '#3ddc84', offline: '#7b8794' };
  const labels = { working: 'Trabajando', online: 'Activo', offline: 'Sin conexión' };
  const rowHeight = (height - 90) / Math.max(1, team.length);
  team.forEach((member, index) => {
    const y = 84 + index * rowHeight;
    context.fillStyle = colors[member.presence];
    context.beginPath();
    context.arc(44, y + rowHeight / 2, 9, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#eceeff';
    context.font = '600 24px Arial, sans-serif';
    context.fillText(member.name, 68, y + rowHeight / 2 + 8);
    context.fillStyle = colors[member.presence];
    context.font = '22px Arial, sans-serif';
    context.textAlign = 'right';
    const text = member.presence === 'working' && Number.isFinite(member.percent)
      ? `${labels.working} · ${member.percent}%` : labels[member.presence];
    context.fillText(text, width - 30, y + rowHeight / 2 + 8);
    context.textAlign = 'left';
  });
}

// Pantalla de escritorio: líneas de código que avanzan cuando el agente trabaja.
export function drawDeskScreen(context, width, height, { time, working, color, online }) {
  context.fillStyle = working ? '#0d1840' : online ? '#141a45' : '#16172a';
  context.fillRect(0, 0, width, height);
  context.fillStyle = color;
  context.globalAlpha = 0.9;
  context.fillRect(0, 0, width, 12);
  context.globalAlpha = 1;
  const lines = 9;
  const offset = working ? (time * 22) % 18 : 0;
  for (let line = 0; line < lines + 1; line += 1) {
    const y = 26 + line * 16 - offset;
    if (y < 18 || y > height - 6) continue;
    const seed = Math.floor(time * (working ? 1.5 : 0) + line) * 37 + line * 13;
    const length = 40 + ((seed * 53) % 120);
    const indent = ((seed * 17) % 3) * 14;
    context.fillStyle = working ? (line % 3 === 0 ? '#79c0ff' : line % 3 === 1 ? '#a5d6a7' : '#ffcc80') : 'rgba(220, 220, 220, 0.25)';
    context.fillRect(14 + indent, y, length, 6);
  }
  if (working) {
    context.fillStyle = '#ffffff';
    context.globalAlpha = Math.floor(time * 2) % 2 ? 1 : 0.1;
    context.fillRect(width - 22, height - 20, 8, 12);
    context.globalAlpha = 1;
  }
}
