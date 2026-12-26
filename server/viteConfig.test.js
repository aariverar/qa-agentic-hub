import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('Vite vigila la aplicación pero no los reportes del framework', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-vite-watch-'));
  let server;
  t.after(async () => {
    if (server) await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const source = path.join(root, 'src');
  const reports = path.join(root, 'framework-automation-als-main', 'WEB', 'src', 'test', 'reports');
  await mkdir(source, { recursive: true });
  await mkdir(reports, { recursive: true });
  await writeFile(path.join(source, 'app.js'), 'export default 1;');
  await writeFile(path.join(reports, 'evidencia.docx'), 'simulada');

  server = await createServer({
    root,
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  await new Promise((resolve) => setTimeout(resolve, 500));

  const watched = Object.keys(server.watcher.getWatched()).map((entry) => path.normalize(entry));
  assert.ok(watched.includes(source), 'Vite debe seguir vigilando el código de la aplicación');
  assert.ok(!watched.some((entry) => entry === reports || entry.startsWith(`${path.join(root, 'framework-automation-als-main')}${path.sep}`)),
    'Vite no debe vigilar el contenido del framework');
});
