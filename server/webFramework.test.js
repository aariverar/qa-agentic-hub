import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import writeExcelFile from 'write-excel-file/node';
import { listWebCases, listWebScenarios, listWebTags, proposeWebCases, runWebCases, runWebScenario, runWebTag } from './webFramework.js';

test('solo ofrece etiquetas existentes y no ejecuta sin entorno WEB', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-web-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const features = path.join(root, 'WEB', 'src', 'test', 'features');
  await mkdir(features, { recursive: true });
  await writeFile(path.join(features, 'example.feature'), '@Login @smoke\nFeature: Ejemplo\n# @ignorado\n');
  assert.deepEqual((await listWebTags(root)).map((item) => item.tag), ['Login', 'smoke']);
  await assert.rejects(() => runWebTag(root, 'Login or smoke'), { status: 400 });
  await assert.rejects(() => runWebTag(root, 'NoExiste'), { status: 400 });
  await assert.rejects(() => runWebTag(root, 'Login'), { status: 409 });
});

test('selecciona múltiples escenarios y filas sin ejecutar las no elegidas', async () => {
  const first = 'a'.repeat(64);
  const second = 'b'.repeat(64);
  const case1 = 'c'.repeat(64);
  const case2 = 'd'.repeat(64);
  const case3 = 'e'.repeat(64);
  const scenarios = [
    { id: first, name: 'Login', file: 'login.feature', sheet: 'Login', blockedReason: '', cases: [
      { id: case1, name: 'Caso 1', index: 1, line: 8, execution: 'SI' },
      { id: case2, name: 'Caso 2', index: 2, line: 9, execution: 'NO' },
      { id: case3, name: 'Caso 3', index: 3, line: null, execution: 'SI' },
    ] },
    { id: second, name: 'Registro', file: 'registro.feature', sheet: 'Registro', blockedReason: '', cases: [
      { id: case1, name: 'Registro 1', index: 1, line: 12, execution: 'SI' },
    ] },
  ];
  const calls = [];
  const options = { listCases: async () => scenarios, runProcess: async (...args) => {
    calls.push(args);
    return { exitCode: 0, signal: null, output: 'simulado' };
  } };
  const selections = [{ scenarioId: first, caseIds: [case2] }, { scenarioId: second, caseIds: [case1] }];
  const result = await runWebCases('root', selections, options);
  assert.deepEqual(result.scenarios.map((item) => item.name), ['Login', 'Registro']);
  assert.deepEqual(calls, [['root', ['--format=json.pretty', '--tags=~setup', '--tags=~teardown',
    `${path.join('src', 'test', 'features', 'login.feature')}:9`,
    `${path.join('src', 'test', 'features', 'registro.feature')}:12`], { Login: [2], Registro: [1] }]]);
  await assert.rejects(() => runWebCases('root', [{ scenarioId: first, caseIds: [case3] }], options), /pendientes de aprobación/);
  await assert.rejects(() => runWebCases('root', [{ scenarioId: first, caseIds: [case2, case2] }], options), { status: 400 });
  await assert.rejects(() => runWebCases('root', [{ scenarioId: first, caseIds: ['f'.repeat(64)] }], options), /Excel cambió/);
  assert.equal(calls.length, 1);
});

test('propone ejemplos sin modificar el feature antes de su aprobación', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-cases-proposal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const features = path.join(root, 'WEB', 'src', 'test', 'features');
  await mkdir(features, { recursive: true });
  const file = 'demo.feature';
  const source = 'Feature: Ejemplo\n  Scenario Outline: Primero\n    Given dato "<datos>"\n    Examples:\n      | datos |\n      | 1 |\n';
  await writeFile(path.join(features, file), source);
  const hash = createHash('sha256').update(source).digest('hex');
  const id = createHash('sha256').update(`${file}\0${hash}\0${2}`).digest('hex');
  const caseId = 'c'.repeat(64);
  const options = { listCases: async () => [{
    id, name: 'Primero', file, line: 2, rows: [6], sheet: 'Login', blockedReason: '',
    cases: [{ id: caseId, index: 2, line: null, execution: 'NO', name: 'Caso 2' }],
  }] };
  const result = await proposeWebCases(root, [{ scenarioId: id, caseIds: [caseId] }], options);
  assert.equal(result.cambios[0].contenido, `${source}      | 2 |\n`);
  assert.equal(await readFile(path.join(features, file), 'utf8'), source);
  await writeFile(path.join(features, file), `${source}# cambio externo\n`);
  await assert.rejects(() => proposeWebCases(root, [{ scenarioId: id, caseIds: [caseId] }], options), { status: 409 });
});

test('selecciona todas las filas del outline y rechaza casos ambiguos u obsoletos', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-scenario-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const features = path.join(root, 'WEB', 'src', 'test', 'features');
  const interpreter = path.join(root, 'WEB', '.venv', 'Scripts');
  await mkdir(path.join(features, 'sub'), { recursive: true });
  await mkdir(interpreter, { recursive: true });
  await writeFile(path.join(interpreter, 'python.exe'), '');
  const file = path.join(features, 'sub', 'pruebas.feature');
  await writeFile(file, 'Feature: Ejemplo\n');
  const name = path.join('sub', 'pruebas.feature');
  const parse = async (_python, files) => {
    assert.deepEqual(files.map((item) => item.name), [name]);
    return [
      { file: name, name: 'Ingreso válido', line: 2, rows: [7, 8], special: false },
      { file: name, name: 'Duplicado', line: 10, rows: [14], special: false },
      { file: name, name: 'duplicado', line: 16, rows: [20], special: false },
      { file: name, name: 'Sin ejemplos', line: 22, rows: [], special: false },
      { file: name, name: 'Preparación', line: 24, rows: [28], special: true },
    ];
  };
  const listScenarios = (directory) => listWebScenarios(directory, parse);
  const scenarios = await listScenarios(root);
  const selected = scenarios.find((item) => item.name === 'Ingreso válido');
  assert.deepEqual(selected.rows, [7, 8]);
  assert.equal(selected.blockedReason, '');
  assert.match(scenarios.find((item) => item.name === 'Duplicado').blockedReason, /mismo nombre/);
  assert.match(scenarios.find((item) => item.name === 'duplicado').blockedReason, /mismo nombre/);
  assert.match(scenarios.find((item) => item.name === 'Sin ejemplos').blockedReason, /no tiene filas/);
  assert.match(scenarios.find((item) => item.name === 'Preparación').blockedReason, /setup y teardown/);

  const calls = [];
  const runProcess = async (directory, args) => {
    calls.push({ directory, args });
    return { exitCode: 0, signal: null, output: 'simulado' };
  };
  const options = { listScenarios, runProcess };
  const result = await runWebScenario(root, selected.id, options);
  assert.deepEqual(result.scenario, { name: 'Ingreso válido', file: name, line: 2 });
  assert.deepEqual(calls, [{ directory: root, args: [
    '--format=json.pretty', '--tags=~setup', '--tags=~teardown',
    `${path.join('src', 'test', 'features', name)}:7`,
    `${path.join('src', 'test', 'features', name)}:8`,
  ] }]);
  await assert.rejects(() => runWebScenario(root, '../feature:7', options), { status: 400 });
  for (const item of scenarios.filter((scenario) => scenario.blockedReason)) {
    await assert.rejects(() => runWebScenario(root, item.id, options), { status: 409 });
  }
  await writeFile(file, 'Feature: Ejemplo actualizado\n');
  await assert.rejects(() => runWebScenario(root, selected.id, options), { status: 409 });
  assert.equal(calls.length, 1);
  await assert.rejects(() => listWebScenarios(root, async () => [
    { file: '..\\outside.feature', name: 'Inválido', line: 1, rows: [2], special: false },
  ]), /escenarios inválidos/);
});

test('comprueba hoja y fila declaradas al ejecutar escenarios Behave locales', { timeout: 30000 }, async (t) => {
  const venv = path.resolve('framework-automation-als-main', 'WEB', '.venv');
  try {
    await access(path.join(venv, 'Scripts', 'python.exe'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el intérprete WEB.');
    return;
  }
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-sheet-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const web = path.join(root, 'WEB');
  const base = path.join(web, 'src', 'test');
  await mkdir(path.join(base, 'features', 'steps'), { recursive: true });
  await mkdir(path.join(base, 'library'), { recursive: true });
  await mkdir(path.join(base, 'resources', 'data', 'excel'), { recursive: true });
  await symlink(venv, path.join(web, '.venv'), 'junction');
  const feature = `Feature: Pruebas
  @hoja_Pruebas
  Scenario Outline: Primero
    Given dato "<datos>"
    Then se comprueba el dato
    Examples:
      | datos |
      | 1 |
      | 2 |
`;
  await writeFile(path.join(base, 'features', 'ejemplo.feature'), feature);
  await writeFile(path.join(base, 'library', 'excel_reader.py'), `
import openpyxl
def data(filename, sheet):
    wb = openpyxl.load_workbook("src/test/resources/data/excel/" + filename)
    rows = list(wb[sheet].values)
    return [dict(zip(rows[0], row)) for row in rows[1:]]
`);
  const workbook = await writeExcelFile([
    { sheet: 'Pruebas', data: [['Ejecutar', 'valor'], ['NO', 'primero'], ['NO', 'segundo']] },
    { sheet: 'Otra', data: [['Ejecutar', 'valor'], ['NO', 'otro']] },
  ]).toBuffer();
  await writeFile(path.join(base, 'resources', 'data', 'excel', 'Data.xlsx'), workbook);
  const steps = path.join(base, 'features', 'steps', 'ejemplo.py');
  const source = (read) => `from behave import given, then
from src.test.library.excel_reader import data
@given('dato "{datos}"')
def cargar(context, datos):
    context.resultado = ${read}
@then('se comprueba el dato')
def comprobar(context):
    assert context.resultado["Ejecutar"] == "SI"
`;
  await writeFile(steps, source('data("Data.xlsx", "Pruebas")[int(datos)-1]'));
  const scenarios = await listWebCases(root);
  assert.equal(scenarios.length, 1);
  assert.equal(scenarios[0].sheet, 'Pruebas');
  assert.equal(scenarios[0].sheetDeclared, true);
  const selected = [{ scenarioId: scenarios[0].id, caseIds: [scenarios[0].cases[1].id] }];
  const success = await runWebCases(root, selected);
  assert.equal(success.exitCode, 0, success.output);
  assert.deepEqual(await readFile(path.join(base, 'resources', 'data', 'excel', 'Data.xlsx')), workbook);

  await writeFile(path.join(base, 'features', 'environment.py'), `
from pathlib import Path
def before_all(context):
    Path("real-run-started").write_text("yes")
`);
  await writeFile(steps, `from behave import given
@given('dato "{datos}"')
def cargar(context, datos):
    pass
`);
  const missingStep = await runWebCases(root, selected);
  assert.notEqual(missingStep.exitCode, 0);
  assert.match(missingStep.output, /No se inició la ejecución/);
  await assert.rejects(() => access(path.join(web, 'real-run-started')), { code: 'ENOENT' });

  await writeFile(steps, source('data("Data.xlsx", "Otra")[int(datos)-1]'));
  const wrongSheet = await runWebCases(root, selected);
  assert.notEqual(wrongSheet.exitCode, 0);
  assert.match(wrongSheet.output, /hoja diferente/);
  await writeFile(steps, source('data("Data.xlsx", "Pruebas")[0]'));
  const wrongRow = await runWebCases(root, selected);
  assert.notEqual(wrongRow.exitCode, 0);
  assert.match(wrongRow.output, /fila distinta/);
  await writeFile(steps, source('{"Ejecutar": "SI"}'));
  const noRead = await runWebCases(root, selected);
  assert.notEqual(noRead.exitCode, 0);
  assert.match(noRead.output, /no leyó la hoja declarada/);
  await writeFile(steps, source('(data("Data.xlsx", "Pruebas"), {"Ejecutar": "SI"})[1]'));
  const unusedRow = await runWebCases(root, selected);
  assert.notEqual(unusedRow.exitCode, 0);
  assert.match(unusedRow.output, /no leyó la hoja declarada/);

  await writeFile(path.join(base, 'features', 'ejemplo.feature'), `${feature}
  @hoja_Otra
  Scenario Outline: Segundo
    Given otro dato "<datos>"
    Then se comprueba el dato
    Examples:
      | datos |
      | 1 |
`);
  await writeFile(steps, `${source('data("Data.xlsx", "Pruebas")[int(datos)-1]')}
@given('otro dato "{datos}"')
def cargar_otro(context, datos):
    context.resultado = data("Data.xlsx", "Otra")[int(datos)-1]
`);
  const both = await listWebCases(root);
  const first = both.find((item) => item.name === 'Primero');
  const second = both.find((item) => item.name === 'Segundo');
  const multiple = await runWebCases(root, [
    { scenarioId: first.id, caseIds: [first.cases[1].id] },
    { scenarioId: second.id, caseIds: [second.cases[0].id] },
  ]);
  assert.equal(multiple.exitCode, 0, multiple.output);
  await writeFile(path.join(base, 'features', 'ejemplo.feature'), `${feature.replace('@hoja_Pruebas', '@hoja_Pruebas @hoja_Otra')}`);
  assert.match((await listWebCases(root))[0].blockedReason, /una sola hoja/);
});
