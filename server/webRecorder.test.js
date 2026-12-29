import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { publicRecording, startWebRecording, validateRecordedSteps, validateRecordingUrl } from './webRecorder.js';

test('valida la grabación revisada y no acepta URLs con credenciales o parámetros', () => {
  const step = { action: 'fill', page: 'http://localhost/form', selector: '#nombre', value: 'ejemplo' };
  assert.deepEqual(validateRecordedSteps([step]), [{ ...step, frame: '', tab: 1 }]);
  assert.throws(() => validateRecordedSteps([{ ...step, page: 'http://localhost/form?token=secreto' }]), /inválidos/);
  assert.throws(() => validateRecordedSteps([{ ...step, selector: '#password', value: 'secreto' }]), /sensibles/);
  assert.doesNotThrow(() => validateRecordedSteps([{ ...step, selector: '#password', value: '[PROTEGIDO]' }]));
  assert.throws(() => validateRecordingUrl('file:///etc/passwd'), /URL/);
  assert.throws(() => validateRecordingUrl('http://usuario:clave@localhost/'), /URL/);
});

test('el vínculo con un paso del caso se conserva y solo acepta números válidos', () => {
  const step = { action: 'click', page: 'http://localhost/form', selector: '#enviar', value: '' };
  assert.equal(validateRecordedSteps([{ ...step, casoPaso: 3 }])[0].casoPaso, 3);
  assert.ok(!('casoPaso' in validateRecordedSteps([step])[0]));
  for (const casoPaso of [0, 42, 1.5, '2']) assert.throws(() => validateRecordedSteps([{ ...step, casoPaso }]), /paso del caso/);
});

test('valida validaciones: cada tipo exige lo que corresponde y no guarda valores de campos sensibles', () => {
  const base = { action: 'assert', page: 'http://localhost/form', frame: '', tab: 1, value: '' };
  const ok = validateRecordedSteps([{ ...base, selector: '#mensaje', assertion: { type: 'text', expected: 'Bienvenido' } }]);
  assert.deepEqual(ok[0].assertion, { type: 'text', expected: 'Bienvenido' });
  assert.doesNotThrow(() => validateRecordedSteps([{ ...base, selector: '#mensaje', assertion: { type: 'visible', expected: '' } }]));
  assert.doesNotThrow(() => validateRecordedSteps([{ ...base, selector: '', assertion: { type: 'url', expected: '/cuenta' } }]));
  for (const bad of [
    { ...base, selector: '#m', assertion: { type: 'text', expected: '' } },
    { ...base, selector: '#m', assertion: { type: 'visible', expected: 'algo' } },
    { ...base, selector: '#m', assertion: { type: 'inventada', expected: '' } },
    { ...base, selector: '', assertion: { type: 'visible', expected: '' } },
    { ...base, selector: '#m', assertion: { type: 'url', expected: '/x' } },
    { ...base, selector: '#password', assertion: { type: 'value', expected: 'secreto' } },
    { ...base, selector: '#m', assertion: undefined },
    { ...base, selector: '#m', value: 'x', assertion: { type: 'visible', expected: '' } },
  ]) assert.throws(() => validateRecordedSteps([bad]), /inválid|validación|sensibles|Indica|necesita|no lleva|no usa|No se validan/i);
});

test('la barra de la página graba validaciones sin registrar el clic que elige el elemento', { timeout: 30000 }, async (t) => {
  const root = path.resolve('framework-automation-als-main');
  const driver = path.join(root, 'WEB', '.venv', 'Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs');
  try {
    await access(driver);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('Playwright del framework no está instalado.');
    return;
  }
  const { chromium } = await import(pathToFileURL(driver).href);
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><meta charset="utf-8"><p id="mensaje">Bienvenido, Ana</p><input id="pin" type="password" value="secreto-no-registrar"><input id="aceptar" type="checkbox" checked><button id="guardar" disabled>Guardar</button>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  let recording;
  try {
    recording = await startWebRecording(root, `http://127.0.0.1:${server.address().port}/`, { chromium, headless: true });
  } catch (error) {
    if (!/Instala Chromium/.test(error.message)) throw error;
    t.skip('Chromium de Playwright no está instalado.');
    return;
  }
  t.after(() => recording.stop());
  const { page } = recording;
  const pick = async (selector, option) => {
    await page.locator('#__qa-recorder-bar button#pick').click();
    await page.locator(selector).click({ force: true });
    await page.locator('#__qa-recorder-bar .menu button', { hasText: option }).click();
    await page.waitForTimeout(150);
  };
  await pick('#mensaje', 'Texto:');
  await pick('#pin', 'Está visible');
  await pick('#aceptar', 'Está marcado');
  await pick('#guardar', 'Está deshabilitado');
  await recording.stop();
  const steps = publicRecording(recording).steps.filter((step) => step.action !== 'navigate');
  assert.deepEqual(steps.map((step) => [step.action, step.selector, step.assertion.type]), [
    ['assert', '#mensaje', 'text'], ['assert', '#pin', 'visible'], ['assert', '#aceptar', 'checked'], ['assert', '#guardar', 'disabled'],
  ], 'solo hay validaciones: elegir el elemento no se graba como clic');
  assert.equal(steps[0].assertion.expected, 'Bienvenido, Ana');
  assert.doesNotMatch(JSON.stringify(steps), /secreto-no-registrar/);
  assert.doesNotThrow(() => validateRecordedSteps(publicRecording(recording).steps));
});

test('propone varios localizadores por elemento y elige como principal uno que apunta a un solo elemento', { timeout: 30000 }, async (t) => {
  const root = path.resolve('framework-automation-als-main');
  const driver = path.join(root, 'WEB', '.venv', 'Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs');
  try {
    await access(driver);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('Playwright del framework no está instalado.');
    return;
  }
  const { chromium } = await import(pathToFileURL(driver).href);
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><meta charset="utf-8"><label for="correo">Correo electrónico</label><input id="correo">
      <input id="q-83921" placeholder="Buscar productos"><button data-testid="guardar">Guardar</button>
      <div><button>Aceptar</button><button>Aceptar</button></div><button id="doble">Doble</button><a href="/otra">Ver detalle</a>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  let recording;
  try {
    recording = await startWebRecording(root, `http://127.0.0.1:${server.address().port}/`, { chromium, headless: true });
  } catch (error) {
    if (!/Instala Chromium/.test(error.message)) throw error;
    t.skip('Chromium de Playwright no está instalado.');
    return;
  }
  t.after(() => recording.stop());
  await recording.page.locator('#correo').fill('ana@ejemplo.test');
  await recording.page.locator('#q-83921').fill('camiseta');
  await recording.page.getByTestId('guardar').click();
  await recording.page.getByRole('button', { name: 'Aceptar' }).first().click();
  await recording.page.locator('#doble').dblclick();
  await recording.stop();
  const steps = publicRecording(recording).steps.filter((step) => step.action !== 'navigate');

  const email = steps.find((step) => step.action === 'fill' && step.value === 'ana@ejemplo.test');
  assert.equal(email.selector, '#correo');
  assert.equal(email.label, 'Correo electrónico');
  assert.ok(email.locators.some((item) => item.kind === 'role' && item.selector === 'role=textbox[name="Correo electrónico"]' && item.unique));

  const search = steps.find((step) => step.value === 'camiseta');
  assert.match(search.selector, /^role=textbox\[name="Buscar productos"\]$/, 'un id con números largos se considera inestable');
  assert.ok(!search.locators.some((item) => item.selector.includes('q-83921') && item.kind === 'id'));
  assert.ok(search.locators.some((item) => item.kind === 'placeholder' && item.unique));

  assert.equal(steps.find((step) => step.label === 'Guardar').selector, '[data-testid="guardar"]');

  const accept = steps.find((step) => step.label === 'Aceptar');
  assert.equal(accept.locators.find((item) => item.kind === 'role').unique, false, 'dos botones con el mismo nombre no son únicos');
  assert.equal(accept.locators.find((item) => item.selector === accept.selector).unique, true, 'el principal apunta a un solo elemento');
  assert.equal(accept.locators.find((item) => item.selector === accept.selector).kind, 'css');

  assert.equal(steps.filter((step) => step.selector === '#doble').length, 1, 'un doble clic no se graba dos veces');
  assert.doesNotThrow(() => validateRecordedSteps(publicRecording(recording).steps));
});

test('graba acciones reales en una página local y protege campos sensibles', { timeout: 30000 }, async (t) => {
  const root = path.resolve('framework-automation-als-main');
  const driver = path.join(root, 'WEB', '.venv', 'Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs');
  try {
    await access(driver);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('Playwright del framework no está instalado.');
    return;
  }
  const { chromium } = await import(pathToFileURL(driver).href);
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(req.url === '/frame'
      ? '<!doctype html><button id="enmarcado">Acción en marco</button>'
      : '<!doctype html><input id="nombre"><input id="pin" type="password"><input id="largo"><input id="enviar" type="submit" value="Enviar"><iframe src="/frame"></iframe><a id="siguiente" href="/siguiente">Siguiente</a>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  let recording;
  try {
    recording = await startWebRecording(root, `http://127.0.0.1:${server.address().port}/?dato=privado#fragmento`, {
      chromium, headless: true,
    });
  } catch (error) {
    if (!/Instala Chromium/.test(error.message)) throw error;
    t.skip('Chromium de Playwright no está instalado.');
    return;
  }
  t.after(() => recording.stop());
  await recording.page.locator('#nombre').fill('dato ficticio');
  await recording.page.locator('#pin').fill('clave-ficticia-no-registrar');
  await recording.page.locator('#largo').fill('a'.repeat(1001));
  await recording.page.locator('#enviar').click();
  await recording.page.frameLocator('iframe').locator('#enmarcado').click();
  await recording.page.locator('#siguiente').click();
  await recording.stop();
  const result = publicRecording(recording);
  assert.equal(result.status, 'stopped');
  assert.equal(result.fieldTruncated, true);
  assert.equal(result.steps.find((step) => step.selector === '#largo').value.length, 1000);
  assert.ok(result.steps.some((step) => step.action === 'fill' && step.selector === '#nombre' && step.value === 'dato ficticio'));
  assert.ok(result.steps.some((step) => step.action === 'fill' && step.selector === '#pin' && step.value === '[PROTEGIDO]'));
  assert.ok(result.steps.some((step) => step.action === 'click' && step.selector === '#enviar'));
  assert.ok(result.steps.some((step) => step.action === 'click' && step.selector === '#enmarcado' && step.frame.endsWith('/frame')));
  assert.ok(result.steps.some((step) => step.action === 'navigate' && step.page.endsWith('/siguiente')));
  assert.doesNotMatch(JSON.stringify(result), /clave-ficticia-no-registrar|dato=privado|fragmento/);
  assert.doesNotThrow(() => validateRecordedSteps(result.steps));
});
