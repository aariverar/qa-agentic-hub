// Procesamiento por bloques: toda la evidencia seleccionada se analiza sin descartar nada. Cuando excede lo que cabe en
// una llamada, se divide en bloques consecutivos y cada uno se procesa por separado.

export const blockBudget = 60_000;
const overlap = 200;

// Los fragmentos consecutivos de una misma sección comparten 200 caracteres; se quita el repetido para no enviarlo dos veces.
export function withoutOverlap(fragments) {
  return fragments.map((fragment, index) => {
    const previous = fragments[index - 1];
    if (previous && previous.documentId === fragment.documentId && previous.location === fragment.location
      && fragment.text.length > overlap && previous.text.endsWith(fragment.text.slice(0, overlap))) {
      return { ...fragment, text: fragment.text.slice(overlap) };
    }
    return fragment;
  });
}

export function planBlocks(fragments, budget = blockBudget) {
  const blocks = [];
  let current = [];
  let size = 0;
  for (const fragment of withoutOverlap(fragments)) {
    if (current.length && size + fragment.text.length > budget) {
      blocks.push(current);
      current = [];
      size = 0;
    }
    current.push(fragment);
    size += fragment.text.length;
  }
  if (current.length) blocks.push(current);
  return blocks;
}

// Reintenta una llamada ante respuestas inválidas o tiempos de espera: con muchos bloques un fallo aislado no debe perder el trabajo.
export async function withRetry(task, attempts = 2) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await task(attempt);
    } catch (error) {
      lastError = error;
      // Una cancelación o un error de la solicitud (estado HTTP) no mejora al repetirse.
      if (error.code === 'task_cancelled' || error.status) break;
    }
  }
  throw lastError;
}

export const normalizeText = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Une filas de varios bloques: descarta repetidas (según la clave dada) y evita identificadores duplicados.
export function mergeRows(lists, { key, idField }) {
  const seen = new Set();
  const ids = new Set();
  const merged = [];
  for (const row of lists.flat()) {
    const signature = normalizeText(key(row));
    if (signature && seen.has(signature)) continue;
    seen.add(signature);
    let id = row[idField];
    if (typeof id === 'string' && id) {
      for (let suffix = 2; ids.has(id); suffix += 1) id = `${row[idField]}-${suffix}`;
      ids.add(id);
      merged.push(id === row[idField] ? row : { ...row, [idField]: id });
    } else {
      merged.push(row);
    }
  }
  return merged;
}

export const blockLabel = (index, total) => `bloque ${index + 1} de ${total}`;

// Reparte un porcentaje de avance entre las etapas de un proceso largo.
export function stageProgress(index, total, from, to) {
  return Math.round(from + ((to - from) * index) / Math.max(1, total));
}
