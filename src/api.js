// El administrador puede actuar como otro usuario para probar el flujo; se envía en cada solicitud y el servidor lo audita.
let actingAs = typeof sessionStorage === 'undefined' ? '' : sessionStorage.getItem('office-act-as') || '';
export const getActingAs = () => actingAs;
export function setActingAs(id) {
  actingAs = id || '';
  if (typeof sessionStorage === 'undefined') return;
  if (actingAs) sessionStorage.setItem('office-act-as', actingAs);
  else sessionStorage.removeItem('office-act-as');
}

export async function request(path, token, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}`, ...(actingAs && { 'X-Act-As': actingAs }) },
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('No se pudo conectar con el servidor local. Comprueba que npm run dev siga activo. Si había una ejecución en curso, revisa Indicadores antes de repetirla.');
    }
    throw error;
  }
  if (!response.ok) {
    let message = `Error del servidor (${response.status}).`;
    let cancelled = false;
    if (response.headers.get('content-type')?.includes('application/json')) {
      const body = await response.json();
      message = body.error || message;
      cancelled = body.code === 'task_cancelled';
    }
    const error = new Error(message);
    error.status = response.status;
    error.cancelled = cancelled;
    throw error;
  }
  return response;
}

export async function readExecutionStream(response, onEvent) {
  if (!response.headers.get('content-type')?.includes('application/x-ndjson')) {
    throw new Error('El servidor no admite la consola en vivo. Reinicia npm run dev y revisa Indicadores antes de repetir la ejecución.');
  }
  if (!response.body) throw new Error('El servidor no proporcionó la consola de ejecución.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result;
  const consume = (line) => {
    if (!line) return;
    let event;
    try { event = JSON.parse(line); } catch { throw new Error('La consola recibió datos inválidos.'); }
    if (event.type === 'error') throw new Error(event.message || 'La ejecución falló en el servidor.');
    if (event.type === 'result') result = event.result;
    onEvent(event);
  };
  while (true) {
    let chunk;
    try { chunk = await reader.read(); } catch (error) {
      if (error instanceof TypeError) throw new Error('Se interrumpió la conexión con la consola. La ejecución podría continuar; revisa Indicadores antes de repetirla.');
      throw error;
    }
    const { value, done } = chunk;
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) consume(line);
    if (done) break;
    if (buffer.length > 200000) throw new Error('La consola recibió un mensaje demasiado grande.');
  }
  if (buffer) consume(buffer);
  if (!result) throw new Error('Se interrumpió la conexión antes del resultado. La ejecución podría continuar; revisa Indicadores antes de repetirla.');
  return result;
}
