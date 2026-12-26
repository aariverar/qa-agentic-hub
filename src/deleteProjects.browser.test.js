import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { autoAnswerDialogs } from './browserDialogs.js';

test('el Quality Manager elimina todos los proyectos solo tras dos confirmaciones', { timeout: 60000 }, async (t) => {
  const driver = path.resolve('framework-automation-als-main', 'WEB', '.venv', 'Lib', 'site-packages',
    'playwright', 'driver', 'package', 'index.mjs');
  try {
    await access(driver);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('Playwright del framework no está instalado.');
    return;
  }
  const { chromium } = await import(pathToFileURL(driver).href);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    if (!/executable doesn't exist/i.test(error.message)) throw error;
    t.skip('Chromium de Playwright no está instalado.');
    return;
  }
  t.after(() => browser.close());
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: 'silent',
    plugins: [{
      name: 'delete-projects-test',
      enforce: 'pre',
      resolveId(id) { return id.endsWith('OrgChart3D.jsx') ? '\0chart-stub' : null; },
      load(id) { return id === '\0chart-stub' ? 'export default function Chart() { return null; }' : null; },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer(vite.middlewares);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(10000);
  const dialogs = await autoAnswerDialogs(page);
  await page.addInitScript(() => sessionStorage.setItem('office-analyst-access', 'token-simulado'));
  let projects = [{ id: 'p1', name: 'Uno', createdAt: '2026-01-01' }, { id: 'p2', name: 'Dos', createdAt: '2026-01-01' }];
  const deletions = [];
  await page.route('**/*', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (!request.url().startsWith(origin)) await route.abort();
    else if (pathname === '/api/projects' && request.method() === 'DELETE') {
      deletions.push(request.postDataJSON());
      const result = { projects: projects.length, runs: 3, reports: 1 };
      projects = [];
      await route.fulfill({ json: result });
    } else if (pathname === '/api/activity') await route.fulfill({ json: { projects, runs: [] } });
    else if (pathname.startsWith('/api/')) await route.fulfill({ json: [] });
    else await route.continue();
  });
  await page.goto(origin);
  const button = page.getByRole('button', { name: 'Eliminar todos los proyectos' });
  await page.getByText(/2 proyectos creados en el hub/).waitFor();
  assert.equal(await button.isEnabled(), true);

  await dialogs.rejectNext();
  await button.click();
  await page.waitForFunction(() => window.__dialogs.length === 1);
  await page.waitForTimeout(300);
  assert.equal(deletions.length, 0, 'cancelar la primera confirmación no elimina nada');

  await button.click();
  await page.getByText(/Se eliminaron 2 proyectos, 3 ejecuciones y 1 Excel del hub/).waitFor();
  assert.deepEqual(deletions, [{ confirm: true, reconfirm: true }]);
  const messages = await dialogs.messages();
  assert.equal(messages.length, 3);
  assert.match(messages[1], /features, pages, objects y datos Excel ya incorporados al framework/);
  assert.match(messages[2], /Última confirmación/);
  await page.getByText(/No hay proyectos creados en el hub/).waitFor();
  assert.equal(await button.isDisabled(), true);
});
