import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { autoAnswerDialogs } from './browserDialogs.js';

test('permite revisar y enviar una grabación sin diseño aprobado', { timeout: 30000 }, async (t) => {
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
      name: 'automation-recorder-test-fixture',
      resolveId(id) { return id === 'virtual:automation-test' ? '\0automation-test' : null; },
      load(id) {
        if (id !== '\0automation-test') return null;
        return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import AutomationWorkspace from '/src/AutomationWorkspace.jsx';
          import { ConfirmProvider } from '/src/ConfirmDialog.jsx';
          const root = createRoot(document.getElementById('root'));
          window.renderFixture = (projectId, token = 'token-simulado') => root.render(React.createElement(ConfirmProvider, null, React.createElement(AutomationWorkspace, {
            kind: 'automation', token, projectId, projectName: 'Proyecto',
            runs: [], onActivity() {}, onReview() {}, onBusyChange() {}
          })));
          window.renderFixture('proyecto');`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:automation-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage();
  await page.setViewportSize({ width: 375, height: 700 });
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => console.error('Error en la interfaz de prueba:', error.message));
  const dialogs = await autoAnswerDialogs(page);
  const steps = Array.from({ length: 12 }, (_, index) => ({
    action: 'fill', page: 'http://example.test/', frame: '', tab: 1, selector: `#nombre${index}`, value: 'original',
  }));
  let submission;
  let submissions = 0;
  let reviewSubmission;
  let flowExecution;
  const reviewSubmissions = [];
  let savedRecording = null;
  let recordingStarts = 0;
  const siguientesPasos = [{ tipo: 'grabar', paso: 'Selección y carrito', motivo: 'Falta observar la opción elegida.',
    acciones: ['Abrir el producto desde la búsqueda.', 'Elegir la opción y abrir el carrito.'],
    verificacion: 'Confirmar por escrito producto y cantidad esperados.' }];
  const changes = [
    { id: 'hoja', tipo: 'excel', ruta: 'Data.xlsx', operacion: 'crear hoja', motivo: 'Preparar datos',
      status: 'pending', validacion: { ok: true, message: 'Verificado' }, hojas: [{ hoja: 'Busqueda', crear: true, columnas: ['Ejecutar'] }] },
    { id: 'columna', tipo: 'excel', ruta: 'Data.xlsx', operacion: 'agregar columna', motivo: 'Preparar datos',
      status: 'pending', dependeDe: 'hoja', validacion: { ok: true, message: 'Verificado' }, hojas: [{ hoja: 'Busqueda', columnas: ['busqueda'] }] },
    { id: 'codigo', tipo: 'texto', ruta: 'src\\test\\features\\steps\\nuevo.py', operacion: 'crear', motivo: 'Agregar pasos',
      status: 'pending', validacion: { ok: false, message: 'Detalle de error de sintaxis' }, diff: 'comparativo' },
  ];
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/automation/recordings/current') {
      await route.fulfill({ json: savedRecording });
    } else if (url.pathname === '/api/automation/recordings/start') {
      recordingStarts++;
      savedRecording = { id: 'grabacion', status: 'recording', steps, truncated: false };
      await route.fulfill({ json: savedRecording, status: 201 });
    } else if (url.pathname.endsWith('/stop')) {
      savedRecording = { id: 'grabacion', status: 'stopped', steps, truncated: false };
      await route.fulfill({ json: savedRecording });
    } else if (url.pathname === '/api/automation' && request.method() === 'POST') {
      submission = request.postDataJSON();
      submissions++;
      await route.fulfill({ json: {
        answer: 'Propuesta simulada', changes: submissions === 1 ? [] : submissions === 2 ? changes : changes.slice(0, 2),
        proposalId: 'propuesta', consulted: [], excel: null, files: [], planDatos: 'Plan ficticio de datos',
        siguientesPasos,
        testable: submissions === 3,
        alignment: { estado: 'analizado', comprobados: 3, alcance: 'features propuestos',
          problemas: [{ archivo: 'ejemplo.feature', tipo: 'when', paso: 'Agregar producto', problema: 'sin coincidencia estática' }],
          limitaciones: [], omitidos: 0,
          gherkin: [{ archivoSteps: 'steps_carrito.py', paso: 'Buscar producto', referencias: [] }], gherkinOmitidos: 0 },
      } });
    } else if (url.pathname === '/api/automation/proposals/propuesta/changes/hoja/apply') {
      await route.fulfill({ json: { ...changes[0], status: 'applied' } });
    } else if (url.pathname === '/api/automation/proposals/propuesta/changes/columna/apply') {
      await route.fulfill({ json: { ...changes[1], status: 'applied' } });
    } else if (url.pathname === '/api/automation/proposals/propuesta/test-plan') {
      await route.fulfill({ json: { designerRunId: null, selections: [{ scenarioId: 'a'.repeat(64), caseIds: ['b'.repeat(64)] }],
        scenarios: [{ name: 'Flujo grabado', sheet: 'Flujo', cases: [{ name: 'Caso 1', index: 1, execution: 'NO' }] }] } });
    } else if (url.pathname === '/api/executor/web') {
      flowExecution = request.postDataJSON();
      await route.fulfill({ contentType: 'application/x-ndjson', body: [
        { type: 'start', executionId: 'ejecucion' },
        { type: 'output', text: 'Salida simulada del flujo\n' },
        { type: 'result', result: { executionId: 'ejecucion', exitCode: 0, signal: null, output: 'Salida simulada del flujo\n', evidence: [],
          verification: { status: 'aprobado', expectedScenarios: 1, summary: { scenarios: { passed: 1, failed: 0, skipped: 0, undefined: 0, untested: 0 },
            steps: { passed: 4, failed: 0, skipped: 0, undefined: 0, untested: 0 } } } } },
      ].map((event) => JSON.stringify(event)).join('\n') + '\n' });
    } else if (url.pathname === '/api/automation/review') {
      reviewSubmission = request.postDataJSON();
      reviewSubmissions.push(reviewSubmission);
      if (reviewSubmission.messages?.at(-1).content === 'provocar error') {
        await route.fulfill({ status: 503, json: { error: 'Error simulado de revisión' } });
        return;
      }
      await route.fulfill({ json: {
        mode: 'review', answer: reviewSubmission.messages ? `Respuesta específica ${reviewSubmissions.length}` : 'Hallazgo simulado',
        proposalId: 'revision', consulted: [], excel: null, files: [],
        siguientesPasos,
        changes: [{ id: 'eliminar', tipo: 'eliminar', ruta: 'src\\test\\features\\steps\\obsoleto.py', operacion: 'eliminar',
          motivo: 'Paso sin implementación', impacto: 'Puede afectar otros escenarios.', diff: '-anterior',
          status: 'pending', validacion: { ok: true, message: 'Revisa dependencias.' } }],
      } });
    } else if (url.pathname === '/api/automation/proposals/revision/changes/eliminar/apply') {
      await route.fulfill({ json: { id: 'eliminar', tipo: 'eliminar', ruta: 'src\\test\\features\\steps\\obsoleto.py',
        operacion: 'eliminar', motivo: 'Paso sin implementación', impacto: 'Puede afectar otros escenarios.', diff: '-anterior',
        status: 'applied', backup: 'copia.backup', validacion: { ok: true, message: 'Revisa dependencias.' } } });
    } else {
      await route.fulfill({ status: 404, json: { error: 'Solicitud inesperada' } });
    }
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  const submit = page.getByRole('button', { name: 'Analizar y preparar propuesta' });
  await page.getByLabel('URL de la aplicación').fill('http://example.test/');
  await page.getByRole('button', { name: 'Iniciar grabación' }).click();
  await page.getByRole('button', { name: 'Detener y revisar' }).click();
  await page.locator('.automation-recorder__step > summary').first().click();
  await page.getByLabel('Dato observado').first().waitFor();
  assert.equal(await page.locator('.automation-recorder__steps').evaluate((element) => element.scrollHeight > element.clientHeight && element.clientHeight <= 300), true);
  await page.reload();
  await page.locator('.automation-recorder__step > summary').first().click();
  await page.getByLabel('Dato observado').first().fill('dato ficticio revisado');
  await page.getByText('Revisé los pasos, selectores y datos').click();
  await page.getByText('Autorizo enviar a Copilot').click();
  assert.equal(await submit.isEnabled(), true);
  assert.equal(await page.getByText('Resultado esperado', { exact: false }).count(), 0);
  await submit.click();
  await page.getByText('Propuesta simulada').waitFor();
  await page.getByText('Agregar producto — sin coincidencia estática', { exact: false }).waitFor();
  await page.getByText('Escenarios asociados a los steps', { exact: true }).click();
  assert.equal(await page.getByText('sin escenario asociado; la propuesta necesita un .feature', { exact: false }).isVisible(), true);
  await page.getByText('Plan de datos Excel').click();
  assert.equal(await page.getByText('Plan ficticio de datos').isVisible(), true);
  assert.equal(submission.designerRunId, null);
  assert.equal(submission.recordingReviewed, true);
  assert.equal(submission.recordedSteps[0].value, 'dato ficticio revisado');
  assert.equal(submission.expectedResult, undefined);
  await page.getByRole('button', { name: 'Preparar nueva grabación' }).click();
  const guide = page.getByLabel('Guía para completar la grabación');
  await guide.getByText('Tramo que falta: Selección y carrito').waitFor();
  assert.match(await page.getByLabel('Información adicional para el agente (opcional)').inputValue(), /Falta observar la opción/);
  assert.equal(recordingStarts, 1);
  assert.equal(submissions, 1);
  assert.equal(await submit.isDisabled(), true);
  await page.getByText('Autorizo enviar a Copilot').click();
  await page.getByLabel('Respuesta a las preguntas del agente').fill('Debe mostrarse el resultado esperado.');
  await page.getByRole('button', { name: 'Volver a generar propuesta' }).click();
  await page.getByText('CREAR HOJA · Data.xlsx').waitFor();
  const summary = page.getByLabel('Resumen de componentes de la propuesta');
  await summary.locator('summary').click();
  assert.match(await summary.innerText(), /Feature: sin cambios propuestos/);
  assert.match(await summary.innerText(), /Excel: Data.xlsx \(pendiente de aprobación\)/);
  assert.match(await summary.innerText(), /no verifica que el flujo esté completo/);
  assert.equal(submission.additionalContext, 'Debe mostrarse el resultado esperado.');
  const first = page.locator('article').filter({ has: page.getByText('CREAR HOJA · Data.xlsx', { exact: true }) });
  const second = page.locator('article').filter({ has: page.getByText('AGREGAR COLUMNA · Data.xlsx', { exact: true }) });
  const invalid = page.locator('article').filter({ has: page.getByText('CREAR · src\\test\\features\\steps\\nuevo.py', { exact: true }) });
  assert.equal(await first.getByText('Verificado', { exact: true }).isVisible(), false);
  await first.getByText('Validación correcta · ver detalle').click();
  assert.equal(await first.getByText('Verificado', { exact: true }).isVisible(), true);
  assert.equal(await invalid.getByRole('alert').innerText(), 'Detalle de error de sintaxis');
  assert.equal(await invalid.getByRole('button', { name: 'Aprobar y aplicar este cambio' }).isDisabled(), true);
  assert.equal(await page.getByLabel('Espacio de Automation Engineer').evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  assert.equal(await second.getByRole('button', { name: 'Aprobar y aplicar este cambio' }).isDisabled(), true);
  await first.getByRole('button', { name: 'Aprobar y aplicar este cambio' }).click();
  await first.getByText('Aplicado.').waitFor();
  assert.match(await summary.innerText(), /Excel: Data.xlsx \(aplicado\)/);
  assert.equal(await second.getByRole('button', { name: 'Aprobar y aplicar este cambio' }).isEnabled(), true);
  await page.getByRole('button', { name: 'Volver a generar propuesta' }).click();
  await page.getByText('Propuesta incompleta: solo contiene cambios Excel', { exact: false }).waitFor();
  const flow = page.locator('[aria-label="Probar flujo"]');
  const runFlow = flow.getByRole('button', { name: 'Probar flujo' });
  await flow.getByText('Faltan 2 cambio(s) por aprobar', { exact: false }).waitFor();
  await flow.getByText('Confirmo que revisé el ambiente').click();
  assert.equal(await runFlow.isDisabled(), true);
  for (const title of ['CREAR HOJA · Data.xlsx', 'AGREGAR COLUMNA · Data.xlsx']) {
    const article = page.locator('article').filter({ has: page.getByText(title, { exact: true }) });
    await article.getByRole('button', { name: 'Aprobar y aplicar este cambio' }).click();
    await article.getByText('Aplicado.').waitFor();
  }
  assert.equal(await runFlow.isEnabled(), true);
  await runFlow.click();
  await flow.getByText('Flujo verificado: 1 de 1 caso(s) pasaron', { exact: false }).waitFor();
  assert.ok((await dialogs.messages()).some((message) => message.includes('Se probará el flujo completo: 1 escenario(s) y 1 caso(s)')
    && message.includes('Ejecutar=NO')));
  assert.deepEqual(flowExecution, { projectId: 'proyecto', selections: [{ scenarioId: 'a'.repeat(64), caseIds: ['b'.repeat(64)] }], confirm: true });
  assert.match(await flow.getByLabel('Consola de la prueba del flujo').innerText(), /Iniciando ejecución…\s+Salida simulada del flujo/);
  const review = page.getByRole('button', { name: 'Revisar Incosistencias de Framework' });
  const sendReview = page.getByRole('button', { name: 'Enviar solicitud' });
  const chat = page.getByRole('log', { name: 'Chat de revisión del framework' });
  const chatInput = page.getByLabel('Solicitar cambios específicos');
  await chatInput.fill('Revisa los pasos del carrito.');
  assert.equal(await sendReview.isDisabled(), true);
  assert.equal(await review.isDisabled(), true);
  await page.getByText('Autorizo enviar ese código a Copilot').click();
  await review.click();
  await chat.getByText('Hallazgo simulado').waitFor();
  assert.deepEqual(reviewSubmission, { projectId: 'proyecto', consent: true, flowProposalId: 'propuesta' });
  assert.equal(await page.getByText('Puede afectar otros escenarios.', { exact: false }).isVisible(), true);
  await page.getByRole('button', { name: 'Aprobar eliminación' }).click();
  await page.getByText('Eliminado.', { exact: true }).waitFor();
  assert.ok((await dialogs.messages()).some((message) => message.includes('Se eliminará') && message.includes('copia de seguridad')));
  await sendReview.click();
  await chat.getByText('Respuesta específica 2').waitFor();
  assert.deepEqual(reviewSubmission.messages, [
    { role: 'user', content: 'Revisar inconsistencias del framework WEB.' },
    { role: 'assistant', content: 'Hallazgo simulado' },
    { role: 'user', content: 'Revisa los pasos del carrito.' },
  ]);
  assert.equal(await page.getByRole('button', { name: 'Aprobar eliminación' }).isEnabled(), true);
  await chatInput.fill('Cancelar cambio');
  await dialogs.rejectNext();
  await sendReview.click();
  assert.equal(reviewSubmissions.length, 2);
  assert.equal(await chatInput.inputValue(), 'Cancelar cambio');
  assert.equal(await chat.getByText('Respuesta específica 2').isVisible(), true);
  await chatInput.fill('provocar error');
  await sendReview.click();
  await page.getByRole('alert').filter({ hasText: 'Error simulado de revisión' }).waitFor();
  assert.equal(await chatInput.inputValue(), 'provocar error');
  assert.equal(await chat.getByText('Respuesta específica 2').isVisible(), true);
  assert.equal(await page.getByRole('button', { name: 'Aprobar eliminación' }).isEnabled(), true);
  await chatInput.fill('Ajusta también la página.');
  await sendReview.click();
  await chat.getByText('Respuesta específica 4').waitFor();
  assert.equal(reviewSubmission.messages.at(-2).content, 'Respuesta específica 2');
  assert.equal(reviewSubmission.messages.at(-1).content, 'Ajusta también la página.');
  assert.ok((await dialogs.messages()).some((message) => message.includes('reemplazará la propuesta visible')));
  for (let index = 0; index < 5; index++) {
    await chatInput.fill(`Consulta adicional ${index}`);
    await sendReview.click();
    await chat.getByText(`Respuesta específica ${index + 5}`).waitFor();
  }
  assert.equal(reviewSubmission.messages.length, 11);
  assert.equal(reviewSubmission.messages.at(-1).content, 'Consulta adicional 4');
  await page.getByRole('button', { name: 'Limpiar chat' }).click();
  assert.equal(await chat.getByText('Solicita un cambio específico', { exact: false }).isVisible(), true);
  assert.equal(await page.getByRole('button', { name: 'Aprobar eliminación' }).isEnabled(), true);
  await chatInput.fill('No conservar entre proyectos');
  await page.evaluate(() => window.renderFixture('otro-proyecto'));
  await page.waitForFunction(() => document.getElementById('automation-review-message').value === '');
  assert.equal(await review.isDisabled(), true);
  assert.equal(await sendReview.isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Aprobar eliminación' }).count(), 0);
  assert.equal(await page.getByLabel('Guía para completar la grabación').count(), 0);
});
