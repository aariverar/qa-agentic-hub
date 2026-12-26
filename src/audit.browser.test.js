import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('la auditoría muestra quién, qué agente, modelo, fuentes y archivos, filtra y verifica la cadena', { timeout: 60000 }, async (t) => {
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
      name: 'audit-fixture',
      resolveId(id) { return id === 'virtual:audit-test' ? '\0audit-test' : null; },
      load(id) {
        if (id !== '\0audit-test') return null;
        return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import AuditPanel from '/src/AuditPanel.jsx';
          createRoot(document.getElementById('root')).render(React.createElement(AuditPanel, {
            token: 'token-simulado', projects: [{ id: 'p1', name: 'Protecta' }],
          }));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:audit-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const queries = [];
  const entries = [
    { seq: 2, id: 'e2', at: '2026-01-02T10:00:00Z', actor: { user: 'ana', host: 'pc' }, event: 'file.changed', agent: 'automation', projectId: 'p1',
      files: [{ ruta: 'src\\test\\features\\carrito.feature', tipo: 'texto', operacion: 'crear', before: null, after: 'abcdef1234567890' }] },
    { seq: 1, id: 'e1', at: '2026-01-02T09:00:00Z', actor: { user: 'ana', host: 'pc' }, event: 'task.finished', agent: 'analyst', projectId: 'p1',
      status: 'completed', model: 'auto', modelsUsed: ['gpt-5'], calls: 4, retries: 1, durationMs: 12000, sources: [{ name: 'pagos.pdf', location: 'Página 1' }] },
  ];
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  let resets = 0;
  await page.route(/\/api\/audit/, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/audit/reset') {
      resets += 1;
      assert.deepEqual(JSON.parse(route.request().postData()), { confirm: true, reconfirm: true });
      return route.fulfill({ json: { archivedEntries: 2, archiveFile: 'C:\\archivo.jsonl' } });
    }
    if (url.pathname === '/api/audit/verify') return route.fulfill({ json: { ok: true, entries: 2, head: 'x' } });
    queries.push(url.searchParams.get('agent'));
    return route.fulfill({ json: { total: 2, entries: url.searchParams.get('agent') === 'analyst' ? [entries[1]] : entries } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  await page.getByText('Archivo modificado').waitFor();
  await page.getByText('Tarea finalizada').waitFor();
  await page.getByText('Modelo gpt-5').waitFor();
  await page.getByText('1 fuente(s)').waitFor();
  await page.getByText('ana@pc · Protecta').first().waitFor();

  await page.getByText('Ver detalle').nth(0).click();
  await page.getByText('src\\test\\features\\carrito.feature').waitFor();
  await page.getByText(/después abcdef1234/).waitFor();

  await page.locator('.audit-filter select').first().selectOption('analyst');
  await page.waitForFunction(() => document.querySelectorAll('.audit-entry').length === 1);
  assert.ok(queries.includes('analyst'));

  await page.getByRole('button', { name: 'Verificar integridad' }).click();
  await page.getByText(/Cadena de 2 registros íntegra/).waitFor();

  const dialogs = [];
  page.on('dialog', (dialog) => { dialogs.push(dialog.message()); dialog.accept(); });
  await page.getByRole('button', { name: 'Eliminar todo (archivar)' }).click();
  await page.getByText(/Se archivaron 2 registros en C:\\archivo\.jsonl/).waitFor();
  assert.equal(dialogs.length, 2, 'pide dos confirmaciones');
  assert.equal(resets, 1);
  assert.deepEqual(errors, []);
});
