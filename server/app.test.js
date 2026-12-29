import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, utimes, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import readExcelFile from 'read-excel-file/node';
import writeExcelFile from 'write-excel-file/node';
import { createApp } from './app.js';
import { createWorkbook, parseAnalystResponse } from './analyst.js';
import { createDesignerWorkbook, parseDesignerResponse, parseProfileFormat } from './designer.js';
import { DocumentStore, extractDocument, retrieveChunks } from './documents.js';
import { ActivityStore } from './activityStore.js';
import { AuditLog } from './auditLog.js';
import { CheckpointStore } from './checkpointStore.js';
import { SkillStore } from './skills.js';
import { fileURLToPath } from 'node:url';
import { TaskCancelledError } from './copilot.js';
import { startWebRecording } from './webRecorder.js';

let directory;
let store;
let server;
let base;
const token = 'this-is-a-test-only-token-123456';
const origin = 'http://127.0.0.1:5173';
const headers = { Authorization: `Bearer ${token}`, Origin: origin };
const sampleAnswer = {
  respuesta: 'Se encontró un requisito de ejemplo.',
  requerimientos: [{ id: 'RF-1', descripcion: 'Permitir ingreso', tipo: 'Funcional', fuente: 'ejemplo.txt', estado: 'Confirmado' }],
  riesgos: [{ id: 'R-1', riesgo: 'Ingreso incorrecto', probabilidad: 'Media', impacto: 'Alto', justificacion: 'Ejemplo', fuente: 'ejemplo.txt' }],
  vacios_contradicciones: [{ id: 'VAC-1', tipo: 'Vacío', descripcion: 'No se indica el límite', fuente: 'ejemplo.txt', pregunta_pendiente: '¿Cuál es el límite?' }],
  criterios_propuestos: [{ id: 'CP-1', requerimiento_relacionado: 'RF-1', criterio_verificable: 'Permitir ingreso válido', origen: 'Propuesta', fuente: 'ejemplo.txt', estado_aprobacion: 'Pendiente' }],
};
const sampleRaw = {
  respuesta: 'Diseño de pruebas de ejemplo.',
  escenarios: [{ id: 'E-1', escenario: 'Ingreso', requerimiento_riesgo: 'RF-1', prioridad: 'Alta', fuente: 'ejemplo.txt' }],
  casos: [{ CDP: 'CP-001', 'Módulo': 'Acceso', 'Nombre Caso de Prueba': 'CP-001 Ingreso permitido para usuario activo', 'Descripción Caso de Prueba': 'Verificar que un usuario activo puede ingresar', 'Perfil / Rol': 'Comercial', 'Transacción': 'Consulta', 'Tipo de Caso de Prueba': 'Positivo', 'Datos de Entrada/Precondiciones': '- Usuario activo', Pasos: '1. Ingresar', 'Resultado Esperado': '1. Ingreso permitido', Prioridad: 'Alta', Complejidad: 'Baja' }],
  trazabilidad: [{ requerimiento: 'RF-1', escenarios: 'E-1', casos: 'CP-001', cobertura: 'Diseñada', observaciones: 'No ejecutada' }],
};
const sampleDesign = parseDesignerResponse(JSON.stringify(sampleRaw));
let designerCalls = [];
let intelligenceCalls = [];
let automationCalls = [];
let executionCalls = [];
let scenarioCalls = [];
const scenarioId = 'a'.repeat(64);
const webCaseId = 'b'.repeat(64);
let caseCalls = [];
let executeCasesHook;
let listCasesHook;
let recordingHook;
let automationHook;
let reviewHook;
let criticHook;
const criticCalls = [];
const reviewCalls = [];
const reviewConversations = [];
const recoverySteps = [{ tipo: 'grabar', paso: 'Abrir resultado', motivo: 'Falta evidencia de la selección.',
  acciones: ['Abrir el resultado desde la búsqueda.'], verificacion: 'Confirmar el producto esperado.' }];

function assertHeaderFormatting(buffer, sheets, { styledBody = false } = {}) {
  const files = unzipSync(buffer);
  const styles = strFromU8(files['xl/styles.xml']);
  const fonts = [...styles.matchAll(/<font>(.*?)<\/font>/g)].map((match) => match[1]);
  const fills = [...styles.matchAll(/<fill>(.*?)<\/fill>/g)].map((match) => match[1]);
  const xfs = [...styles.match(/<cellXfs\b[^>]*>(.*?)<\/cellXfs>/)[1].matchAll(/<xf\b([^>]*)>/g)].map((match) => match[1]);
  for (const [index, sheet] of sheets.entries()) {
    const xml = strFromU8(files[`xl/worksheets/sheet${index + 1}.xml`]);
    const header = xml.match(/<row r="1">(.*?)<\/row>/)[1];
    const headerCells = [...header.matchAll(/<c\b([^>]*)>/g)];
    assert.equal(headerCells.length, sheet.data[0].length);
    for (const [, attributes] of headerCells) {
      const styleId = Number(attributes.match(/\bs="(\d+)"/)?.[1]);
      assert.ok(Number.isInteger(styleId));
      const fontId = Number(xfs[styleId].match(/\bfontId="(\d+)"/)?.[1]);
      const fillId = Number(xfs[styleId].match(/\bfillId="(\d+)"/)?.[1]);
      assert.match(fonts[fontId], /<b\/>/);
      assert.match(fonts[fontId], /<color rgb="FFFFFFFF"\/>/);
      assert.match(fills[fillId], /<fgColor rgb="FF000000"\/>/);
    }
    const body = xml.match(/<row r="2">(.*?)<\/row>/)?.[1];
    if (body && !styledBody) {
      for (const [, attributes] of body.matchAll(/<c\b([^>]*)>/g)) {
        assert.doesNotMatch(attributes, /\bs="\d+"/);
      }
    }
  }
}

before(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'office-qa-test-'));
  store = new DocumentStore(path.join(directory, 'documents'));
  await store.initialize();
  const activityStore = new ActivityStore(directory);
  await activityStore.initialize();
  const audit = new AuditLog(directory, { actor: () => ({ user: 'tester', host: 'equipo-de-prueba' }) });
  await audit.initialize();
  const checkpoints = new CheckpointStore(path.join(directory, 'checkpoints'));
  await checkpoints.initialize();
  const skillStore = new SkillStore({ directory: path.join(directory, 'skills-cache'), bundledDirectory: fileURLToPath(new URL('../skills', import.meta.url)), mode: 'bundled' });
  const features = path.join(directory, 'framework', 'WEB', 'src', 'test', 'features');
  await mkdir(features, { recursive: true });
  await writeFile(path.join(features, 'example.feature'), '@Login\nFeature: Ejemplo\n  Scenario: Ingreso\n    Given un usuario');
  await mkdir(path.join(features, 'steps'), { recursive: true });
  const testRoot = path.join(directory, 'framework', 'WEB', 'src', 'test');
  await mkdir(path.join(testRoot, 'pages', 'Objects'), { recursive: true });
  await mkdir(path.join(testRoot, 'library'), { recursive: true });
  await mkdir(path.join(testRoot, 'resources', 'data', 'excel'), { recursive: true });
  await writeFile(path.join(features, 'environment.py'), '# hooks de ejemplo');
  await writeFile(path.join(features, 'steps', 'login.py'), '# steps de ejemplo');
  await writeFile(path.join(testRoot, 'pages', 'pageLogin.py'), '# page de ejemplo');
  await writeFile(path.join(testRoot, 'pages', 'Objects', 'excelObjects.py'), '# columnas de ejemplo');
  for (const file of ['excel_reader.py', 'util_web.py', 'word_generate.py']) {
    await writeFile(path.join(testRoot, 'library', file), '# biblioteca de ejemplo');
  }
  const workbook = await writeExcelFile([{ sheet: 'Login', data: [
    ['Ejecutar', 'correo'], ['SI', 'VALOR-EXISTENTE-PRIVADO'],
  ] }]).toBuffer();
  await writeFile(path.join(testRoot, 'resources', 'data', 'excel', 'Data.xlsx'), workbook);
  const app = createApp({
    store,
    activityStore,
    audit,
    checkpoints,
    skillStore,
    reportDirectory: path.join(directory, 'reports'),
    accessToken: token,
    askAgent: async (_question, fragments) => {
      assert.ok(fragments.some((fragment) => fragment.text.includes('ingreso')));
      return sampleAnswer;
    },
    askDesigner: async (question, fragments, handoff) => {
      designerCalls.push({ question, fragments, handoff });
      return sampleDesign;
    },
    askIntelligence: async (messages, run) => {
      intelligenceCalls.push(messages);
      if (messages[0].content === 'BLOQUEAR') return run('perfil', 'instrucciones', {});
      return 'Respuesta de ejemplo.';
    },
    // Simula una llamada a Copilot que no termina hasta que la tarea se cancela.
    agentRunner: (_profile, _instructions, _input, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new TaskCancelledError()), { once: true });
    }),
    frameworkDirectory: path.join(directory, 'framework'),
    askAutomation: async (design, framework, caseId, additionalContext, recordedSteps, expectedResult) => {
      automationCalls.push({ design, framework, caseId, additionalContext, recordedSteps, expectedResult });
      if (automationHook) return automationHook(design, framework, caseId, additionalContext, recordedSteps, expectedResult);
      return { respuesta: 'Propuesta simulada', siguientesPasos: recoverySteps, cambios: [
        { tipo: 'texto', ruta: 'src\\test\\features\\example.feature', motivo: 'Ampliar escenario', contenido: '@Login\nFeature: Ejemplo\n  Scenario: Ingreso nuevo\n    Given un usuario' },
        { tipo: 'texto', ruta: 'src\\test\\features\\steps\\nuevo.py', motivo: 'Agregar pasos', contenido: '# Nuevo paso' },
        { tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Datos ficticios', hojas: [
          { hoja: 'Login', filas: [{ Ejecutar: 'NO', correo: '=dato-ficticio' }] },
        ] },
      ] };
    },
    askFrameworkReview: async (framework, messages) => {
      reviewCalls.push(framework);
      reviewConversations.push(messages);
      return reviewHook ? reviewHook(framework, messages) : { respuesta: 'Sin cambios propuestos.', cambios: [] };
    },
    askCritic: async (params) => {
      criticCalls.push(params);
      if (criticHook) return criticHook(params);
      return { contractVersion: 1, veredicto: 'aprobable', resumen: 'Sin objeciones.', objeciones: [],
        meta: { requestedModel: 'auto', modelsUsed: ['modelo-revisor'], generatorModels: [], independent: true, skills: [], tools: { total: 0 } } };
    },
    validateWebChange: async () => ({ ok: true, message: 'Validación simulada' }),
    startRecording: async (root, url) => recordingHook ? recordingHook(root, url) : ({
      id: randomUUID(), status: 'recording', truncated: false,
      steps: [{ action: 'fill', page: new URL(url).origin + '/', selector: '#nombre', value: 'ficticio' }],
      async stop() { this.status = 'stopped'; },
    }),
    executeWeb: async (_root, tag) => {
      executionCalls.push(tag);
      return { tag, exitCode: 0, signal: null, output: 'Proceso simulado' };
    },
    listScenarios: async () => [{
      id: scenarioId, name: 'Ingreso válido', blockedReason: '', file: 'example.feature', line: 2, rows: [7, 8],
    }],
    executeScenario: async (_root, id) => {
      scenarioCalls.push(id);
      return { scenario: { name: 'Ingreso válido', file: 'example.feature', line: 2 }, exitCode: 0, signal: null, output: 'Proceso simulado' };
    },
    listCases: async () => listCasesHook ? listCasesHook() : [{
      id: scenarioId, name: 'Ingreso válido', sheet: 'Login', sheetDeclared: true, blockedReason: '', gherkin: 'Scenario Outline: Ingreso válido', cases: [
        { id: webCaseId, name: 'Ingreso', index: 1, line: 7, execution: 'NO' },
      ],
    }],
    executeCases: async (_root, selections, options) => {
      caseCalls.push(selections);
      if (executeCasesHook) return executeCasesHook(_root, selections, options);
      return { scenarios: [{ name: 'Ingreso válido', cases: [{ index: 1, name: 'Ingreso' }] }], exitCode: 0, signal: null, output: 'Proceso simulado' };
    },
    proposeCases: async () => ({ respuesta: 'Propuesta simulada', workbookHash: createHash('sha256').update(await readFile(path.join(testRoot, 'resources', 'data', 'excel', 'Data.xlsx'))).digest('hex'), cambios: [{
      tipo: 'texto', ruta: 'src\\test\\features\\example.feature', motivo: 'Agregar ejemplo',
      contenido: 'Feature: Ejemplo\n  Scenario: Nuevo\n    Given un usuario\n',
    }] }),
  });

  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await rm(directory, { recursive: true, force: true });
});

test('conecta diseño aprobado con automatización y exige confirmación para ejecutar', async () => {
    const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
    const send = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
    const project = await (await send('/api/projects', { name: 'Proyecto WEB simulado' })).json();
    const other = await (await send('/api/projects', { name: 'Otro WEB simulado' })).json();
    const document = await store.add(Buffer.from('El sistema permite el ingreso.'), 'web-simulado.txt');
    const designResponse = await send('/api/designer', { question: 'Diseñar', documentIds: [document.id], consent: true, projectId: project.id });
    assert.equal(designResponse.status, 200);
    const design = await designResponse.json();
    const proposal = (projectId, consent = true, extra = {}) => send('/api/automation', { projectId, designerRunId: design.executionId, consent, ...extra });
    assert.equal((await proposal(project.id)).status, 409);
    assert.equal((await fetch(`${base}/api/executions/${design.executionId}/review`, {
      method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ decision: 'approved' }),
    })).status, 200);
    assert.equal((await proposal(other.id)).status, 409);
    assert.equal((await proposal(project.id, false)).status, 400);
    assert.equal((await proposal(project.id, true, { caseId: 'caso-no-existe' })).status, 400);
    assert.equal(automationCalls.length, 0);
    const response = await proposal(project.id, true, { caseId: 'CP-001', additionalContext: 'Usar datos ficticios.' });
    assert.equal(response.status, 200);
    const proposed = await response.json();
    assert.equal(proposed.files[0].nombre, 'example.feature');
    assert.deepEqual(automationCalls[0].design, sampleDesign);
    assert.equal(automationCalls[0].caseId, 'CP-001');
    assert.equal(automationCalls[0].additionalContext, 'Usar datos ficticios.');
    assert.ok(automationCalls[0].framework.archivos.some((file) => file.ruta.endsWith('example.feature')));
    assert.ok(automationCalls[0].framework.archivos.some((file) => file.ruta.endsWith('pageLogin.py')));
    assert.doesNotMatch(JSON.stringify(automationCalls[0].framework), /VALOR-EXISTENTE-PRIVADO/);
    assert.deepEqual(automationCalls[0].framework.excel.hojas[0].headers, ['Ejecutar', 'correo']);
    const guided = await proposal(project.id, true, { caseId: 'CP-001', caseGuided: true, additionalContext: 'Contexto', caseAnswers: { datos: 'usuario: ana', acceso: 'Con sesión iniciada' } });
    assert.equal(guided.status, 200);
    const guidedResult = await guided.json();
    assert.equal(guidedResult.caseBrief.id, 'CP-001');
    assert.equal(guidedResult.caseBrief.listo, true);
    assert.equal(guidedResult.caseCoverage, null, 'sin grabación no hay cobertura que calcular');
    const guidedCall = automationCalls.at(-1);
    assert.equal(guidedCall.additionalContext, 'Contexto\nDatos del caso: usuario: ana\nAcceso y punto de partida: Con sesión iniciada');
    assert.match(guidedCall.expectedResult, /Ingreso permitido/);
    assert.equal((await proposal(project.id, true, { caseGuided: true })).status, 400, 'la guía necesita un caso');
    assert.equal((await proposal(project.id, true, { caseId: 'CP-001', caseGuided: true, caseAnswers: { resultado: 'ok' } })).status, 400, 'un resultado vago bloquea');
    assert.equal((await proposal(project.id, true, { caseId: 'CP-001', caseGuided: true, caseAnswers: { otro: 'x' } })).status, 400);
    assert.equal((await proposal(project.id, true, { caseId: 'CP-001', caseGuided: true, caseAnswers: 'texto' })).status, 400);
    const draftBody = { projectId: project.id, designerRunId: design.executionId, files: proposed.files, confirm: true };
    assert.equal((await send('/api/automation/drafts', { ...draftBody, confirm: false })).status, 400);
    assert.equal((await send('/api/automation/drafts', { ...draftBody, files: [{ nombre: '../escape.py', contenido: 'x' }] })).status, 400);
    assert.equal((await send('/api/automation/drafts', { ...draftBody, projectId: other.id })).status, 409);
    const draftResponse = await send('/api/automation/drafts', draftBody);
    assert.equal(draftResponse.status, 201);
    const draft = await draftResponse.json();
    assert.match(await readFile(path.join(draft.directory, 'example.feature'), 'utf8'), /Ingreso nuevo/);
    const changeUrl = (id) => `/api/automation/proposals/${proposed.proposalId}/changes/${id}/apply`;
    const feature = path.join(directory, 'framework', 'WEB', 'src', 'test', 'features', 'example.feature');
    const originalFeature = await readFile(feature, 'utf8');
    assert.doesNotMatch(originalFeature, /Ingreso nuevo/);
    assert.match(proposed.changes[0].diff, /\+  Scenario: Ingreso nuevo/);
    assert.equal((await send(changeUrl(proposed.changes[0].id), { projectId: project.id, confirm: false })).status, 400);
    assert.equal((await send(changeUrl(proposed.changes[0].id), { projectId: other.id, confirm: true })).status, 409);
    const approvedFeature = await send(changeUrl(proposed.changes[0].id), { projectId: project.id, confirm: true, contenido: 'cambio no revisado' });
    assert.equal(approvedFeature.status, 200);
    const appliedFeature = await approvedFeature.json();
    assert.equal(await readFile(appliedFeature.backup, 'utf8'), originalFeature);
    assert.match(await readFile(feature, 'utf8'), /Ingreso nuevo/);
    assert.equal((await send(changeUrl(proposed.changes[0].id), { projectId: project.id, confirm: true })).status, 409);
    const createdStep = await send(changeUrl(proposed.changes[1].id), { projectId: project.id, confirm: true });
    assert.equal(createdStep.status, 200);
    assert.equal(await readFile(path.join(path.dirname(feature), 'steps', 'nuevo.py'), 'utf8'), '# Nuevo paso');
    const excelPath = path.join(directory, 'framework', 'WEB', 'src', 'test', 'resources', 'data', 'excel', 'Data.xlsx');
    const beforeExcel = unzipSync(await readFile(excelPath));
    const approvedExcel = await send(changeUrl(proposed.changes[2].id), { projectId: project.id, confirm: true });
    assert.equal(approvedExcel.status, 200);
    const afterExcel = unzipSync(await readFile(excelPath));
    for (const name of Object.keys(beforeExcel).filter((name) => name !== 'xl/worksheets/sheet1.xml')) {
      assert.deepEqual(afterExcel[name], beforeExcel[name], `El componente ${name} no debe modificarse`);
    }
    const rows = (await readExcelFile(await readFile(excelPath)))[0].data;
    assert.deepEqual(rows, [['Ejecutar', 'correo'], ['SI', 'VALOR-EXISTENTE-PRIVADO'], ['NO', '=dato-ficticio']]);
    const tags = await (await fetch(`${base}/api/framework/web/tags`, { headers })).json();
    assert.deepEqual(tags, [{ tag: 'Login', files: ['example.feature'] }]);
    const scenarios = await (await fetch(`${base}/api/framework/web/scenarios`, { headers })).json();
    assert.deepEqual(scenarios, [{ id: scenarioId, name: 'Ingreso válido', blockedReason: '' }]);
    const cases = await (await fetch(`${base}/api/framework/web/cases`, { headers })).json();
    assert.deepEqual(cases, [{ id: scenarioId, name: 'Ingreso válido', sheet: 'Login', sheetDeclared: true, blockedReason: '', gherkin: 'Scenario Outline: Ingreso válido', cases: [
      { id: webCaseId, name: 'Ingreso', index: 1, inFeature: true, execution: 'NO' },
    ] }]);
    const selections = [{ scenarioId, caseIds: [webCaseId] }];
    assert.equal((await send('/api/executor/web', { projectId: project.id, selections })).status, 400);
    assert.equal(caseCalls.length, 0);
    const casesResponse = await send('/api/executor/web', { projectId: project.id, selections, confirm: true });
    assert.equal(casesResponse.status, 200);
    const casesExecution = await casesResponse.json();
    assert.deepEqual(caseCalls, [selections]);
    assert.equal((await send('/api/executor/web', { projectId: project.id, scenarioId })).status, 400);
    assert.equal((await send('/api/executor/web', { projectId: project.id, scenarioId: 'inválido', confirm: true })).status, 400);
    assert.equal((await send('/api/executor/web', { projectId: project.id, scenarioId, tag: 'Login', confirm: true })).status, 400);
    assert.equal(scenarioCalls.length, 0);
    const scenarioResponse = await send('/api/executor/web', { projectId: project.id, scenarioId, confirm: true });
    assert.equal(scenarioResponse.status, 200);
    const scenarioExecution = await scenarioResponse.json();
    assert.deepEqual(scenarioCalls, [scenarioId]);
    assert.equal((await send('/api/executor/web', { projectId: project.id, tag: 'Login' })).status, 400);
    assert.equal(executionCalls.length, 0);
    assert.equal((await send('/api/executor/web', { projectId: other.id, tag: 'Login', designerRunId: design.executionId, confirm: true })).status, 409);
    const unlinkedResponse = await send('/api/executor/web', { projectId: project.id, tag: 'Login', confirm: true });
    assert.equal(unlinkedResponse.status, 200);
    const unlinked = await unlinkedResponse.json();
    const executionResponse = await send('/api/executor/web', { projectId: project.id, tag: 'Login', designerRunId: design.executionId, confirm: true });
    assert.equal(executionResponse.status, 200);
    const execution = await executionResponse.json();
    assert.deepEqual(executionCalls, ['Login', 'Login']);
    const runs = (await (await fetch(`${base}/api/activity`, { headers })).json()).runs;
    assert.ok(runs.some((run) => run.agent === 'automation' && run.designerRunId === design.executionId));
    assert.equal(runs.find((run) => run.id === casesExecution.executionId).execution.scenarios[0].cases[0].name, 'Ingreso');
    assert.equal(runs.find((run) => run.id === scenarioExecution.executionId).designerRunId, undefined);
    assert.equal(runs.find((run) => run.id === scenarioExecution.executionId).execution.scenario.name, 'Ingreso válido');
    assert.equal(runs.find((run) => run.id === unlinked.executionId).designerRunId, undefined);
    assert.equal(runs.find((run) => run.id === execution.executionId).designerRunId, design.executionId);
    assert.equal(runs.find((run) => run.id === execution.executionId).execution.tag, 'Login');
    const featurePath = path.join(directory, 'framework', 'WEB', 'src', 'test', 'features', 'example.feature');
    const beforeProposal = await readFile(featurePath, 'utf8');
    const proposalResponse = await send('/api/executor/web/proposals', { projectId: project.id, selections });
    assert.equal(proposalResponse.status, 200);
    const executorProposal = await proposalResponse.json();
    assert.equal(await readFile(featurePath, 'utf8'), beforeProposal);
    const route = `/api/automation/proposals/${executorProposal.proposalId}/changes/${executorProposal.changes[0].id}/apply`;
    assert.equal((await send(route, { projectId: project.id })).status, 400);
    assert.equal((await send(route, { projectId: other.id, confirm: true })).status, 409);
    assert.equal(await readFile(featurePath, 'utf8'), beforeProposal);
    const originalWorkbook = await readFile(excelPath);
    await writeFile(excelPath, await writeExcelFile([{ sheet: 'Login', data: [
      ['Ejecutar', 'correo'], ['SI', 'otro'],
    ] }]).toBuffer());
    assert.equal((await send(route, { projectId: project.id, confirm: true })).status, 409);
    assert.equal(await readFile(featurePath, 'utf8'), beforeProposal);
    await writeFile(excelPath, originalWorkbook);
    assert.equal((await send(route, { projectId: project.id, confirm: true })).status, 200);
    assert.match(await readFile(featurePath, 'utf8'), /Scenario: Nuevo/);
});

test('transmite consola y asocia solo evidencias del reporte creado', async (t) => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const project = await (await fetch(`${base}/api/projects`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ name: 'Consola simulada' }),
  })).json();
  let release;
  t.after(() => { if (release) release(); executeCasesHook = undefined; });
  executeCasesHook = async (root, _selections, { onOutput }) => {
    onOutput('Inicio simulado\n');
    await new Promise((resolve) => { release = resolve; });
    const report = path.join(root, 'WEB', 'src', 'test', 'reports', 'report-01-01-26_00-00-01');
    await mkdir(path.join(report, 'Evidencias_PDF'), { recursive: true });
    await mkdir(path.join(report, 'Evidencias_Word'), { recursive: true });
    await mkdir(path.join(report, 'Evidencia_Video'), { recursive: true });
    await mkdir(path.join(report, 'screenshots'), { recursive: true });
    const template = path.join(root, 'WEB', 'src', 'test', 'resources', 'template_html');
    await mkdir(template, { recursive: true });
    await writeFile(path.join(template, 'main.js'), 'script simulado');
    await writeFile(path.join(report, 'main.js'), 'script simulado');
    await writeFile(path.join(report, 'style.css'), 'estilo simulado');
    await writeFile(path.join(report, 'report-feature-1.html'), '<html>Detalle simulado</html>');
    await writeFile(path.join(report, 'screenshots', 'captura.png'), 'imagen simulada');
    await writeFile(path.join(report, 'privado.txt'), 'no es un recurso del informe');
    await writeFile(path.join(report, 'overview-features.html'), '<html><body>Informe simulado</body></html>');
    await writeFile(path.join(report, 'Evidencias_PDF', 'caso.pdf'), 'PDF simulado');
    await writeFile(path.join(report, 'Evidencias_PDF', 'anterior.pdf'), 'PDF anterior');
    await writeFile(path.join(report, 'Evidencias_Word', 'caso.docx'), 'Word simulado');
    const oldWord = path.join(report, 'Evidencias_Word', 'anterior.docx');
    await writeFile(oldWord, 'Word anterior');
    await utimes(oldWord, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'));
    await writeFile(path.join(report, 'Evidencia_Video', 'caso.webm'), 'VIDEO simulado');
    onOutput('Fin simulado\n');
    return { scenarios: [{ name: 'Simulado', cases: [] }], exitCode: 0, signal: null, output: 'Inicio simulado\nFin simulado\n' };
  };
  const response = await fetch(`${base}/api/executor/web`, {
    method: 'POST', headers: { ...jsonHeaders, Accept: 'application/x-ndjson' },
    body: JSON.stringify({ projectId: project.id, selections: [{ scenarioId, caseIds: [webCaseId] }], confirm: true }),
  });
  assert.match(response.headers.get('content-type'), /application\/x-ndjson/);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (!text.includes('Inicio simulado')) {
    const chunk = await reader.read();
    assert.equal(chunk.done, false);
    text += decoder.decode(chunk.value, { stream: true });
  }
  assert.doesNotMatch(text, /"type":"result"/);
  release();
  release = undefined;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
  }
  const events = text.trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(events.map((event) => event.type), ['start', 'output', 'output', 'result']);
  const result = events.at(-1).result;
  assert.deepEqual(result.evidence.map((item) => item.kind).sort(), ['html', 'pdf', 'video']);
  assert.match(result.evidenceWarning, /No se muestran 1 PDF/);
  assert.ok(result.evidence.every((item) => !('file' in item)));
  const pdf = result.evidence.find((item) => item.kind === 'pdf');
  const evidenceUrl = `${base}/api/executor/web/runs/${result.executionId}/evidence`;
  assert.equal((await fetch(`${evidenceUrl}/${pdf.id}`)).status, 401);
  assert.equal(await (await fetch(`${evidenceUrl}/${pdf.id}`, { headers })).text(), 'PDF simulado');
  assert.equal((await fetch(`${evidenceUrl}/${'f'.repeat(64)}`, { headers })).status, 404);
  const recovered = await fetch(evidenceUrl, { headers });
  assert.equal(recovered.headers.get('x-omitted-pdfs'), '1');
  assert.equal((await recovered.json()).length, 3);
  const oldPdfId = createHash('sha256').update(path.join('Evidencias_PDF', 'anterior.pdf')).digest('hex');
  assert.equal((await fetch(`${evidenceUrl}/${oldPdfId}`, { headers })).status, 404);
  const assetsUrl = `${base}/api/executor/web/runs/${result.executionId}/report-assets`;
  assert.equal((await fetch(assetsUrl)).status, 401);
  const assets = await (await fetch(assetsUrl, { headers })).json();
  assert.deepEqual(assets.map((item) => item.name).sort(), [
    'main.js', 'overview-features.html', 'report-feature-1.html', 'screenshots/captura.png', 'style.css',
  ]);
  const image = assets.find((item) => item.name === 'screenshots/captura.png');
  assert.equal(await (await fetch(`${assetsUrl}/${image.id}`, { headers })).text(), 'imagen simulada');
  assert.equal((await fetch(`${assetsUrl}/${'f'.repeat(64)}`, { headers })).status, 404);
  const script = path.join(directory, 'framework', 'WEB', 'src', 'test', 'reports', 'report-01-01-26_00-00-01', 'main.js');
  await writeFile(script, 'script alterado');
  assert.equal((await fetch(assetsUrl, { headers })).status, 500);
});

test('no atribuye evidencias cuando aparecen varios reportes nuevos', async (t) => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const project = await (await fetch(`${base}/api/projects`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ name: 'Reportes ambiguos' }),
  })).json();
  t.after(() => { executeCasesHook = undefined; });
  executeCasesHook = async (root) => {
    const reports = path.join(root, 'WEB', 'src', 'test', 'reports');
    await mkdir(path.join(reports, 'report-01-01-26_00-00-02'), { recursive: true });
    await mkdir(path.join(reports, 'report-01-01-26_00-00-03'), { recursive: true });
    return { scenarios: [], exitCode: 0, signal: null, output: '' };
  };
  const response = await fetch(`${base}/api/executor/web`, {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ projectId: project.id, selections: [{ scenarioId, caseIds: [webCaseId] }], confirm: true }),
  });
  const result = await response.json();
  assert.deepEqual(result.evidence, []);
  assert.match(result.evidenceWarning, /varios reportes/);
  assert.equal((await fetch(`${base}/api/executor/web/runs/${result.executionId}/evidence`, { headers })).status, 404);
});

test('carga, búsqueda, consulta y Excel con datos simulados', async () => {
  const form = new FormData();
  form.append('document', new Blob(['El sistema permite el ingreso del usuario.']), 'ejemplo.txt');
  const uploaded = await fetch(`${base}/api/documents`, { method: 'POST', headers, body: form });
  assert.equal(uploaded.status, 201);
  const document = await uploaded.json();
  const stored = await store.find(document.id);
  assert.equal(retrieveChunks([stored], 'ingreso', [document.id])[0].name, 'ejemplo.txt');

  const query = await fetch(`${base}/api/analyst`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Analiza el ingreso', documentIds: [document.id], consent: true }),
  });
  assert.equal(query.status, 200);
  const response = await query.json();
  assert.equal(response.answer, sampleAnswer.respuesta);
  assert.deepEqual(response.handoff.requerimientos, sampleAnswer.requerimientos);
  assert.deepEqual(response.handoff.riesgos, sampleAnswer.riesgos);
  assert.deepEqual(response.handoff.vacios_contradicciones, sampleAnswer.vacios_contradicciones);
  assert.deepEqual(response.handoff.criterios_propuestos, sampleAnswer.criterios_propuestos);
  assert.deepEqual(response.handoff.sources, response.sources);
  assert.equal(response.sources[0].name, 'ejemplo.txt');
  const report = await fetch(`${base}/api/reports/${response.reportId}`, { headers });
  assert.equal(report.status, 200);
  const buffer = Buffer.from(await report.arrayBuffer());
  const sheets = await readExcelFile(buffer);
  assert.deepEqual(sheets.map((sheet) => sheet.sheet), ['Requerimientos', 'Riesgos', 'Vacíos y Contradicciones', 'Criterios Propuestos']);
  assert.deepEqual(sheets.map((sheet) => sheet.data[0]), [
    ['ID', 'Requerimiento', 'Tipo', 'Fuente', 'Estado'],
    ['ID', 'Riesgo', 'Probabilidad', 'Impacto', 'Justificación y fuente'],
    ['ID', 'Tipo', 'Descripción', 'Fuente', 'Pregunta pendiente'],
    ['ID', 'Requerimiento relacionado', 'Criterio verificable', 'Origen', 'Fuente', 'Estado de aprobación'],
  ]);
  assert.equal(sheets[0].data[1][1], 'Permitir ingreso');
  assert.equal(sheets[1].data[1][1], 'Ingreso incorrecto');
  assert.equal(sheets[1].data[1][4], 'Ejemplo\nejemplo.txt');
  assert.deepEqual(sheets[2].data[1], ['VAC-1', 'Vacío', 'No se indica el límite', 'ejemplo.txt', '¿Cuál es el límite?']);
  assert.deepEqual(sheets[3].data[1], ['CP-1', 'RF-1', 'Permitir ingreso válido', 'Propuesta', 'ejemplo.txt', 'Pendiente']);

  assertHeaderFormatting(buffer, sheets);

  const download = await fetch(`${base}/api/documents/${document.id}/download`, { headers });
  assert.equal(await download.text(), 'El sistema permite el ingreso del usuario.');
});

test('el Excel conserva las cuatro cabeceras aunque no haya datos', async () => {
  const result = { respuesta: 'Sin datos', requerimientos: [], riesgos: [], vacios_contradicciones: [], criterios_propuestos: [] };
  const sheets = await readExcelFile(await createWorkbook(result));
  assert.deepEqual(sheets.map((sheet) => sheet.sheet), ['Requerimientos', 'Riesgos', 'Vacíos y Contradicciones', 'Criterios Propuestos']);
  assert.deepEqual(sheets.map((sheet) => sheet.data.length), [1, 1, 1, 1]);
});

test('registra proyecto, entrega y aprobación sin guardar la consulta', async () => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const refused = await fetch(`${base}/api/projects`, { method: 'DELETE', headers: jsonHeaders, body: JSON.stringify({ confirm: true }) });
  assert.equal(refused.status, 400);
  assert.equal((await fetch(`${base}/api/projects`, { method: 'DELETE', headers: { Origin: origin }, body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/activity`)).status, 401);
  const created = await fetch(`${base}/api/projects`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ name: 'Proyecto ficticio' }),
  });
  assert.equal(created.status, 201);
  const project = await created.json();
  const document = await store.add(Buffer.from('El sistema permite el ingreso.'), 'documento-ficticio.txt');
  const query = await fetch(`${base}/api/analyst`, {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ question: 'ingreso SECRETO-DE-PRUEBA', documentIds: [document.id], consent: true, projectId: project.id }),
  });
  assert.equal(query.status, 200);
  const output = await query.json();
  const data = await (await fetch(`${base}/api/activity`, { headers })).json();
  const run = data.runs.find((item) => item.reportId === output.reportId);
  assert.equal(run.projectId, project.id);
  assert.equal(run.status, 'completed');
  assert.equal(run.review, 'pending');
  assert.ok(run.durationMs >= 0);
  const decision = await fetch(`${base}/api/executions/${run.id}/review`, {
    method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ decision: 'approved' }),
  });
  assert.equal((await decision.json()).review, 'approved');
  assert.equal((await fetch(`${base}/api/executions/${run.id}/review`, {
    method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ decision: 'rejected', notes: 'Corregir' }),
  })).status, 409);
  const failed = await fetch(`${base}/api/designer`, {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ question: 'Prueba inválida', documentIds: [], consent: true, projectId: project.id }),
  });
  assert.equal(failed.status, 400);
  const afterFailure = await (await fetch(`${base}/api/activity`, { headers })).json();
  const failedRun = afterFailure.runs.find((item) => item.agent === 'designer' && item.projectId === project.id);
  assert.equal(failedRun.status, 'failed');
  assert.equal(failedRun.review, null);
  assert.equal(failedRun.reportId, null);
  const beforeInvalidProject = afterFailure.runs.length;
  assert.equal((await fetch(`${base}/api/intelligence`, {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Hola' }], consent: true, projectId: 'inexistente' }),
  })).status, 400);
  assert.equal((await (await fetch(`${base}/api/activity`, { headers })).json()).runs.length, beforeInvalidProject);
  const metadata = await readFile(path.join(directory, 'activity.json'), 'utf8');
  assert.doesNotMatch(metadata, /SECRETO-DE-PRUEBA|Prueba inválida/);
  assert.match(metadata, /Se encontró un requisito/);
  assert.equal((await fetch(`${base}/api/reports/${run.reportId}`, { headers })).status, 200);
  assert.equal((await fetch(`${base}/api/documents/${document.id}`, { method: 'DELETE', headers })).status, 204);
});

test('elimina la copia local y el índice sin perder otros documentos', async () => {
  const document = await store.add(Buffer.from('Texto exclusivo para borrar.'), 'eliminar.txt');
  const file = path.join(store.directory, `${document.id}${document.extension}`);
  const endpoint = `${base}/api/documents/${document.id}`;
  assert.equal((await fetch(endpoint, { method: 'DELETE', headers: { Origin: origin } })).status, 401);
  assert.equal((await fetch(endpoint, { method: 'DELETE', headers: { ...headers, Origin: 'https://otro.example' } })).status, 403);
  assert.equal((await fetch(`${base}/api/documents/invalido`, { method: 'DELETE', headers })).status, 400);

  const [response, added] = await Promise.all([
    fetch(endpoint, { method: 'DELETE', headers }),
    store.add(Buffer.from('Documento simultáneo de ejemplo.'), 'simultaneo.txt'),
  ]);
  assert.equal(response.status, 204);
  await assert.rejects(() => readFile(file), { code: 'ENOENT' });
  assert.equal(await store.find(document.id), undefined);
  assert.ok(await store.find(added.id));
  assert.ok((await store.list()).some((item) => item.name === 'ejemplo.txt'));
  assert.doesNotMatch(await readFile(store.manifest, 'utf8'), /Texto exclusivo para borrar/);
  assert.equal((await fetch(`${endpoint}/download`, { headers })).status, 404);
  assert.equal((await fetch(endpoint, { method: 'DELETE', headers })).status, 404);
  assert.ok(!(await readdir(store.directory)).some((name) => name.includes('.deleting') || name.endsWith('.tmp')));
  const reopened = new DocumentStore(store.directory);
  await reopened.initialize();
  assert.equal(await reopened.find(document.id), undefined);
  assert.ok(await reopened.find(added.id));
  assert.equal((await fetch(`${base}/api/documents/${added.id}`, { method: 'DELETE', headers })).status, 204);
});

test('si falta la copia local, no elimina el índice silenciosamente', async () => {
  const document = await store.add(Buffer.from('Contenido de prueba.'), 'ausente.txt');
  const file = path.join(store.directory, `${document.id}${document.extension}`);
  await unlink(file);
  const response = await fetch(`${base}/api/documents/${document.id}`, { method: 'DELETE', headers });
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /No se encontró la copia local/);
  assert.ok(await store.find(document.id));
  await writeFile(file, 'Contenido de prueba.');
  assert.equal((await fetch(`${base}/api/documents/${document.id}`, { method: 'DELETE', headers })).status, 204);
});

test('Test Designer usa documentos, entrega de QA o ambas fuentes y genera su Excel', async () => {
  const document = (await store.list())[0];
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const project = await (await fetch(`${base}/api/projects`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ name: 'Proyecto de diseño' }),
  })).json();
  const analysis = await (await fetch(`${base}/api/analyst`, {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ question: 'ingreso', documentIds: [document.id], consent: true, projectId: project.id }),
  })).json();
  assert.equal((await fetch(`${base}/api/executions/${analysis.executionId}/review`, {
    method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ decision: 'approved' }),
  })).status, 200);
  designerCalls = [];
  for (const [documentIds, analystRunId] of [
    [[document.id], null],
    [[], analysis.executionId],
    [[document.id], analysis.executionId],
  ]) {
    const response = await fetch(`${base}/api/designer`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Diseña pruebas de ingreso', documentIds, analystRunId, consent: true, projectId: project.id }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.answer, sampleDesign.respuesta);
    assert.equal(body.usedAnalystInput, Boolean(analystRunId));
    assert.equal(body.sources.length > 0, Boolean(documentIds.length));
    const report = await fetch(`${base}/api/reports/${body.reportId}`, { headers });
    const buffer = Buffer.from(await report.arrayBuffer());
    const result = await readExcelFile(buffer);
    assert.deepEqual(result.map((sheet) => sheet.sheet), ['Casos de Prueba']);
    assert.deepEqual(result[0].data[0], ['CDP', 'Módulo', 'Nombre Caso de Prueba', 'Descripción Caso de Prueba', 'Perfil / Rol',
      'Transacción', 'Tipo de Caso de Prueba', 'Datos de Entrada/Precondiciones', 'Pasos', 'Resultado Esperado', 'Prioridad', 'Complejidad']);
    assert.deepEqual(result[0].data[1], ['CP-001', 'Acceso', 'CP-001 Ingreso permitido para usuario activo', 'Verificar que un usuario activo puede ingresar',
      'Comercial', 'Consulta', 'Positivo', '- Usuario activo', '1. Ingresar', '1. Ingreso permitido', 'Alta', 'Baja']);
    assertHeaderFormatting(buffer, result, { styledBody: true });
  }
  assert.equal(designerCalls[0].handoff, null);
  assert.equal(designerCalls[1].fragments.length, 0);
  assert.deepEqual(designerCalls[1].handoff.requerimientos, sampleAnswer.requerimientos);
  assert.deepEqual(designerCalls[1].handoff.vacios_contradicciones, sampleAnswer.vacios_contradicciones);
  assert.deepEqual(designerCalls[1].handoff.criterios_propuestos, sampleAnswer.criterios_propuestos);
  assert.equal(designerCalls[2].fragments[0].name, document.name);
  const data = await (await fetch(`${base}/api/activity`, { headers })).json();
  const designers = data.runs.filter((run) => run.agent === 'designer' && run.projectId === project.id);
  assert.equal(designers[1].analystRunId, analysis.executionId);
  assert.equal(designers[1].analystVersion, analysis.version);
});

test('Test Designer mantiene el formato de cabecera en hojas sin datos', async () => {
  const buffer = await createDesignerWorkbook({ ...sampleDesign, casos: [] });
  const sheets = await readExcelFile(buffer);
  assert.deepEqual(sheets.map((sheet) => sheet.data.length), [1]);
  assertHeaderFormatting(buffer, sheets);
  const xml = strFromU8(unzipSync(buffer)['xl/worksheets/sheet1.xml']);
  assert.match(xml, /<autoFilter\b/);
  assert.match(xml, /<pane\b[^>]*state="frozen"/);
});

test('la transferencia solo acepta una versión aprobada del proyecto y respeta su eliminación', async () => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const send = (route, method, body) => fetch(`${base}${route}`, {
    method, headers: jsonHeaders, ...(body && { body: JSON.stringify(body) }),
  });
  const project = await (await send('/api/projects', 'POST', { name: 'Proyecto revisión' })).json();
  const other = await (await send('/api/projects', 'POST', { name: 'Otro proyecto revisión' })).json();
  const document = (await store.list())[0];
  const analyze = async (projectId) => (await send('/api/analyst', 'POST', {
    question: 'ingreso', documentIds: [document.id], consent: true, projectId,
  })).json();
  const pending = await analyze(project.id);
  const design = (projectId, analystRunId, extra = {}) => send('/api/designer', 'POST', {
    question: 'Diseñar', documentIds: [], consent: true, projectId, analystRunId, ...extra,
  });
  assert.equal((await design(project.id, pending.executionId)).status, 409);
  assert.equal((await design(other.id, pending.executionId)).status, 409);
  assert.equal((await design(null, pending.executionId)).status, 400);
  assert.equal((await design(project.id, pending.executionId, { analystInput: pending.handoff })).status, 400);
  assert.equal((await send(`/api/executions/${pending.executionId}/review`, 'PATCH', {
    decision: 'rejected', notes: '',
  })).status, 400);
  assert.equal((await send(`/api/executions/${pending.executionId}/review`, 'PATCH', {
    decision: 'rejected', notes: 'Falta un escenario',
  })).status, 200);
  assert.equal((await design(project.id, pending.executionId)).status, 409);
  const approved = await analyze(project.id);
  assert.equal(approved.version, pending.version + 1);
  assert.equal((await send(`/api/executions/${approved.executionId}/review`, 'PATCH', {
    decision: 'approved', notes: 'Revisión realizada',
  })).status, 200);
  assert.equal((await fetch(`${base}/api/executions/${approved.executionId}/handoff?projectId=${other.id}`, { headers })).status, 404);
  assert.deepEqual(await (await fetch(`${base}/api/executions/${approved.executionId}/handoff?projectId=${project.id}`, { headers })).json(), approved.handoff);
  const result = await design(project.id, approved.executionId);
  assert.equal(result.status, 200);
  const output = await result.json();
  const runs = (await (await fetch(`${base}/api/activity`, { headers })).json()).runs;
  assert.equal(runs.find((run) => run.id === output.executionId).analystRunId, approved.executionId);
  assert.equal(runs.find((run) => run.id === pending.executionId).reviewNotes, 'Falta un escenario');
  assert.equal(runs.find((run) => run.id === approved.executionId).handoff, undefined);
  const reportPath = path.join(directory, 'reports', `${approved.reportId}.xlsx`);
  const reportData = await readFile(reportPath);
  await unlink(reportPath);
  assert.equal((await send(`/api/executions/${approved.executionId}/handoff`, 'DELETE')).status, 500);
  assert.equal((await (await fetch(`${base}/api/activity`, { headers })).json()).runs.find((run) => run.id === approved.executionId).hasHandoff, true);
  await writeFile(reportPath, reportData);
  assert.equal((await send(`/api/executions/${approved.executionId}/handoff`, 'DELETE')).status, 204);
  assert.equal((await design(project.id, approved.executionId)).status, 409);
  assert.equal((await fetch(`${base}/api/reports/${approved.reportId}`, { headers })).status, 404);
  const anonymous = await analyze(null);
  assert.equal((await send(`/api/executions/${anonymous.executionId}/review`, 'PATCH', { decision: 'approved' })).status, 409);
});

test('Test Designer exige autorización y fuentes válidas', async () => {
  const document = (await store.list())[0];
  const send = (body) => fetch(`${base}/api/designer`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const baseBody = { question: 'Diseña pruebas', documentIds: [document.id], consent: true };
  const calls = designerCalls.length;
  assert.equal((await send({ ...baseBody, consent: false })).status, 400);
  assert.equal((await send({ ...baseBody, documentIds: [] })).status, 400);
  assert.equal((await send({ ...baseBody, analystInput: { respuesta: 'inválido' } })).status, 400);
  assert.equal((await send({ ...baseBody, documentIds: ['invalid'] })).status, 400);
  const oversized = await send({ ...baseBody, analystInput: { respuesta: 'x'.repeat(1024 * 1024) } });
  assert.equal(oversized.status, 413);
  assert.match((await oversized.json()).error, /tamaño permitido/);
  assert.equal(designerCalls.length, calls);
  assert.equal((await fetch(`${base}/api/designer`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
});

test('valida la estructura de los resultados de Test Designer', () => {
  const parsed = parseDesignerResponse(JSON.stringify(sampleRaw));
  assert.equal(parsed.casos[0].id, 'CP-001');
  assert.equal(parsed.casos[0].titulo, 'CP-001 Ingreso permitido para usuario activo');
  assert.equal(parsed.formato.hoja, 'Casos de Prueba');
  assert.throws(() => parseDesignerResponse(JSON.stringify({ ...sampleRaw, casos: [{}] })), /casos/);
  assert.throws(() => parseDesignerResponse('sin JSON'), /JSON válido/);
});

test('Test Designer toma las columnas y la hoja del perfil y usa el formato predeterminado si no puede leerlos', async () => {
  const profile = (table, extra = '') => `# ROL\n\n| A | B |\n|---|---|\n\n# 5. FORMATO OBLIGATORIO DE ENTREGA\n\n${table}\n\n# 8. EXCEL\n\n2. Crea una hoja denominada "${extra}".`;
  const format = parseProfileFormat(profile('| ID | Caso | Nuevo campo |\n|---|---|---|\n', 'Matriz QA'));
  assert.deepEqual(format, { hoja: 'Matriz QA', columnas: ['ID', 'Caso', 'Nuevo campo'], origen: 'perfil' });
  const design = parseDesignerResponse(JSON.stringify({ respuesta: 'ok', casos: [{ ID: 'CP-9', Caso: 'Nombre', 'Nuevo campo': 'x' }] }), format);
  assert.equal(design.casos[0].id, 'CP-9');
  assert.equal(design.casos[0].titulo, 'Nombre');
  const sheets = await readExcelFile(await createDesignerWorkbook(design));
  assert.deepEqual(sheets.map((sheet) => [sheet.sheet, sheet.data]), [['Matriz QA', [['ID', 'Caso', 'Nuevo campo'], ['CP-9', 'Nombre', 'x']]]]);
  for (const broken of ['sin tabla', profile('| Solo |\n|---|\n'), profile('| X | x |\n|---|---|\n')]) {
    assert.equal(parseProfileFormat(broken).origen, 'predeterminado');
  }
});

test('registra el avance de una consulta con el identificador enviado y lo expone solo por ese identificador', async () => {
  const progressId = randomUUID();
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const before = await (await fetch(`${base}/api/progress/${progressId}`, { headers })).json();
  assert.deepEqual(before, { percent: 0, label: '', state: 'unknown', actions: { pause: false, resume: false, cancel: false } });
  const response = await fetch(`${base}/api/intelligence`, {
    method: 'POST', headers: { ...jsonHeaders, 'X-Progress-Id': progressId },
    body: JSON.stringify({ consent: true, messages: [{ role: 'user', content: 'Hola' }] }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await (await fetch(`${base}/api/progress/${progressId}`, { headers })).json(),
    { percent: 100, label: 'Completado', state: 'completed', actions: { pause: false, resume: false, cancel: false } });
  assert.equal((await fetch(`${base}/api/progress/no-valido`, { headers })).status, 400);
  assert.equal((await fetch(`${base}/api/progress/${progressId}`)).status, 401);
});

test('el motor de agentes pausa, reanuda y cancela una tarea en curso y registra la cancelación', async () => {
  const taskId = randomUUID();
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (suffix) => fetch(`${base}/api/tasks/${taskId}/${suffix}`, { method: 'POST', headers });
  const state = async () => (await (await fetch(`${base}/api/progress/${taskId}`, { headers })).json());
  const running = fetch(`${base}/api/intelligence`, {
    method: 'POST', headers: { ...jsonHeaders, 'X-Progress-Id': taskId },
    body: JSON.stringify({ consent: true, messages: [{ role: 'user', content: 'BLOQUEAR' }] }),
  });
  for (let attempt = 0; attempt < 50 && (await state()).state !== 'running'; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual((await state()).actions, { pause: true, resume: false, cancel: true });

  assert.equal((await post('pause')).status, 200);
  assert.equal((await state()).state, 'pausing');
  assert.equal((await post('pause')).status, 409);
  assert.equal((await post('resume')).status, 200);
  assert.equal((await state()).state, 'running');

  const cancelled = await post('cancel');
  assert.equal(cancelled.status, 200);
  const response = await running;
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: 'La tarea fue cancelada.', code: 'task_cancelled' });
  const task = await (await fetch(`${base}/api/tasks/${taskId}`, { headers })).json();
  assert.equal(task.state, 'cancelled');
  // «pausada» y «skills» aparecen según el momento en que la tarea llegó a cada punto.
  assert.deepEqual(task.events.map((event) => event.type).filter((type) => !['pausada', 'skills'].includes(type)),
    ['iniciada', 'pausa solicitada', 'reanudada', 'cancelación solicitada', 'cancelada']);
  assert.equal((await post('cancel')).status, 200, 'cancelar una tarea ya cancelada no falla');
  assert.equal((await post('pause')).status, 409);

  const { runs } = await (await fetch(`${base}/api/activity`, { headers })).json();
  const last = runs.filter((run) => run.agent === 'intelligence').at(-1);
  assert.deepEqual([last.status, last.lifecycle], ['cancelled', 'cancelled']);
  assert.equal((await fetch(`${base}/api/tasks/${randomUUID()}/cancel`, { method: 'POST', headers })).status, 404);
  assert.equal((await fetch(`${base}/api/tasks/${taskId}/explotar`, { method: 'POST', headers })).status, 404);
});

test('GET /api/skills muestra las skills vigentes de cada agente con versión, huella y repositorio', async () => {
  const list = await (await fetch(`${base}/api/skills`, { headers })).json();
  const byAgent = Object.fromEntries(list.map((item) => [item.agent, item]));
  assert.deepEqual(Object.keys(byAgent), ['analyst', 'designer', 'intelligence', 'automation', 'executor', 'defect', 'manager', 'critic']);
  assert.equal(byAgent.automation.skills.length, 5);
  assert.equal(byAgent.automation.enabled, true);
  assert.deepEqual(byAgent.automation.repositories, ['aariverar/agente-automation-engineer']);
  assert.equal(byAgent.executor.enabled, false, 'Test Executor no usa Copilot: solo publica sus skills');
  assert.equal(byAgent.defect.skills.length, 5);
  assert.ok(byAgent.designer.skills.every((skill) => skill.source === 'bundled' && skill.sha256.length === 64));
  assert.equal((await fetch(`${base}/api/skills`)).status, 401);
});

test('el catálogo de agentes describe modelo, herramientas, límites y el agente planificado sin exponer funciones', async () => {
  const catalog = await (await fetch(`${base}/api/agents`, { headers })).json();
  const byId = Object.fromEntries(catalog.map((agent) => [agent.id, agent]));
  assert.deepEqual(Object.keys(byId), ['analyst', 'designer', 'intelligence', 'automation', 'executor', 'defect', 'manager', 'critic']);
  assert.deepEqual(byId.automation.permissions.map((item) => item.id), ['framework:read', 'excel:headers', 'reports:read']);
  assert.deepEqual(byId.analyst.permissions, []);
  assert.equal(byId.analyst.model, 'auto');
  assert.deepEqual(byId.analyst.tools, []);
  assert.deepEqual(byId.analyst.input, ['question', 'documentIds', 'consent']);
  assert.equal(byId.executor.controls.cancel, false);
  assert.equal(byId.defect.status, 'planificado');
  assert.equal((await fetch(`${base}/api/agents`)).status, 401);
});

test('QA Intelligence responde con el contexto autorizado de la conversación', async () => {
  intelligenceCalls = [];
  const messages = [
    { role: 'user', content: 'Mi proyecto ficticio se llama Venus.', extra: 'No enviar' },
    { role: 'assistant', content: 'Entendido.' },
    { role: 'user', content: '¿Cómo se llama?' },
  ];
  const response = await fetch(`${base}/api/intelligence`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, consent: true, documentIds: ['no-enviar'] }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { answer: 'Respuesta de ejemplo.' });
  assert.deepEqual(intelligenceCalls, [[
    { role: 'user', content: 'Mi proyecto ficticio se llama Venus.' },
    { role: 'assistant', content: 'Entendido.' },
    { role: 'user', content: '¿Cómo se llama?' },
  ]]);
});

test('QA Intelligence rechaza conversaciones sin autorización o inválidas', async () => {
  const send = (body, customHeaders = headers) => fetch(`${base}/api/intelligence`, {
    method: 'POST', headers: { ...customHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const message = { role: 'user', content: 'Hola' };
  const calls = intelligenceCalls.length;
  assert.equal((await send({ messages: [message], consent: false })).status, 400);
  assert.equal((await send({ messages: [], consent: true })).status, 400);
  assert.equal((await send({ messages: [{ role: 'system', content: 'Hola' }], consent: true })).status, 400);
  assert.equal((await send({ messages: [message, message, message], consent: true })).status, 400);
  assert.equal((await send({ messages: [{ ...message, content: 'x'.repeat(4001) }], consent: true })).status, 400);
  assert.equal((await send({ messages: Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x' })), consent: true })).status, 400);
  const oversized = await send({ messages: [{ ...message, content: 'x'.repeat(512 * 1024) }], consent: true });
  assert.equal(oversized.status, 413);
  assert.match((await oversized.json()).error, /conversación/);
  assert.equal((await send({ messages: [message], consent: true }, { Origin: origin })).status, 401);
  assert.equal((await send({ messages: [message], consent: true }, { ...headers, Origin: 'https://otro.example' })).status, 403);
  assert.equal(intelligenceCalls.length, calls);
});

test('requiere código de acceso, origen autorizado y consentimiento', async () => {
  assert.equal((await fetch(`${base}/api/documents`)).status, 401);
  assert.equal((await fetch(`${base}/api/documents`, { headers: { ...headers, Origin: 'https://otro.example' } })).status, 403);
  const document = (await store.list())[0];
  const response = await fetch(`${base}/api/analyst`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Analiza', documentIds: [document.id], consent: false }),
  });
  assert.equal(response.status, 400);
});

test('indexa hojas Excel y rechaza archivos vacíos o no soportados', async () => {
  const buffer = await writeExcelFile([{ sheet: 'Alcance', data: [['Regla'], ['Revisar ventas']] }]).toBuffer();
  const excel = await extractDocument(buffer, 'prueba.xlsx');
  assert.equal(excel.chunks[0].location, 'Hoja Alcance');
  assert.match(excel.chunks[0].text, /Revisar ventas/);
  await assert.rejects(() => extractDocument(Buffer.from(''), 'vacio.txt'), /No se encontró texto/);
  await assert.rejects(() => extractDocument(Buffer.from('x'), 'archivo.exe'), /Formato no admitido/);
});

test('extrae texto y referencias de PDF, Word y Markdown', async () => {
  const content = 'BT /F1 12 Tf 50 100 Td (Requisito de prueba) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const extractedPdf = await extractDocument(Buffer.from(pdf), 'prueba.pdf');
  assert.equal(extractedPdf.chunks[0].location, 'Página 1');
  assert.match(extractedPdf.chunks[0].text, /Requisito de prueba/);

  const docx = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Documento de ejemplo</w:t></w:r></w:p></w:body></w:document>'),
  });
  const extractedWord = await extractDocument(Buffer.from(docx), 'prueba.docx');
  assert.match(extractedWord.chunks[0].text, /Documento de ejemplo/);
  const markdown = await extractDocument(Buffer.from('# Alcance\nTexto de prueba'), 'prueba.md');
  assert.match(markdown.chunks[0].text, /Alcance/);
});

test('valida la estructura de salida del agente', () => {
  assert.deepEqual(parseAnalystResponse(JSON.stringify(sampleAnswer)), sampleAnswer);
  assert.throws(() => parseAnalystResponse('no es json'), /JSON válido/);
  assert.throws(() => parseAnalystResponse('{"respuesta":"x","requerimientos":[{}],"riesgos":[]}'), /incompletos/);
  assert.throws(() => parseAnalystResponse(JSON.stringify({ respuesta: 'x', requerimientos: [], riesgos: [] })), /incompletos/);
  assert.throws(() => parseAnalystResponse(JSON.stringify({ ...sampleAnswer, vacios_contradicciones: [{}] })), /incompletos/);
  assert.throws(() => parseAnalystResponse(JSON.stringify({ ...sampleAnswer, criterios_propuestos: Array(501).fill(sampleAnswer.criterios_propuestos[0]) })), /incompletos/);
  assert.throws(() => parseAnalystResponse(JSON.stringify({ ...sampleAnswer, criterios_propuestos: undefined }), { allowLegacyHandoff: true }), /incompletos/);
});

test('graba por proyecto y permite propuesta revisada sin diseño, con aprobación individual', async () => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Proyecto grabación' })).json();
  const other = await (await post('/api/projects', { name: 'Otro proyecto grabación' })).json();
  assert.equal((await post('/api/automation/recordings/start', {
    projectId: project.id, url: 'http://example.test', confirm: false,
  })).status, 400);
  assert.equal((await post('/api/automation/recordings/start', {
    projectId: project.id, url: 'file:///test', confirm: true,
  })).status, 400);
  const start = await post('/api/automation/recordings/start', {
    projectId: project.id, url: 'http://example.test', confirm: true,
  });

  assert.equal(start.status, 201);
  const recording = await start.json();
  assert.equal((await (await fetch(`${base}/api/automation/recordings/current?projectId=${project.id}`, { headers })).json()).id, recording.id);
  assert.equal(await (await fetch(`${base}/api/automation/recordings/current?projectId=${other.id}`, { headers })).json(), null);
  assert.equal((await post('/api/automation/recordings/start', {
    projectId: project.id, url: 'http://example.test', confirm: true,
  })).status, 409);
  assert.equal((await fetch(`${base}/api/automation/recordings/${recording.id}?projectId=${other.id}`, { headers })).status, 404);
  const stopped = await post(`/api/automation/recordings/${recording.id}/stop`, { projectId: project.id });
  assert.equal((await stopped.json()).status, 'stopped');
  const body = { projectId: project.id, designerRunId: null, consent: true, recordedSteps: recording.steps };
  assert.equal((await post('/api/automation', body)).status, 400);
  assert.equal((await post('/api/automation', { ...body, recordingReviewed: true,
    recordedSteps: [{ ...recording.steps[0], selector: '#password', value: 'no-enviar' }] })).status, 400);
  const omitted = await post('/api/automation', { ...body, recordingReviewed: true });
  assert.equal(omitted.status, 200);
  assert.equal(automationCalls.at(-1).expectedResult, '');
  assert.equal((await post('/api/automation', { ...body, recordingReviewed: true, focus: 'otro' })).status, 400);
  const proposal = await post('/api/automation', { ...body, recordingReviewed: true, expectedResult: '  Se muestra el resultado  ' });
  assert.equal(proposal.status, 200);
  const result = await proposal.json();
  const call = automationCalls.at(-1);
  assert.deepEqual(result.siguientesPasos, recoverySteps);
  assert.equal(call.design, null);
  assert.equal(call.expectedResult, 'Se muestra el resultado');
  assert.deepEqual(call.recordedSteps, recording.steps.map((step) => ({ ...step, frame: '', tab: 1 })));
  assert.deepEqual(result.changes.map((item) => item.tipo), ['excel', 'texto', 'texto']);
  assert.match(result.changes[1].ruta, /\.feature$/);
  assert.match(result.changes[2].ruta, /\\steps\\/);
  const route = `/api/automation/proposals/${result.proposalId}/changes/${result.changes[0].id}/apply`;
  assert.equal((await post(route, { projectId: other.id, confirm: true })).status, 409);
  assert.equal((await post(route, { projectId: project.id, confirm: false })).status, 400);
  assert.equal((await post(route, { projectId: project.id, confirm: true })).status, 200);
  assert.equal((await fetch(`${base}/api/automation/recordings/${recording.id}?projectId=${project.id}`, {
    method: 'DELETE', headers,
  })).status, 204);
});

test('Probar flujo exige aprobar todo, selecciona solo los casos del flujo y verifica el resumen de Behave', async (t) => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Probar flujo' })).json();
  t.after(() => { automationHook = undefined; listCasesHook = undefined; executeCasesHook = undefined; });
  automationHook = () => ({ respuesta: 'Flujo propuesto', cambios: [{
    tipo: 'texto', ruta: 'src\\test\\features\\flujo.feature', motivo: 'Escenario del flujo',
    contenido: 'Feature: Flujo\n  Scenario Outline: Flujo grabado\n    Given un usuario\n',
  }] });
  const proposal = await (await post('/api/automation', {
    projectId: project.id, consent: true, recordingReviewed: true,
    recordedSteps: [{ action: 'fill', page: 'http://example.test/', selector: '#nombre', value: 'ficticio' }],
  })).json();
  assert.equal(proposal.testable, true);
  const planRoute = `/api/automation/proposals/${proposal.proposalId}/test-plan`;
  assert.equal((await post(planRoute, { projectId: project.id })).status, 409);
  assert.equal((await post(`${planRoute.replace(proposal.proposalId, randomUUID())}`, { projectId: project.id })).status, 409);
  assert.equal((await post(`/api/automation/proposals/${proposal.proposalId}/changes/${proposal.changes[0].id}/apply`, {
    projectId: project.id, confirm: true,
  })).status, 200);
  const flowCase = 'c'.repeat(64);
  const unrelated = 'd'.repeat(64);
  const flowScenario = (extra = {}) => ({ id: scenarioId, name: 'Flujo grabado', file: 'flujo.feature', sheet: 'Flujo', blockedReason: '', cases: [
    { id: webCaseId, name: 'Caso 1', index: 1, line: 4, execution: 'NO' },
    { id: flowCase, name: 'Caso 2', index: 2, line: null, execution: 'SI' },
  ], ...extra });
  listCasesHook = async () => [flowScenario({ blockedReason: 'Hoja no declarada.' }),
    { id: unrelated, name: 'Login', file: 'example.feature', blockedReason: '', cases: [] }];
  const blocked = await post(planRoute, { projectId: project.id });
  assert.equal(blocked.status, 409);
  assert.match((await blocked.json()).error, /Flujo grabado: Hoja no declarada/);
  listCasesHook = async () => [flowScenario(), { id: unrelated, name: 'Login', file: 'example.feature', blockedReason: '',
    cases: [{ id: 'e'.repeat(64), name: 'Otro', index: 1, line: 3, execution: 'SI' }] }];
  const plan = await (await post(planRoute, { projectId: project.id })).json();
  assert.deepEqual(plan.selections, [{ scenarioId, caseIds: [webCaseId] }]);
  assert.deepEqual(plan.scenarios.map((scenario) => scenario.name), ['Flujo grabado']);
  const review = await (await post('/api/automation/review', { projectId: project.id, consent: true, flowProposalId: proposal.proposalId })).json();
  assert.equal(review.testable, true);
  assert.equal((await post('/api/automation/review', { projectId: project.id, consent: true, flowProposalId: 'no-valido' })).status, 400);
  const unlinked = await (await post('/api/automation/review', { projectId: project.id, consent: true })).json();
  assert.equal(unlinked.testable, false);
  const summary = (scenarios, failed) => `1 feature passed, 0 failed, 0 skipped\n${scenarios} scenarios passed, ${failed} failed, 0 skipped\n4 steps passed, ${failed} failed, 0 skipped, 0 undefined\n`;
  for (const [output, exitCode, status] of [[summary(1, 0), 0, 'aprobado'], [summary(0, 1), 1, 'fallido'], ['Proceso sin resumen', 0, 'sin_resumen']]) {
    executeCasesHook = async () => ({ scenarios: [], exitCode, signal: null, output });
    const execution = await (await post('/api/executor/web', { projectId: project.id, selections: plan.selections, confirm: true })).json();
    assert.equal(execution.verification.status, status);
  }
});

test('conecta una grabación real local con la propuesta y aprobación sin diseño', { timeout: 30000 }, async (t) => {
  const root = path.resolve('framework-automation-als-main');
  const driver = path.join(root, 'WEB', '.venv', 'Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs');
  try {
    await readFile(driver);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('Playwright del framework no está instalado.');
    return;
  }
  const { chromium } = await import(pathToFileURL(driver).href);
  const fixture = createHttpServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><input id="nombre"><button id="enviar">Enviar</button>');
  });

  await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  let actualRecording;
  t.after(async () => {
    recordingHook = undefined;
    if (actualRecording) await actualRecording.stop();
    await new Promise((resolve, reject) => fixture.close((error) => error ? reject(error) : resolve()));
  });
  recordingHook = async (_root, url) => {
    actualRecording = await startWebRecording(root, url, { chromium, headless: true });
    return actualRecording;
  };
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Flujo local grabado' })).json();
  const started = await post('/api/automation/recordings/start', {
    projectId: project.id, url: `http://127.0.0.1:${fixture.address().port}/`, confirm: true,
  });
  assert.equal(started.status, 201);
  const session = await started.json();
  await actualRecording.page.locator('#nombre').fill('valor ficticio');
  await actualRecording.page.locator('#enviar').click();
  const stopped = await (await post(`/api/automation/recordings/${session.id}/stop`, { projectId: project.id })).json();
  assert.ok(stopped.steps.some((step) => step.action === 'fill' && step.value === 'valor ficticio'));
  assert.ok(stopped.steps.some((step) => step.action === 'click' && step.selector === '#enviar'));
  const proposal = await post('/api/automation', {
    projectId: project.id, consent: true, recordingReviewed: true, recordedSteps: stopped.steps, expectedResult: 'El formulario muestra el resultado.',
  });
  assert.equal(proposal.status, 200);
  const result = await proposal.json();
  assert.deepEqual(automationCalls.at(-1).recordedSteps, stopped.steps);
  assert.equal((await post(`/api/automation/proposals/${result.proposalId}/changes/${result.changes[0].id}/apply`, {
    projectId: project.id, confirm: true,
  })).status, 200);
  assert.equal((await fetch(`${base}/api/automation/recordings/${session.id}?projectId=${project.id}`, {
    method: 'DELETE', headers,
  })).status, 204);
});

test('aprueba hoja, columnas y filas por separado sin alterar el Excel antes de cada confirmación', async (t) => {
  t.after(() => { automationHook = undefined; });
  automationHook = () => ({ respuesta: 'Propuesta con datos ficticios y validaciones pendientes.', cambios: [{
    tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Preparar datos de búsqueda',
    hojas: [
      { hoja: 'Busqueda', crear: true, columnas: ['Ejecutar', 'url', 'busqueda'],
        filas: [{ Ejecutar: 'NO', url: 'https://example.test', busqueda: 'dato ficticio' }] },
      { hoja: 'Login', columnas: ['referencia'], filas: [{ Ejecutar: 'NO', referencia: 'ejemplo' }] },
    ],
  }] });
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Cambios Excel supervisados' })).json();
  const workbookPath = path.join(directory, 'framework', 'WEB', 'src', 'test', 'resources', 'data', 'excel', 'Data.xlsx');
  const original = await readFile(workbookPath);
  const originalSheets = await readExcelFile(original);
  const proposal = await post('/api/automation', {
    projectId: project.id, consent: true, recordingReviewed: true, expectedResult: 'Se muestra la búsqueda.',
    recordedSteps: [{ action: 'fill', page: 'http://example.test/', selector: '#search', value: 'ficticio' }],
  });
  assert.equal(proposal.status, 200);
  const result = await proposal.json();
  assert.deepEqual(result.changes.map((item) => item.operacion),
    ['crear hoja', 'agregar columna', 'agregar columna', 'anexar filas', 'agregar columna', 'anexar filas']);
  assert.deepEqual(await readFile(workbookPath), original);
  const apply = (item, confirm = true) => post(`/api/automation/proposals/${result.proposalId}/changes/${item.id}/apply`, {
    projectId: project.id, confirm,
  });
  assert.equal((await apply(result.changes[1])).status, 409);
  assert.equal((await apply(result.changes[0], false)).status, 400);
  assert.deepEqual(await readFile(workbookPath), original);
  for (const [index, item] of result.changes.entries()) {
    const before = await readFile(workbookPath);
    const applied = await apply(item);
    assert.equal(applied.status, 200, await applied.clone().text());
    const output = await applied.json();
    assert.deepEqual(await readFile(output.backup), before);
    const sheets = await readExcelFile(await readFile(workbookPath));
    if (index === 0) assert.deepEqual(sheets.find((sheet) => sheet.sheet === 'Busqueda').data, [['Ejecutar']]);
    if (index === 1) assert.deepEqual(sheets.find((sheet) => sheet.sheet === 'Busqueda').data, [['Ejecutar', 'url']]);
    if (index === 3) assert.deepEqual(sheets.find((sheet) => sheet.sheet === 'Busqueda').data, [
      ['Ejecutar', 'url', 'busqueda'], ['NO', 'https://example.test', 'dato ficticio'],
    ]);
  }
  const sheets = await readExcelFile(await readFile(workbookPath));
  const originalLogin = originalSheets.find((sheet) => sheet.sheet === 'Login').data;
  assert.deepEqual(sheets.find((sheet) => sheet.sheet === 'Login').data, [
    [...originalLogin[0], 'referencia'],
    ...originalLogin.slice(1).map((row) => [...row, null]),
    ['NO', null, 'ejemplo'],
  ]);
});

test('si la propuesta del agente no se puede preparar, una grabación igualmente genera un flujo nuevo', async (t) => {
  t.after(() => { automationHook = undefined; });
  automationHook = () => ({ respuesta: 'Propuesta inválida', cambios: [{
    tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Hoja repetida',
    hojas: [{ hoja: 'Login', crear: true, columnas: ['Ejecutar'] }],
  }] });
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Grabación con propuesta inválida' })).json();
  const response = await post('/api/automation', {
    projectId: project.id, consent: true, recordingReviewed: true,
    recordedSteps: [{ action: 'click', page: 'http://example.test/', selector: '#boton', value: '' }],
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.match(result.answer, /se generó el flujo nuevo directamente desde la grabación/);
  assert.ok(result.changes.some((change) => /\\features\\flujo_example\.feature$/.test(change.ruta)));
  assert.ok(result.changes.some((change) => change.operacion === 'crear hoja'));
});

test('rechaza una aprobación pendiente si otra persona modificó el Excel', async (t) => {
  t.after(() => { automationHook = undefined; });
  automationHook = () => ({ respuesta: 'Propuesta simulada', cambios: [{
    tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Agregar columnas',
    hojas: [{ hoja: 'Login', columnas: ['columnaA', 'columnaB'] }],
  }] });
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Conflicto Excel' })).json();
  const response = await post('/api/automation', {
    projectId: project.id, consent: true, recordingReviewed: true, expectedResult: 'Se muestra el resultado.',
    recordedSteps: [{ action: 'click', page: 'http://example.test/', selector: '#boton', value: '' }],
  });
  assert.equal(response.status, 200);
  const proposal = await response.json();
  const apply = (item) => post(`/api/automation/proposals/${proposal.proposalId}/changes/${item.id}/apply`, {
    projectId: project.id, confirm: true,
  });
  assert.equal((await apply(proposal.changes[0])).status, 200);
  const file = path.join(directory, 'framework', 'WEB', 'src', 'test', 'resources', 'data', 'excel', 'Data.xlsx');
  const latest = await readFile(file);
  await writeFile(file, Buffer.concat([latest, Buffer.from('cambio externo')]));
  assert.equal((await apply(proposal.changes[1])).status, 409);
  assert.deepEqual(await readFile(file), Buffer.concat([latest, Buffer.from('cambio externo')]));
  await writeFile(file, latest);
});

test('depura un escenario por la API: planifica, aplica cada cambio con copia y actualiza el estado del Excel', async (t) => {
  const testRoot = path.join(directory, 'framework', 'WEB', 'src', 'test');
  const files = {
    feature: path.join(testRoot, 'features', 'dep.feature'),
    steps: path.join(testRoot, 'features', 'steps', 'steps_dep.py'),
    page: path.join(testRoot, 'pages', 'pageDep.py'),
    objects: path.join(testRoot, 'pages', 'Objects', 'excelObjects.py'),
    workbook: path.join(testRoot, 'resources', 'data', 'excel', 'Data.xlsx'),
  };
  const originals = { objects: await readFile(files.objects), workbook: await readFile(files.workbook) };
  t.after(async () => {
    listCasesHook = undefined;
    await Promise.all([files.feature, files.steps, files.page].map((file) => rm(file, { force: true })));
    await writeFile(files.objects, originals.objects);
    await writeFile(files.workbook, originals.workbook);
  });
  await writeFile(files.feature, 'Feature: Dep\n\n  @hoja_Dep\n  Scenario Outline: Escenario depurable\n    Given Usuario depura "<datos>"\n\n    Examples:\n      | datos |\n      | 1     |\n');
  await writeFile(files.steps, 'from behave import given\nfrom src.test.pages.pageDep import pageDep\n\n\n@given(\'Usuario depura "{datos}"\')\ndef depura(context, datos):\n    pageDep(context)\n');
  await writeFile(files.page, 'import src.test.pages.Objects.excelObjects as excelObjects\n\n\nclass pageDep:\n    def __init__(self, context):\n        self.hoja = excelObjects.nombreDep\n');
  await writeFile(files.objects, 'nombreExcel = "Data.xlsx"\nnombreDep = "Dep"\n');
  await writeFile(files.workbook, await writeExcelFile([
    { sheet: 'Login', data: [['Ejecutar', 'correo'], ['SI', 'VALOR-EXISTENTE-PRIVADO']] },
    { sheet: 'Dep', data: [['Ejecutar'], ['NO']] },
  ]).toBuffer());
  listCasesHook = async () => [{ id: scenarioId, name: 'Escenario depurable', file: 'dep.feature', line: 4, rows: [9], sheet: 'Dep', sheetDeclared: true,
    blockedReason: '', cases: [{ id: webCaseId, name: 'Caso 1', index: 1, line: 9, execution: 'NO' }] }];
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Depuración' })).json();
  const selections = [{ scenarioId, caseIds: [webCaseId] }];
  assert.equal((await post('/api/executor/web/depuration', { projectId: randomUUID(), selections })).status, 400);
  const response = await post('/api/executor/web/depuration', { projectId: project.id, selections });
  assert.equal(response.status, 200, await response.clone().text());
  const plan = await response.json();
  assert.deepEqual(plan.changes.map((change) => change.operacion), ['eliminar', 'eliminar', 'eliminar', 'modificar', 'eliminar hoja']);
  await readFile(files.feature);
  const apply = (change, projectId = project.id) => post(`/api/automation/proposals/${plan.proposalId}/changes/${change.id}/apply`, { projectId, confirm: true });
  assert.equal((await apply(plan.changes[0], randomUUID())).status, 409);
  for (const change of plan.changes) {
    const applied = await apply(change);
    assert.equal(applied.status, 200, await applied.clone().text());
  }
  for (const file of [files.feature, files.steps, files.page]) await assert.rejects(() => readFile(file), { code: 'ENOENT' });
  assert.equal(await readFile(files.objects, 'utf8'), 'nombreExcel = "Data.xlsx"\n');
  assert.deepEqual((await readExcelFile(await readFile(files.workbook))).map((sheet) => sheet.sheet), ['Login']);
  assert.equal((await apply(plan.changes[0])).status, 409);
});

test('revisa el framework y exige aprobar individualmente reparación y eliminación', async (t) => {
  const testRoot = path.join(directory, 'framework', 'WEB', 'src', 'test');
  const page = path.join(testRoot, 'pages', 'review_test.py');
  const step = path.join(testRoot, 'features', 'steps', 'review_test.py');
  const library = path.join(testRoot, 'library', 'util_web.py');
  const libraryOriginal = await readFile(library);
  t.after(async () => {
    reviewHook = undefined;
    await rm(page, { force: true });
    await rm(step, { force: true });
    await writeFile(library, libraryOriginal);
  });
  await writeFile(page, '# versión original');
  await writeFile(step, '# paso incompleto');
  reviewHook = () => ({ respuesta: 'Paso sin implementación.', siguientesPasos: recoverySteps, cambios: [
    { tipo: 'texto', ruta: 'src\\test\\pages\\review_test.py', motivo: 'Reparar página', contenido: '# página corregida' },
    { tipo: 'eliminar', ruta: 'src\\test\\features\\steps\\review_test.py', motivo: 'Retirar paso incompleto',
      impacto: 'Revisar escenarios que usen este paso.' },
  ] });
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Revisión del framework' })).json();
  const other = await (await post('/api/projects', { name: 'Proyecto sin revisión' })).json();
  const beforeCalls = reviewCalls.length;
  assert.equal((await post('/api/automation/review', { projectId: project.id })).status, 400);
  assert.equal(reviewCalls.length, beforeCalls);
  const response = await post('/api/automation/review', { projectId: project.id, consent: true });
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.mode, 'review');
  assert.deepEqual(result.siguientesPasos, recoverySteps);
  assert.equal(result.alignment.estado, 'no_comprobado');
  assert.equal(reviewCalls.at(-1).comparacion_estatica.estado, 'no_comprobado');
  assert.equal(result.changes[1].operacion, 'eliminar');
  assert.equal(await readFile(page, 'utf8'), '# versión original');
  assert.equal(await readFile(step, 'utf8'), '# paso incompleto');
  assert.ok(reviewCalls.at(-1).archivos.some((item) => item.ruta === 'src\\test\\library\\util_web.py'));
  assert.ok(!JSON.stringify(reviewCalls.at(-1).excel).includes('VALOR-EXISTENTE-PRIVADO'));
  const apply = (item, projectId, confirm = true) => post(`/api/automation/proposals/${result.proposalId}/changes/${item.id}/apply`, {
    projectId, confirm,
  });
  assert.equal((await apply(result.changes[1], other.id)).status, 409);
  assert.equal((await apply(result.changes[1], project.id, false)).status, 400);
  assert.equal((await apply(result.changes[0], project.id)).status, 200);
  const deleted = await apply(result.changes[1], project.id);
  assert.equal(deleted.status, 200, await deleted.clone().text());
  const applied = await deleted.json();
  assert.equal(await readFile(applied.backup, 'utf8'), '# paso incompleto');
  await assert.rejects(() => readFile(step), { code: 'ENOENT' });
  assert.equal(await readFile(page, 'utf8'), '# página corregida');

  await writeFile(step, '# paso incompleto');
  const second = await (await post('/api/automation/review', { projectId: project.id, consent: true })).json();
  await writeFile(library, '# cambio externo');
  const stale = await post(`/api/automation/proposals/${second.proposalId}/changes/${second.changes[1].id}/apply`, {
    projectId: project.id, confirm: true,
  });
  assert.equal(stale.status, 409);
  assert.equal(await readFile(step, 'utf8'), '# paso incompleto');
});

test('valida la conversación de revisión y consulta el framework actualizado en cada turno', async (t) => {
  const page = path.join(directory, 'framework', 'WEB', 'src', 'test', 'pages', 'chat_test.py');
  t.after(() => rm(page, { force: true }));
  await writeFile(page, '# versión uno');
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (body) => fetch(`${base}/api/automation/review`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await fetch(`${base}/api/projects`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ name: 'Chat de revisión' }),
  })).json();
  const user = { role: 'user', content: 'Revisa la página.', extra: 'ignorar' };
  const before = reviewCalls.length;
  assert.equal((await post({ projectId: project.id, messages: [user] })).status, 400);
  for (const messages of [
    null, 'texto', [{ role: 'assistant', content: 'Respuesta' }], [user, user],
    [user, { role: 'assistant', content: '' }, user],
    [{ role: 'user', content: 'a'.repeat(4001) }],
    [user, { role: 'assistant', content: 'a'.repeat(20001) }, user],
    Array.from({ length: 13 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: 'x' })),
  ]) {
    assert.equal((await post({ projectId: project.id, consent: true, messages })).status, 400);
  }
  assert.equal(reviewCalls.length, before);
  assert.equal((await post({ projectId: project.id, consent: true, messages: [user] })).status, 200);
  assert.deepEqual(reviewConversations.at(-1), [{ role: 'user', content: 'Revisa la página.' }]);
  assert.ok(reviewCalls.at(-1).archivos.some((item) => item.ruta.endsWith('chat_test.py') && item.contenido === '# versión uno'));
  await writeFile(page, '# versión dos');
  const messages = [user, { role: 'assistant', content: 'Propuesta anterior.' }, { role: 'user', content: 'Revisa de nuevo.' }];
  assert.equal((await post({ projectId: project.id, consent: true, messages })).status, 200);
  assert.deepEqual(reviewConversations.at(-1), messages.map(({ role, content }) => ({ role, content })));
  assert.ok(reviewCalls.at(-1).archivos.some((item) => item.ruta.endsWith('chat_test.py') && item.contenido === '# versión dos'));
  const maxHistory = Array.from({ length: 11 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: 'x' }));
  assert.equal((await post({ projectId: project.id, consent: true, messages: maxHistory })).status, 200);
  assert.deepEqual(reviewConversations.at(-1), maxHistory);
});

test('el revisor independiente acompaña al diseño y a la propuesta, es opcional y no bloquea al autor', async (t) => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  t.after(() => { criticHook = undefined; });
  const project = await (await post('/api/projects', { name: 'Revisor independiente' })).json();
  const document = await store.add(Buffer.from('El sistema permite el ingreso.'), 'revisor.txt');
  const before = criticCalls.length;
  const design = await (await post('/api/designer', { question: 'Diseñar', documentIds: [document.id], consent: true, projectId: project.id })).json();
  assert.equal(design.review.veredicto, 'aprobable');
  assert.equal(criticCalls.length, before + 1);
  const call = criticCalls.at(-1);
  assert.equal(call.kind, 'designer');
  assert.ok(call.parent.id && call.parent.agent === 'designer', 'es una tarea hija del autor');
  assert.deepEqual(call.scope.documents.ids, [document.id], 'el revisor solo ve los documentos de la tarea');
  assert.ok(call.design.trace, 'recibe la entrega con su trazabilidad');

  const skipped = await (await post('/api/designer', { question: 'Diseñar', documentIds: [document.id], consent: true, projectId: project.id, independentReview: false })).json();
  assert.equal(skipped.review, null);
  assert.equal(criticCalls.length, before + 1);

  criticHook = async () => { throw new Error('modelo no disponible'); };
  const degraded = await post('/api/designer', { question: 'Diseñar', documentIds: [document.id], consent: true, projectId: project.id });
  assert.equal(degraded.status, 200, 'un fallo del revisor no pierde el trabajo del diseñador');
  assert.match((await degraded.json()).review.error, /modelo no disponible/);

  criticHook = async () => ({ contractVersion: 1, veredicto: 'con_objeciones', resumen: 'Hay un problema.', objeciones: [
    { id: 'OBJ-1', severidad: 'alta', tipo: 'cobertura', referencia: 'RF-1', problema: 'TEXTO-SENSIBLE-DE-OBJECION', sugerencia: 'Agregar caso.', origen: 'revisor' }],
  meta: { requestedModel: 'otro', modelsUsed: ['otro'], generatorModels: ['auto'], independent: true, skills: [], tools: { total: 2 } } });
  const proposal = await (await post('/api/automation', {
    projectId: project.id, consent: true, recordingReviewed: true,
    recordedSteps: [{ action: 'fill', page: 'http://example.test/', selector: '#nombre', value: 'ficticio' }],
  })).json();
  assert.equal(proposal.review.objeciones[0].severidad, 'alta');
  assert.equal(criticCalls.at(-1).kind, 'automation');
  assert.ok(criticCalls.at(-1).scope.framework.files.length > 0 && criticCalls.at(-1).scope.excel.sheets.length > 0);

  const { entries } = await (await fetch(`${base}/api/audit?event=critic&limit=50`, { headers })).json();
  const finished = entries.find((entry) => entry.event === 'critic.finished' && entry.status === 'con_objeciones');
  assert.deepEqual(finished.objections, { total: 1, alta: 1, media: 0, baja: 0 });
  assert.equal(finished.independent, true);
  assert.deepEqual(finished.generatorModels, ['auto']);
  assert.ok(entries.some((entry) => entry.event === 'critic.failed' && /modelo no disponible/.test(entry.error)));
  assert.ok(!JSON.stringify(entries).includes('TEXTO-SENSIBLE-DE-OBJECION'), 'la auditoría guarda referencias y conteos, no el texto de las objeciones');
});

test('autocorrección: usa el fallo real de la ejecución, limita los intentos y no se salta las aprobaciones', async (t) => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Autocorrección' })).json();
  t.after(() => { automationHook = undefined; listCasesHook = undefined; executeCasesHook = undefined; reviewHook = undefined; });
  automationHook = () => ({ respuesta: 'Flujo propuesto', cambios: [{
    tipo: 'texto', ruta: 'src\\test\\features\\reparar.feature', motivo: 'Escenario del flujo',
    contenido: 'Feature: Reparar\n  Scenario Outline: Flujo reparable\n    Given un usuario\n',
  }] });
  const proposal = await (await post('/api/automation', {
    projectId: project.id, consent: true, recordingReviewed: true,
    recordedSteps: [{ action: 'fill', page: 'http://example.test/', selector: '#nombre', value: 'ficticio' }],
  })).json();
  assert.equal((await post(`/api/automation/proposals/${proposal.proposalId}/changes/${proposal.changes[0].id}/apply`, { projectId: project.id, confirm: true })).status, 200);
  const failing = 'f'.repeat(64);
  listCasesHook = async () => [{ id: scenarioId, name: 'Flujo reparable', file: 'reparar.feature', sheet: 'Reparar', blockedReason: '',
    cases: [{ id: failing, name: 'Caso 1', index: 1, line: 4, execution: 'SI' }] }];
  const plan = await (await post(`/api/automation/proposals/${proposal.proposalId}/test-plan`, { projectId: project.id })).json();
  const output = '1 feature passed, 0 failed, 0 skipped\n0 scenarios passed, 1 failed, 0 skipped\n2 steps passed, 1 failed, 0 skipped, 0 undefined\n';
  executeCasesHook = async (root) => {
    await writeFile(path.join(root, 'WEB', 'json.pretty.output'), JSON.stringify([{ elements: [{ name: 'Flujo reparable', steps: [
      { keyword: 'When', name: 'escribo el nombre', result: { status: 'failed', error_message: 'Traceback\nTimeoutError: selector #nombre no encontrado' } }] }] }]));
    return { scenarios: [], exitCode: 1, signal: null, output };
  };
  const run = async () => (await post('/api/executor/web', { projectId: project.id, selections: plan.selections, confirm: true })).json();
  const first = await run();
  assert.equal(first.verification.failures[0].error, 'TimeoutError: selector #nombre no encontrado');

  const repair = (body) => post('/api/automation/repair', { projectId: project.id, consent: true, proposalId: proposal.proposalId, executionId: first.executionId, ...body });
  assert.equal((await repair({ consent: false })).status, 400);
  assert.equal((await repair({ executionId: randomUUID() })).status, 409, 'solo acepta ejecuciones registradas por el servidor');
  assert.equal((await repair({ proposalId: randomUUID() })).status, 409);
  assert.equal((await post('/api/automation/repair', { projectId: (await (await post('/api/projects', { name: 'Otro' })).json()).id, consent: true, proposalId: proposal.proposalId, executionId: first.executionId })).status, 409);

  reviewHook = () => ({ respuesta: 'Corrijo el selector.', cambios: [{
    tipo: 'texto', ruta: 'src\\test\\features\\reparar.feature', motivo: 'Corregir el escenario',
    contenido: 'Feature: Reparar\n  Scenario Outline: Flujo reparable\n    Given un usuario corregido\n',
  }] });
  const attempt = await (await repair({ maxAttempts: 2 })).json();
  assert.deepEqual(attempt.repair, { attempt: 1, max: 2, remaining: 1 });
  assert.equal(attempt.testable, true, 'hereda los escenarios que se prueban');
  assert.equal(attempt.changes[0].status, 'pending', 'el usuario sigue aprobando cada cambio');
  assert.match(reviewConversations.at(-1)[0].content, /intento de corrección 1 de 2/);
  assert.match(reviewConversations.at(-1)[0].content, /TimeoutError: selector #nombre no encontrado/);
  assert.equal((await repair()).status, 409, 'una ejecución solo sirve para un intento');

  assert.equal((await post(`/api/automation/proposals/${attempt.proposalId}/changes/${attempt.changes[0].id}/apply`, { projectId: project.id, confirm: true })).status, 200);
  const second = await run();
  const next = (body = {}) => post('/api/automation/repair', { projectId: project.id, consent: true, proposalId: attempt.proposalId, executionId: second.executionId, ...body });
  const again = await next({ maxAttempts: 3 });
  assert.equal(again.status, 200);
  assert.deepEqual((await again.json()).repair, { attempt: 2, max: 2, remaining: 0 }, 'el máximo lo fija el primer intento y no se amplía');
  const third = await run();
  const blocked = await post('/api/automation/repair', { projectId: project.id, consent: true, proposalId: proposal.proposalId, executionId: third.executionId });
  assert.equal(blocked.status, 409);
  assert.match((await blocked.json()).error, /máximo de 2 intento/);
  const { entries } = await (await fetch(`${base}/api/audit?event=repair&limit=20`, { headers })).json();
  assert.equal(entries.filter((entry) => entry.event === 'repair.attempt').length, 2);
});

test('encadenado: Test Designer trabaja sobre una entrega pendiente, pero el diseño no se aprueba antes que su fuente', async () => {
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const post = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
  const patch = (route, body) => fetch(`${base}${route}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify(body) });
  const project = await (await post('/api/projects', { name: 'Encadenado' })).json();
  const document = await store.add(Buffer.from('El sistema permite el ingreso del usuario.'), 'encadenado.txt');
  const analyst = await (await post('/api/analyst', { question: 'Analiza el ingreso', documentIds: [document.id], consent: true, projectId: project.id })).json();
  const body = { question: 'Diseña', documentIds: [document.id], consent: true, projectId: project.id, analystRunId: analyst.executionId };

  const strict = await post('/api/designer', body);
  assert.equal(strict.status, 409, 'sin encadenar exige una entrega aprobada');
  const calls = designerCalls.length;
  const chained = await post('/api/designer', { ...body, allowPending: true });
  assert.equal(chained.status, 200);
  const design = await chained.json();
  assert.equal(design.usedAnalystInput, true);
  assert.deepEqual(designerCalls[calls].handoff.requerimientos, sampleAnswer.requerimientos, 'el diseñador recibe lo que generó el analista');
  const { runs } = await (await fetch(`${base}/api/activity`, { headers })).json();
  assert.equal(runs.find((run) => run.id === design.executionId).analystReview, 'pending');

  const early = await patch(`/api/executions/${design.executionId}/review`, { decision: 'approved' });
  assert.equal(early.status, 409);
  assert.match((await early.json()).error, /Primero aprueba la entrega de QA Analyst versión 1/);
  assert.equal((await patch(`/api/executions/${analyst.executionId}/review`, { decision: 'approved' })).status, 200);
  assert.equal((await patch(`/api/executions/${design.executionId}/review`, { decision: 'approved' })).status, 200);
});

test('la auditoría registra quién, cuándo, qué agente, modelo, fuentes y archivos sin guardar consultas ni contenido', async () => {
  const { entries, total } = await (await fetch(`${base}/api/audit?limit=1000`, { headers })).json();
  assert.ok(total > 10);
  assert.ok(entries.every((entry) => entry.actor.user === 'tester' && entry.at && entry.hash && entry.prev));
  const finished = entries.filter((entry) => entry.event === 'task.finished');
  const analyst = finished.find((entry) => entry.agent === 'analyst' && entry.status === 'completed');
  assert.equal(analyst.model, 'auto');
  assert.ok(analyst.sources.length > 0 && analyst.sources.every((source) => source.name && source.documentId));
  assert.ok(analyst.reportId && analyst.runId && analyst.durationMs >= 0);
  assert.deepEqual(analyst.skills.map((item) => item.name), ['acceptance-criteria', 'gap-detection', 'requirements-extraction', 'risk-assessment']);
  assert.ok(analyst.skills.every((item) => /^[0-9a-f]{64}$/.test(item.sha256) && item.version === '1.0.0'));
  const cancelled = finished.find((entry) => entry.agent === 'intelligence' && entry.status === 'cancelled');
  assert.ok(cancelled, 'la tarea cancelada también queda registrada');
  const changed = entries.find((entry) => entry.event === 'file.changed' && entry.agent === 'automation' && entry.files[0].after);
  assert.ok(changed.files[0].ruta && changed.files[0].before !== undefined, 'registra el archivo y sus huellas antes y después');
  assert.ok(entries.some((entry) => entry.event === 'file.changed' && entry.files[0].tipo === 'eliminar' && entry.files[0].after === null), 'las eliminaciones también quedan registradas');
  assert.ok(entries.some((entry) => entry.event === 'review.decided' && entry.status));
  assert.ok(entries.some((entry) => entry.event === 'document.uploaded'));
  const serialized = JSON.stringify(entries);
  assert.ok(!serialized.includes('SECRETO-DE-PRUEBA') && !serialized.includes('VALOR-EXISTENTE-PRIVADO'), 'no guarda consultas ni datos');

  const byAgent = await (await fetch(`${base}/api/audit?agent=analyst&event=task`, { headers })).json();
  assert.ok(byAgent.entries.length >= 2 && byAgent.entries.every((entry) => entry.agent === 'analyst' && entry.event.startsWith('task.')));
  assert.deepEqual(Object.keys(await (await fetch(`${base}/api/audit/verify`, { headers })).json()), ['ok', 'entries', 'head']);
  assert.equal((await (await fetch(`${base}/api/audit/verify`, { headers })).json()).ok, true);
  const csv = await fetch(`${base}/api/audit?format=csv`, { headers });
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(await csv.text(), /seq,at,actor,event,agent/);
  assert.equal((await fetch(`${base}/api/audit?limit=abc`, { headers })).status, 400);
  assert.equal((await fetch(`${base}/api/audit`)).status, 401);
});
