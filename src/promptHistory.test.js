import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchPromptContent, fetchPromptVersions } from './promptHistory.js';

const sha = 'a'.repeat(40);

test('consulta la página de versiones del archivo y conserva sus metadatos', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json([{
    sha,
    commit: { message: 'Ajustar alcance\nDetalles', author: { name: 'Autora' }, committer: { date: '2026-01-01T10:00:00Z' } },
  }]));
  const result = await fetchPromptVersions(2);
  assert.deepEqual(result, [{ sha, message: 'Ajustar alcance', author: 'Autora', date: '2026-01-01T10:00:00Z' }]);
  const url = new URL(fetchMock.mock.calls[0].arguments[0]);
  assert.equal(url.searchParams.get('path'), '.github/agents/qa-analist.agent.md');
  assert.equal(url.searchParams.get('page'), '2');
  assert.equal(fetchMock.mock.calls[0].arguments[1].credentials, 'omit');
});

test('obtiene el contenido de una versión válida y rechaza referencias arbitrarias', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('Prompt de prueba'));
  assert.equal(await fetchPromptContent(sha), 'Prompt de prueba');
  assert.match(fetchMock.mock.calls[0].arguments[0], new RegExp(`/${sha}/`));
  await assert.rejects(() => fetchPromptContent('../main'), /Versión de prompt inválida/);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('consulta el perfil de Test Designer sin aceptar agentes arbitrarios', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('Perfil de prueba'));
  await fetchPromptContent('main', undefined, 'designer');
  assert.match(fetchMock.mock.calls[0].arguments[0], /agente-test-designer\/main\/\.github\/agents\/Test-Designer\.agent\.md$/);
  await assert.rejects(() => fetchPromptContent('main', undefined, 'otro'), /Agente no disponible/);
});

test('informa los errores de GitHub y rechaza historiales inválidos', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 403 }));
  await assert.rejects(() => fetchPromptVersions(1), /HTTP 403.*limitando/);
  fetchMock.mock.mockImplementation(async () => Response.json([{ sha: 'incorrecto' }]));
  await assert.rejects(() => fetchPromptVersions(1), /historial de versiones inválido/);
  await assert.rejects(() => fetchPromptVersions(0), /Página de historial inválida/);
});
