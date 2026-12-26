import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('navega al mapa Archify en escritorio y móvil sin perder el borrador del agente', { timeout: 60000 }, async (t) => {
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
      name: 'executive-overview-test',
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
  const errors = [];
  const diagramExternalRequests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (!request.url().startsWith(origin)) {
      if (request.frame().url().endsWith('/arquitectura-proyecto.html')) diagramExternalRequests.push(request.url());
      await route.abort();
    } else if (new URL(request.url()).pathname.startsWith('/api/')) {
      await route.fulfill({ json: { profiles: [], projects: [], runs: [] } });
    } else await route.continue();
  });
  await page.goto(origin);
  const panel = page.locator('.details-panel');
  const resizer = page.getByRole('separator', { name: /Cambiar el ancho del perfil/ });
  const panelWidth = async () => Math.round((await panel.boundingBox()).width);
  const initialWidth = await panelWidth();
  const handle = await resizer.boundingBox();
  const dragY = handle.y + 300;
  await page.mouse.move(handle.x + handle.width / 2, dragY);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 - 100, dragY, { steps: 5 });
  await page.mouse.up();
  assert.ok(Math.abs(await panelWidth() - (initialWidth + 100)) <= 2);
  await page.reload();
  assert.ok(Math.abs(await panelWidth() - (initialWidth + 100)) <= 2);
  await resizer.focus();
  await page.keyboard.press('ArrowRight');
  assert.ok(Math.abs(await panelWidth() - (initialWidth + 76)) <= 2);
  await page.keyboard.press('Home');
  assert.ok(Math.abs(await panelWidth() - initialWidth) <= 2);
  const limit = await resizer.boundingBox();
  await page.mouse.move(limit.x + limit.width / 2, dragY);
  await page.mouse.down();
  await page.mouse.move(0, dragY, { steps: 5 });
  await page.mouse.up();
  assert.ok(await panelWidth() <= 900);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await resizer.focus();
  await page.keyboard.press('Home');
  await page.locator('.agent-list').getByRole('button', { name: 'QA Intelligence', exact: true }).click();
  await page.locator('#intelligence-token').fill('borrador-de-prueba');
  await page.getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('button', { name: 'Mapa Hub', exact: true }).click();
  await page.getByRole('heading', { name: 'Mapa interactivo del proyecto', exact: true }).waitFor();
  assert.equal(await page.locator('.details-panel').isVisible(), false);
  const diagram = page.frameLocator('iframe[title="Arquitectura gerencial del proyecto con Archify"]');
  await diagram.locator('#node-automation').waitFor();
  await diagram.locator('#node-automation').click();
  assert.equal(await diagram.locator('#node-automation').getAttribute('aria-pressed'), 'true');
  const before = await diagram.locator('#node-automation').evaluate((element) => element.getBoundingClientRect().width);
  await diagram.getByRole('button', { name: 'Acercar', exact: true }).click();
  const frame = await (await page.locator('iframe').elementHandle()).contentFrame();
  await frame.waitForFunction((width) => document.querySelector('#node-automation').getBoundingClientRect().width > width, before);
  const link = page.getByRole('link', { name: 'Abrir diagrama completo en otra pestaña' });
  assert.equal(await link.getAttribute('href'), '/arquitectura-proyecto.html');
  await page.getByRole('button', { name: /Neural Hub/ }).click();
  await page.locator('.agent-list').getByRole('button', { name: 'QA Intelligence', exact: true }).click();
  assert.equal(await page.locator('#intelligence-token').inputValue(), 'borrador-de-prueba');
  await page.setViewportSize({ width: 375, height: 812 });
  const navigation = page.getByRole('navigation', { name: 'Navegación principal' });
  assert.equal(await navigation.isVisible(), true);
  await navigation.getByRole('button', { name: 'Mapa Hub', exact: true }).click();
  await diagram.locator('#node-automation').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await page.locator('iframe').evaluate((element) => element.getBoundingClientRect().width <= innerWidth), true);
  await diagram.getByRole('button', { name: 'Acercar', exact: true }).click();
  assert.deepEqual(diagramExternalRequests, []);
  assert.deepEqual(errors, []);
});
