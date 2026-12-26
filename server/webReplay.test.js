import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { publicReplay, startWebReplay } from './webReplay.js';

test('reproduce el flujo en una ventana limpia con resultado por paso, localizadores alternativos, pasos omitidos y valores protegidos', { timeout: 90000 }, async (t) => {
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
  let buttonId = 'entrar';
  const cookies = [];
  const server = createServer((req, res) => {
    cookies.push(req.headers.cookie ?? '');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Set-Cookie', 'sesion=abierta; Path=/');
    res.end(`<!doctype html><meta charset="utf-8"><label for="correo">Correo electrónico</label><input id="correo">
      <label for="clave">Contraseña</label><input id="clave" type="password">
      <button id="${buttonId}" onclick="document.getElementById('mensaje').textContent='Bienvenido, Ana ' + document.getElementById('clave').value.length; this.disabled=true">Entrar</button><div id="mensaje"></div>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const at = { page: url, frame: '', tab: 1, value: '' };
  const loc = (kind, selector, unique = true) => ({ kind, selector, count: unique ? 1 : 2, unique });
  const flow = (overrides = {}) => [
    { ...at, action: 'navigate', selector: '', value: '' },
    { ...at, action: 'fill', selector: '#correo', label: 'Correo electrónico', value: 'ana@ejemplo.test' },
    { ...at, action: 'fill', selector: '#clave', label: 'Contraseña', value: '[PROTEGIDO]' },
    { ...at, action: 'click', selector: '#entrar', label: 'Entrar', timeout: 2, locators: [loc('id', '#entrar'), loc('css', 'body > button', false), loc('role', 'role=button[name="Entrar"]')] },
    { ...at, action: 'assert', selector: '#mensaje', label: 'Mensaje', timeout: 2, assertion: { type: 'contains', expected: 'Bienvenido, Ana 14' } },
    { ...at, action: 'assert', selector: '#entrar', label: 'Entrar', timeout: 2, assertion: { type: 'disabled', expected: '' }, locators: [loc('role', 'role=button[name="Entrar"]')] },
    { ...at, action: 'assert', selector: '', assertion: { type: 'url', expected: '127.0.0.1' } },
    ...(overrides.extra ?? []),
  ];
  const run = async (steps, secrets = {}) => {
    cookies.length = 0;
    const replay = await startWebReplay(root, steps, { chromium, headless: true, secrets });
    await replay.done;
    assert.equal(cookies[0], '', 'cada reproducción empieza sin cookies ni sesión previa (ventana limpia)');
    return { replay, result: publicReplay(replay) };
  };

  const ok = await run(flow(), { 2: 'clave-ficticia' });
  assert.equal(ok.result.status, 'passed', JSON.stringify(ok.result.results));
  assert.deepEqual(ok.result.results.map((item) => item.status), Array(7).fill('passed'));
  assert.ok(ok.result.results.every((item) => item.hasShot) && ok.replay.screens.size === 7, 'una captura por paso');
  assert.ok(ok.result.results.every((item) => !item.healed));
  assert.doesNotMatch(JSON.stringify(ok.result), /clave-ficticia/, 'el valor protegido no queda en el resultado');

  const missing = await run(flow());
  assert.equal(missing.result.status, 'failed');
  assert.match(missing.result.results[2].error, /Falta el valor del campo protegido/);
  assert.deepEqual(missing.result.results.slice(3).map((item) => item.status), ['not_run', 'not_run', 'not_run', 'not_run']);

  buttonId = 'otro-id';
  const healed = await run(flow(), { 2: 'clave-ficticia' });
  assert.equal(healed.result.status, 'passed', JSON.stringify(healed.result.results));
  assert.equal(healed.result.results[3].healed, true);
  assert.equal(healed.result.results[3].used, 'role=button[name="Entrar"]', 'salta el alternativo que no era único y usa el siguiente');
  buttonId = 'entrar';

  const wrong = flow();
  wrong[4] = { ...wrong[4], timeout: 1, assertion: { type: 'text', expected: 'Texto distinto' } };
  const failed = await run(wrong, { 2: 'clave-ficticia' });
  assert.equal(failed.result.status, 'failed');
  assert.match(failed.result.results[4].error, /Se esperaba el texto «Texto distinto» en «Mensaje» y se encontró «Bienvenido, Ana 14»/);
  assert.equal(failed.result.results[5].status, 'not_run');
  assert.ok(failed.result.results[4].hasShot, 'también hay captura del paso que falló');

  const skipped = flow();
  skipped[2] = { ...skipped[2], skip: true };
  skipped[4] = { ...skipped[4], assertion: { type: 'contains', expected: 'Bienvenido, Ana 0' } };
  const omitted = await run(skipped);
  assert.equal(omitted.result.status, 'passed', JSON.stringify(omitted.result.results));
  assert.equal(omitted.result.results[2].status, 'skipped');
});
