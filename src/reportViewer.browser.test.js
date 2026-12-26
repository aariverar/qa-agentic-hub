import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('abre el informe aislado en otra pestaña con sus recursos', { timeout: 30000 }, async (t) => {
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
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  } catch (error) {
    if (!/executable doesn't exist|chrome distribution .* is not found/i.test(error.message)) throw error;
    t.skip('Google Chrome no está disponible.');
    return;
  }
  t.after(() => browser.close());
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    logLevel: 'silent',
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><button>Abrir informe</button>');
    } else {
      vite.middlewares(req, res);
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  await page.evaluate(async () => {
    const { openReport } = await import('/src/reportViewer.js');
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='), (char) => char.charCodeAt(0));
    const files = {
      'overview-features.html': '<html><body><h1>Informe simulado</h1><a href="report-feature-1.html">Detalle</a><script>window.injected=true</script></body></html>',
      'report-feature-1.html': '<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Detalle simulado</h1><img src="screenshots/captura.png"><a href="overview-features.html">Volver</a></body></html>',
      'main.js': 'document.addEventListener("DOMContentLoaded", () => {});',
      'style.css': 'h1 { color: rgb(10, 20, 30); }',
      'screenshots/captura.png': png,
    };
    const names = Object.keys(files);
    window.fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/report-assets')) {
        return new Response(JSON.stringify(names.map((name, id) => ({ name, id: String(id) }))), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const id = Number(url.split('/').pop());
      if (!Number.isInteger(id) || !names[id]) throw new Error('Solicitud no simulada.');
      const type = names[id].endsWith('.png') ? 'image/png' : names[id].endsWith('.css') ? 'text/css' : 'text/plain';
      return new Response(files[names[id]], { headers: { 'Content-Type': type } });
    };
    document.querySelector('button').onclick = async () => {
      const popup = window.open('', '_blank');
      popup.opener = null;
      const listen = popup.addEventListener.bind(popup);
      popup.addEventListener = (type, listener, ...options) => {
        if (type !== 'message') return listen(type, listener, ...options);
        return listen(type, (event) => {
          if (event.data?.type === 'qa-report-ready') {
            event.source.postMessage({
              type: 'qa-report-init', nonce: 'incorrecto',
              pages: { 'overview-features.html': '<h1>Informe ajeno</h1>' },
              assets: {}, css: '', scripts: [],
            }, '*');
            setTimeout(() => listener(event), 100);
          } else listener(event);
        }, ...options);
      };
      await openReport(popup, 'simulado', 'token');
    };
  });
  const opening = page.waitForEvent('popup');
  await page.getByText('Abrir informe').click();
  const popup = await opening;
  const report = popup.frameLocator('iframe[title="Informe de ejecución"]');
  await report.getByRole('heading', { name: 'Informe simulado' }).waitFor({ timeout: 8000 });
  assert.equal(await popup.evaluate(() => window.opener), null);
  assert.equal(await report.locator('body').evaluate(() => Boolean(window.injected)), false);
  await report.getByRole('link', { name: 'Detalle' }).click();
  const heading = report.getByRole('heading', { name: 'Detalle simulado' });
  await heading.waitFor();
  await heading.evaluate((element) => new Promise((resolve, reject) => {
    const deadline = Date.now() + 5000;
    const check = () => {
      if (getComputedStyle(element).color === 'rgb(10, 20, 30)') resolve();
      else if (Date.now() >= deadline) reject(new Error('El estilo del informe no se cargó.'));
      else setTimeout(check, 50);
    };
    check();
  }));
  assert.equal(await heading.evaluate((element) => getComputedStyle(element).color), 'rgb(10, 20, 30)');
  await report.locator('img').evaluate((image) => image.decode());
  assert.equal(await report.locator('img').evaluate((image) => image.naturalWidth), 1);
  await report.getByRole('link', { name: 'Volver' }).click();
  await report.getByRole('heading', { name: 'Informe simulado' }).waitFor();
});
