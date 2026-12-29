import { CopilotClient } from '@microsoft/copilot-sdk';
import matter from 'gray-matter';

export async function loadAgentProfile(url, name, label) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error(`No se pudo cargar el perfil de ${label} desde GitHub (HTTP ${response.status}).`);
  const source = await response.text();
  if (source.length > 30000) throw new Error('El perfil del agente supera el tamaño permitido.');
  const profile = matter(source);
  if (profile.data.name !== name || !profile.content.trim()) {
    throw new Error(`El perfil remoto de ${label} no tiene el formato esperado.`);
  }
  return profile.content.trim();
}

export class TaskCancelledError extends Error {
  constructor(message = 'La tarea fue cancelada.') {
    super(message);
    this.name = 'TaskCancelledError';
    this.status = 409;
    this.code = 'task_cancelled';
  }
}

// Identificadores de los modelos que Copilot ofrece (para elegir un revisor distinto al autor).
export async function listAvailableModels() {
  const client = new CopilotClient({ mode: 'coding-agent' });
  try {
    await client.start();
    return (await client.listModels()).map((model) => model.id);
  } finally {
    await client.stop();
  }
}

// `tools` es la lista de herramientas permitidas por la definición del agente (hoy ninguna); `signal` permite
// cancelar: se pide a Copilot abortar el trabajo en curso y la promesa termina de inmediato con TaskCancelledError.
export async function runAgent(profile, instructions, input, { timeoutMs = 120000, model = 'auto', reasoningEffort, tools = [], customTools, skills, signal, onModel, onSkill } = {}) {
  if (signal?.aborted) throw new TaskCancelledError();
  const client = new CopilotClient({ mode: 'coding-agent' });
  let session;
  let onAbort;
  let unsubscribe;
  try {
    await client.start();
    const auth = await client.getAuthStatus();
    if (!auth.isAuthenticated) {
      throw new Error(process.env.QA_HUB_HOME
        ? 'Copilot no está autenticado. Abre «Configuración» en el menú Inicio, pega tu token de GitHub con acceso a Copilot en COPILOT_GITHUB_TOKEN, guarda y reinicia el hub.'
        : 'Copilot no está autenticado. Ejecuta GitHub Copilot CLI, inicia sesión y vuelve a intentarlo.');
    }
    session = await client.createSession({
      model,
      ...(reasoningEffort && { reasoningEffort }),
      enableConfigDiscovery: false,
      tools: { availableTools: tools, ...(customTools?.length && { definitions: customTools }) },
      // Las skills viven en una carpeta del hub (ya validada); la herramienta «skill» debe estar en `tools` para que el agente las use.
      ...(skills?.directories?.length && { skills: { directories: skills.directories, enabled: true } }),
      permissions: { onRequest: async () => ({ kind: 'reject', feedback: 'Las herramientas están deshabilitadas.' }) },
      systemMessage: { mode: 'append', content: `${profile}\n\n${instructions}` },
    });
    unsubscribe = session.on('skill.invoked', (event) => onSkill?.(event.data.name));
    const cancelled = new Promise((_, reject) => {
      onAbort = () => {
        session.abort().catch(() => {});
        reject(new TaskCancelledError());
      };
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
    });
    const answer = session.sendAndWait({ prompt: JSON.stringify(input) }, timeoutMs);
    answer.catch(() => {});
    const response = await Promise.race([answer, cancelled]);
    if (!response?.data?.content) throw new Error('Copilot no devolvió una respuesta.');
    // Con el modelo «auto», Copilot informa cuál usó realmente; se registra para la auditoría.
    if (response.data.model) onModel?.(response.data.model);
    return response.data.content;
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    unsubscribe?.();
    if (session) {
      await session.disconnect().catch(() => {});
      await client.deleteSession(session.sessionId).catch(() => {});
    }
    await client.stop();
  }
}
