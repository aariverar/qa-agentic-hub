import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readExcelFile from 'read-excel-file/node';
import writeExcelFile from 'write-excel-file/node';
import { applyWebChange } from './webAutomation.js';
import { planWebDepuration } from './webDepuration.js';

const id = (letter) => letter.repeat(64);
const goodValidation = async () => ({ ok: true, message: 'Validación simulada' });
const carritoFeature = `Feature: Carrito

  @hoja_Carrito
  Scenario Outline: Buscar y comprar
    Given Usuario ingresa al carrito "<datos>"
    When Usuario compra el producto

    Examples:
      | datos |
      | 1     |
`;
const carritoSteps = `from behave import given, when
from src.test.pages.pageCarrito import pageCarrito


@given('Usuario ingresa al carrito "{datos}"')
def ingresar(context, datos):
    context.page = pageCarrito(context)


@when('Usuario compra el producto')
def comprar(context):
    context.page.comprar()
`;
const carritoPage = `from src.test.library.excel_reader import data
import src.test.pages.Objects.excelObjects as excelObjects


class pageCarrito:
    def fila(self, indice):
        return data(excelObjects.nombreExcel, excelObjects.nombreCarrito)[indice][excelObjects.columnEjecucion]

    def comprar(self):
        return excelObjects.columnBusqueda
`;
const loginFeature = `Feature: Login

  @hoja_Login
  Scenario Outline: Login correcto
    Given Usuario inicia sesion "<datos>"

    Examples:
      | datos |
      | 1     |
`;
const loginSteps = `from behave import given
import src.test.pages.Objects.excelObjects as excelObjects


@given('Usuario inicia sesion "{datos}"')
def login(context, datos):
    return excelObjects.nombreExcel, excelObjects.nombreLogin, excelObjects.columnEjecucion
`;
const objects = `nombreExcel = "Data.xlsx"
nombreCarrito = "Carrito"
nombreLogin = "Login"
columnEjecucion = "Ejecutar"
columnBusqueda = "busqueda"
`;

async function fixture(t, { shared = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-depuration-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = path.join(root, 'WEB', 'src', 'test');
  for (const dir of ['features\\steps', 'pages\\Objects', 'library', 'resources\\data\\excel']) {
    await mkdir(path.join(base, ...dir.split('\\')), { recursive: true });
  }
  await writeFile(path.join(base, 'features', 'carrito.feature'), carritoFeature);
  await writeFile(path.join(base, 'features', 'login.feature'), shared
    ? `${loginFeature}\n  Scenario: Reutiliza compra\n    When Usuario compra el producto\n` : loginFeature);
  await writeFile(path.join(base, 'features', 'environment.py'), '# hooks');
  await writeFile(path.join(base, 'features', 'steps', 'steps_carrito.py'), carritoSteps);
  await writeFile(path.join(base, 'features', 'steps', 'steps_login.py'), loginSteps);
  await writeFile(path.join(base, 'pages', 'pageCarrito.py'), carritoPage);
  await writeFile(path.join(base, 'pages', 'Objects', 'excelObjects.py'), objects);
  for (const file of ['excel_reader.py', 'util_web.py', 'word_generate.py']) await writeFile(path.join(base, 'library', file), '# ejemplo');
  const workbook = await writeExcelFile([
    { sheet: 'Login', data: [['Ejecutar', 'correo'], ['SI', 'privado']] },
    { sheet: 'Carrito', data: [['Ejecutar', 'busqueda'], ['NO', 'camiseta']] },
  ]).toBuffer();
  await writeFile(path.join(base, 'resources', 'data', 'excel', 'Data.xlsx'), workbook);
  const listCases = async () => [{
    id: id('a'), name: 'Buscar y comprar', file: 'carrito.feature', line: 4, sheet: 'Carrito', blockedReason: '',
    cases: [{ id: id('b'), index: 1, name: 'Caso 1', execution: 'NO', line: 9 }],
  }];
  return { root, base, listCases };
}

const selection = [{ scenarioId: id('a'), caseIds: [id('b')] }];

test('depura un escenario: elimina feature, steps, page, constantes y hoja que nadie más usa, con aprobación por cambio', async (t) => {
  const { root, base, listCases } = await fixture(t);
  const plan = await planWebDepuration(root, selection, { listCases, validate: goodValidation });
  assert.deepEqual(plan.changes.map((change) => [change.operacion, change.ruta]), [
    ['eliminar', 'src\\test\\features\\carrito.feature'],
    ['eliminar', 'src\\test\\features\\steps\\steps_carrito.py'],
    ['eliminar', 'src\\test\\pages\\pageCarrito.py'],
    ['modificar', 'src\\test\\pages\\Objects\\excelObjects.py'],
    ['eliminar hoja', 'src\\test\\resources\\data\\excel\\Data.xlsx'],
  ]);
  const constants = plan.changes[3].contenido;
  assert.match(constants, /nombreExcel/);
  assert.match(constants, /nombreLogin/);
  assert.match(constants, /columnEjecucion/);
  assert.doesNotMatch(constants, /nombreCarrito|columnBusqueda/);
  assert.equal(plan.kept.length, 0);
  assert.ok(plan.changes.every((change) => change.status === 'pending'));
  // Nada cambia hasta aprobar cada cambio.
  await access(path.join(base, 'features', 'carrito.feature'));
  for (const change of plan.changes) {
    const previous = change.expectedHash;
    await applyWebChange(root, 'depuracion', change, goodValidation);
    assert.equal(change.status, 'applied');
    for (const pending of plan.changes) if (pending.tipo === 'excel' && pending.status === 'pending' && pending.expectedHash === previous) pending.expectedHash = change.appliedHash;
  }
  for (const file of [['features', 'carrito.feature'], ['features', 'steps', 'steps_carrito.py'], ['pages', 'pageCarrito.py']]) {
    await assert.rejects(() => access(path.join(base, ...file)), { code: 'ENOENT' });
  }
  await access(path.join(base, 'features', 'login.feature'));
  await access(path.join(base, 'features', 'steps', 'steps_login.py'));
  assert.equal(await readFile(path.join(base, 'pages', 'Objects', 'excelObjects.py'), 'utf8'), constants);
  const sheets = await readExcelFile(await readFile(path.join(base, 'resources', 'data', 'excel', 'Data.xlsx')));
  assert.deepEqual(sheets.map((sheet) => sheet.sheet), ['Login']);
  assert.deepEqual(sheets[0].data, [['Ejecutar', 'correo'], ['SI', 'privado']]);
  const backup = plan.changes.find((change) => change.tipo === 'excel').backup;
  assert.equal((await readExcelFile(await readFile(backup))).length, 2);
});

test('conserva steps, page y hoja cuando otro escenario los sigue usando y solo quita el escenario elegido', async (t) => {
  const { root, base, listCases } = await fixture(t, { shared: true });
  await writeFile(path.join(base, 'features', 'carrito.feature'), `${carritoFeature}
  Scenario Outline: Otro carrito
    Given Usuario ingresa al carrito "<datos>"

    Examples:
      | datos |
      | 1     |
`);
  const plan = await planWebDepuration(root, selection, { listCases, validate: goodValidation });
  assert.deepEqual(plan.changes.map((change) => [change.operacion, change.ruta]), [
    ['modificar', 'src\\test\\features\\carrito.feature'],
  ]);
  assert.match(plan.changes[0].contenido, /Otro carrito/);
  assert.doesNotMatch(plan.changes[0].contenido, /Buscar y comprar|hoja_Carrito/);
  assert.deepEqual(plan.kept.map((item) => item.ruta).sort(), ['Excel · hoja Carrito', 'src\\test\\features\\steps\\steps_carrito.py']);
});

test('no depura el escenario si otro scenario del framework usa sus steps y rechaza selecciones parciales de casos', async (t) => {
  const { root, listCases } = await fixture(t, { shared: true });
  const plan = await planWebDepuration(root, selection, { listCases, validate: goodValidation });
  assert.ok(plan.kept.some((item) => item.ruta.endsWith('steps_carrito.py')));
  assert.ok(plan.changes.every((change) => !/steps_carrito|pageCarrito/.test(change.ruta)));
  const partial = async () => [{ ...(await listCases())[0], cases: [{ id: id('b'), index: 1, execution: 'NO' }, { id: id('c'), index: 2, execution: 'NO' }] }];
  await assert.rejects(() => planWebDepuration(root, selection, { listCases: partial, validate: goodValidation }), { status: 409 });
});
