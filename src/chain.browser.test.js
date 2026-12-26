import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('red de agentes: al terminar, QA Analyst entrega su análisis a Test Designer, que arranca solo y muestra la cobertura', { timeout: 60000 }, async (t) => {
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
      name: 'chain-fixture',
      resolveId(id) { return id === 'virtual:chain-test' ? '\0chain-test' : null; },
      load(id) {
        if (id !== '\0chain-test') return null;
        return `import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import AgentWorkspace from '/src/AgentWorkspace.jsx';
          import { ConfirmProvider } from '/src/ConfirmDialog.jsx';
          const noop = () => {};
          const common = { token: 'token-simulado', onTokenChange: noop, onConnectedChange: noop, onAnalyzingChange: noop, libraryVersion: 0, onLibraryChange: noop,
            otherAnalyzing: false, onReview: noop, onActivity: noop, onProgressChange: noop, projectId: 'p1', projectName: 'Demo', trackingReady: true, runs: [] };
          function Fixture() {
            const [chain, setChain] = useState(null);
            return React.createElement(ConfirmProvider, null,
              React.createElement(AgentWorkspace, { ...common, kind: 'analyst', onChain: setChain }),
              React.createElement(AgentWorkspace, { ...common, kind: 'designer', chain, onChainConsumed: () => setChain(null) }));
          }
          createRoot(document.getElementById('root')).render(React.createElement(Fixture));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:chain-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const analystRun = '11111111-1111-4111-8111-111111111111';
  const sent = { analyst: null, designer: null };
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postData() ? JSON.parse(route.request().postData()) : null;
    if (url.pathname === '/api/documents') return route.fulfill({ json: [{ id: 'd1', name: 'doc.txt', size: 10, uploadedAt: '2026-01-01', fragments: 1 }] });
    if (url.pathname.startsWith('/api/progress/')) return route.fulfill({ json: { percent: 0, label: '', state: 'unknown', actions: {} } });
    if (url.pathname === '/api/analyst') {
      sent.analyst = body;
      return route.fulfill({ json: { answer: 'Análisis listo.', sources: [], reportId: 'r1', handoff: { requerimientos: [] }, executionId: analystRun } });
    }
    if (url.pathname === '/api/designer') {
      sent.designer = body;
      return route.fulfill({ json: { answer: 'Diseño listo.', sources: [], reportId: 'r2', usedAnalystInput: true, executionId: 'x',
        handoff: { trace: { requirements: [{ id: 'RF-1', cases: ['C1'] }, { id: 'RF-2', cases: [] }] } } } });
    }
    return route.fulfill({ status: 404, json: { error: 'no simulado' } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);

  const analyst = page.locator('.analyst-workspace[aria-label="Espacio de QA Analyst"]');
  const designer = page.locator('.analyst-workspace[aria-label="Espacio de Test Designer"]');
  await analyst.locator('textarea').fill('Analiza el ingreso');
  await analyst.getByText(/Encadenar con Test Designer/).waitFor();
  assert.equal(await analyst.locator('.analyst-consent', { hasText: 'Encadenar' }).locator('input').isChecked(), true);
  await analyst.locator('.analyst-consent', { hasText: 'Confirmo' }).locator('input').check();
  await analyst.getByRole('button', { name: 'Consultar al agente' }).click();

  await designer.getByText(/Cobertura de los requerimientos del analista: 1 de 2 · sin casos: RF-2/).waitFor();
  assert.equal(sent.analyst.projectId, 'p1');
  assert.equal(sent.designer.analystRunId, analystRun);
  assert.equal(sent.designer.allowPending, true);
  assert.equal(sent.designer.consent, true);
  assert.deepEqual(sent.designer.documentIds, ['d1']);
  assert.match(sent.designer.question, /Consulta original del análisis: Analiza el ingreso/);
  await designer.getByText(/encadenado automáticamente desde QA Analyst/).waitFor();
  await analyst.getByText(/Test Designer arranca solo/).waitFor();
  assert.deepEqual(errors, []);
});
