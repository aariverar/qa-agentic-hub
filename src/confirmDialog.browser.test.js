import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('el cuadro de confirmación propio responde a botones, Escape y clic fuera, y cuida el foco', { timeout: 60000 }, async (t) => {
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
      name: 'confirm-fixture',
      resolveId(id) { return id === 'virtual:confirm-test' ? '\0confirm-test' : null; },
      load(id) {
        if (id !== '\0confirm-test') return null;
        return `import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import { ConfirmProvider, useConfirm } from '/src/ConfirmDialog.jsx';
          function Fixture() {
            const confirm = useConfirm();
            const [answer, setAnswer] = useState('sin respuesta');
            return React.createElement('div', null,
              React.createElement('button', { onClick: async () => setAnswer(String(await confirm({ title: 'Eliminar documento', tone: 'danger', confirmLabel: 'Eliminar',
                message: '¿Eliminar "a.pdf"?', details: ['Se borra la copia local.'] }))) }, 'Abrir peligro'),
              React.createElement('button', { onClick: async () => setAnswer(String(await confirm({ title: 'Ejecutar', message: 'Se ejecutará.' }))) }, 'Abrir normal'),
              React.createElement('output', null, answer));
          }
          createRoot(document.getElementById('root')).render(React.createElement(ConfirmProvider, null, React.createElement(Fixture)));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><body style="background:#0b1118"><div id="root"></div><script type="module" src="/@id/virtual:confirm-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.setDefaultTimeout(20000);
  let nativeDialogs = 0;
  page.on('dialog', (dialog) => { nativeDialogs++; return dialog.dismiss(); });
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  const dialog = page.getByRole('alertdialog', { name: 'Eliminar documento' });
  const answer = page.locator('output');

  await page.getByRole('button', { name: 'Abrir peligro' }).click();
  await dialog.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Cancelar');
  if (process.env.CONFIRM_SHOT) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: process.env.CONFIRM_SHOT });
  }
  assert.match(await dialog.innerText(), /¿Eliminar "a\.pdf"\?[\s\S]*Se borra la copia local\./);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Eliminar');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Cancelar');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await answer.innerText(), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Abrir peligro');

  await page.getByRole('button', { name: 'Abrir peligro' }).click();
  await dialog.waitFor();
  await page.mouse.click(5, 5);
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await answer.innerText(), 'false');

  await page.getByRole('button', { name: 'Abrir peligro' }).click();
  await dialog.getByRole('button', { name: 'Eliminar' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await answer.innerText(), 'true');

  await page.getByRole('button', { name: 'Abrir normal' }).click();
  await page.getByRole('alertdialog', { name: 'Ejecutar' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Continuar');
  await page.keyboard.press('Enter');
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  assert.equal(await answer.innerText(), 'true');
  assert.equal(nativeDialogs, 0);
});
