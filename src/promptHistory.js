const profiles = {
  analyst: { repository: 'aariverar/agente-qa-analist', path: '.github/agents/qa-analist.agent.md' },
  designer: { repository: 'aariverar/agente-test-designer', path: '.github/agents/Test-Designer.agent.md' },
};
export const promptPageSize = 20;

function getProfile(agent) {
  if (!Object.hasOwn(profiles, agent)) throw new Error('Agente no disponible.');
  return profiles[agent];
}

async function get(url, signal) {
  let response;
  try {
    response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('No se pudo conectar con GitHub. Comprueba tu conexión e inténtalo de nuevo.');
  }
  if (!response.ok) {
    const hint = response.status === 403 || response.status === 429
      ? ' GitHub puede estar limitando las consultas; inténtalo más tarde.'
      : '';
    throw new Error(`GitHub respondió con error HTTP ${response.status}.${hint}`);
  }
  return response;
}

export async function fetchPromptVersions(page, signal, agent = 'analyst') {
  if (!Number.isSafeInteger(page) || page < 1) throw new Error('Página de historial inválida.');
  const { repository, path: profilePath } = getProfile(agent);
  const params = new URLSearchParams({ sha: 'main', path: profilePath, per_page: String(promptPageSize), page: String(page) });
  const response = await get(`https://api.github.com/repos/${repository}/commits?${params}`, signal);
  const commits = await response.json();
  if (!Array.isArray(commits) || commits.some((item) => (
    !/^[0-9a-f]{40}$/i.test(item?.sha || '')
    || typeof item.commit?.message !== 'string'
    || typeof item.commit?.committer?.date !== 'string'
    || typeof item.commit?.author?.name !== 'string'
  ))) {
    throw new Error('GitHub devolvió un historial de versiones inválido.');
  }
  return commits.map((item) => ({
    sha: item.sha,
    message: item.commit.message.split('\n')[0],
    date: item.commit.committer.date,
    author: item.commit.author.name,
  }));
}

export async function fetchPromptContent(revision, signal, agent = 'analyst') {
  if (revision !== 'main' && !/^[0-9a-f]{40}$/i.test(revision)) {
    throw new Error('Versión de prompt inválida.');
  }
  const { repository, path: profilePath } = getProfile(agent);
  const response = await get(`https://raw.githubusercontent.com/${repository}/${revision}/${profilePath}`, signal);
  const content = await response.text();
  if (!content.trim() || content.length > 30000) throw new Error('El archivo del prompt está vacío o supera el tamaño permitido.');
  return content;
}
