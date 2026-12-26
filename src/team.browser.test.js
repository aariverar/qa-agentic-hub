import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('inicio con GitHub, miembros por proyecto, usuarios simulados, políticas y «actuar como»', { timeout: 60000 }, async (t) => {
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
      name: 'team-fixture',
      resolveId(id) { return id === 'virtual:team-test' ? '\0team-test' : null; },
      load(id) {
        if (id !== '\0team-test') return null;
        return `import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import LoginForm from '/src/auth/LoginForm.jsx';
          import TeamPanel from '/src/auth/TeamPanel.jsx';
          import { SessionProvider } from '/src/auth/session.js';
          import { ConfirmProvider } from '/src/ConfirmDialog.jsx';
          const me = { user: { login: 'owner', roleLabel: 'Administrador', capabilities: ['read', 'project:members', 'users:manage'] } };
          function Fixture() {
            const [token, setToken] = useState('');
            const [acting, setActing] = useState('');
            if (!token) return React.createElement(LoginForm, { prefix: 'analyst', intro: 'Introduce el código.', onToken: setToken });
            return React.createElement(SessionProvider, { value: { me } }, React.createElement(ConfirmProvider, null,
              React.createElement('p', { id: 'who' }, 'Conectado: ' + token),
              React.createElement('p', { id: 'acting' }, 'Actuando: ' + acting),
              React.createElement(TeamPanel, { token, projects: [{ id: 'p1', name: 'Alfa' }], onChanged: () => {}, actingAs: acting, onActAs: setActing })));
          }
          createRoot(document.getElementById('root')).render(React.createElement(Fixture));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:team-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const sent = { members: null, user: null, policy: null };
  let polls = 0;
  const roles = { admin: { label: 'Administrador', description: 'Todo.' }, qa: { label: 'QA Analyst / Test Designer', description: 'Analiza y diseña.' } };
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postData() ? JSON.parse(route.request().postData()) : null;
    if (url.pathname === '/api/auth/config') return route.fulfill({ json: { github: true, accessCode: true, multiUser: true } });
    if (url.pathname === '/api/auth/github/start') return route.fulfill({ json: { loginId: 'l1', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', interval: 1 } });
    if (url.pathname === '/api/auth/github/poll') {
      polls += 1;
      return route.fulfill({ json: polls < 2 ? { status: 'pending', interval: 1 } : { status: 'ok', token: 'sesion-github' } });
    }
    if (url.pathname === '/api/auth/directory') return route.fulfill({ json: { people: [{ id: 'owner', login: 'owner', role: 'admin' }, { id: 'u1', login: 'ana', role: 'qa' }] } });
    if (url.pathname === '/api/projects/p1/members') { sent.members = body; return route.fulfill({ json: { id: 'p1', members: body.members } }); }
    if (url.pathname === '/api/admin/policy') { sent.policy = body; return route.fulfill({ json: { separateApproval: false, accessCodeEnabled: true, githubClientId: '' } }); }
    if (url.pathname === '/api/admin/users' && route.request().method() === 'POST') { sent.user = body; return route.fulfill({ status: 201, json: { id: 'u2', ...body } }); }
    if (url.pathname === '/api/admin/users') {
      return route.fulfill({ json: { users: [{ id: 'u1', login: 'ana', name: 'Ana', role: 'qa', active: true, linked: true, simulated: false }],
        policy: { separateApproval: true, accessCodeEnabled: true, githubClientId: '' }, owner: { login: 'owner', role: 'admin' }, githubConfigured: true, roles } });
    }
    return route.fulfill({ status: 404, json: { error: 'no simulado' } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);

  await page.getByLabel('Código de acceso').waitFor();
  await page.getByRole('button', { name: 'Entrar con GitHub' }).click();
  await page.getByText('ABCD-1234').waitFor();
  await page.getByText('Conectado: sesion-github').waitFor();

  await page.getByText('Abierto: lo ve cualquier usuario').waitFor();
  await page.locator('.team-card__people label', { hasText: 'ana' }).locator('input').check();
  await page.getByRole('button', { name: 'Guardar miembros' }).click();
  await page.getByRole('button', { name: 'Guardado' }).waitFor();
  assert.deepEqual(sent.members, { members: ['u1'] });

  await page.locator('#team-login').fill('qa-demo');
  await page.locator('.team-add input[type="checkbox"]').check();
  await page.getByRole('button', { name: 'Agregar usuario' }).click();
  await page.waitForFunction(() => document.querySelector('#team-login').value === '');
  assert.deepEqual(sent.user, { login: 'qa-demo', name: '', role: 'qa', simulated: true });

  await page.locator('.team-section[aria-label="Políticas de seguridad"] input[type="checkbox"]').first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desactivar' }).click();
  await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'));
  assert.deepEqual(sent.policy, { separateApproval: false });

  await page.getByRole('button', { name: 'Actuar como' }).click();
  await page.getByText('Actuando: u1').waitFor();
  await page.getByRole('button', { name: 'Dejar de actuar' }).waitFor();
  assert.deepEqual(errors, []);
});
