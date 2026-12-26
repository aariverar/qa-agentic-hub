import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readExcelFile from 'read-excel-file/node';
import writeExcelFile from 'write-excel-file/node';
import { applyWebChange, prepareWebProposal, readWebContext, readWebReviewContext } from './webAutomation.js';
import { appendWorkbookColumn, appendWorkbookRows, createWorkbookSheet, inspectWorkbook } from './webWorkbook.js';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-proposal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = path.join(root, 'WEB', 'src', 'test');
  for (const dir of ['features\\steps', 'pages\\Objects', 'library', 'resources\\data\\excel']) {
    await mkdir(path.join(base, ...dir.split('\\')), { recursive: true });
  }
  await writeFile(path.join(base, 'features', 'example.feature'), 'Feature: Ejemplo\n  Scenario: Primero\n    Given inicio');
  await writeFile(path.join(base, 'features', 'environment.py'), '# hooks');
  for (const file of ['excel_reader.py', 'util_web.py', 'word_generate.py']) await writeFile(path.join(base, 'library', file), '# ejemplo');
  const workbook = await writeExcelFile([{ sheet: 'Login', data: [['Ejecutar', 'correo'], ['SI', 'privado']] }]).toBuffer();
  await writeFile(path.join(base, 'resources', 'data', 'excel', 'Data.xlsx'), workbook);
  return { root, base, context: await readWebContext(root) };
}

const goodValidation = async () => ({ ok: true, message: 'Validación simulada' });

test('valida UTF-8 en Python y features, y sigue rechazando sintaxis inválida', async (t) => {
  const venv = path.resolve('framework-automation-als-main', 'WEB', '.venv');
  try {
    await access(path.join(venv, 'Scripts', 'python.exe'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el intérprete WEB.');
    return;
  }
  const { root, base, context } = await fixture(t);
  await symlink(venv, path.join(root, 'WEB', '.venv'), 'junction');
  const python = { tipo: 'texto', ruta: 'src\\test\\features\\steps\\nuevo.py', motivo: 'Pasos',
    contenido: 'def ingresaConfirmación(datos):\n    return datos\n' };
  const feature = { tipo: 'texto', ruta: 'src\\test\\features\\nuevo.feature', motivo: 'Escenario',
    contenido: 'Feature: Búsqueda de cámara\n  Scenario: Confirmación\n    Given opción válida\n' };
  const changes = await prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [python, feature] });
  assert.deepEqual(changes.map((item) => item.validacion.ok), [true, true]);
  await applyWebChange(root, 'utf8-test', changes[0]);
  assert.equal(await readFile(path.join(base, 'features', 'steps', 'nuevo.py'), 'utf8'), python.contenido);
  const [invalid] = await prepareWebProposal(root, context, {
    respuesta: 'Propuesta inválida', cambios: [{ ...feature, ruta: 'src\\test\\features\\steps\\invalido.py', contenido: 'def función(:\n    pass\n' }],
  });
  assert.equal(invalid.validacion.ok, false);
  assert.match(invalid.validacion.message, /SyntaxError/);
});

test('revisa código WEB y solo elimina archivos concretos aprobados con copia', async (t) => {
  const { root, base } = await fixture(t);
  const file = path.join(base, 'features', 'steps', 'obsoleto.py');
  await writeFile(file, '# implementación ficticia');
  await writeFile(path.join(base, 'library', 'adicional.py'), '# biblioteca ficticia');
  await writeFile(path.join(root, 'WEB', 'database.ini'), 'no-enviar');
  const context = await readWebReviewContext(root);
  assert.ok(context.files.some((item) => item.ruta === 'src\\test\\library\\adicional.py'));
  assert.ok(!context.files.some((item) => item.ruta === 'database.ini'));
  const deletion = { tipo: 'eliminar', ruta: 'src\\test\\features\\steps\\obsoleto.py',
    motivo: 'Reemplazar flujo incompleto', impacto: 'Revisar referencias al paso.' };
  const proposal = { respuesta: 'Hay un paso incompleto.', cambios: [deletion] };
  await assert.rejects(() => prepareWebProposal(root, context, proposal, goodValidation), /Tipo de cambio/);
  const [change] = await prepareWebProposal(root, context, proposal, goodValidation, { review: true });
  assert.match(change.diff, /implementación ficticia/);
  assert.equal(await readFile(file, 'utf8'), '# implementación ficticia');
  const applied = await applyWebChange(root, 'revision', change, goodValidation);
  assert.equal(applied.operacion, 'eliminar');
  assert.equal(await readFile(applied.backup, 'utf8'), '# implementación ficticia');
  await assert.rejects(() => access(file), { code: 'ENOENT' });
  for (const ruta of ['src\\test\\library\\adicional.py', 'src\\test\\features\\environment.py',
    'src\\test\\features\\..\\library\\adicional.py', 'src\\test\\resources\\data\\excel\\Data.xlsx']) {
    await assert.rejects(() => prepareWebProposal(root, context, {
      respuesta: 'Propuesta inválida', cambios: [{ ...deletion, ruta }],
    }, goodValidation, { review: true }), /ruta o impacto|environment\.py/);
  }
});

test('Automation Engineer no puede modificar ni eliminar environment.py ni la biblioteca', async (t) => {
  const { root, base } = await fixture(t);
  const context = await readWebReviewContext(root);
  for (const ruta of ['src\\test\\features\\environment.py', 'src\\test\\library\\util_web.py', 'src\\test\\library\\nuevo.py']) {
    for (const review of [false, true]) {
      await assert.rejects(() => prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [
        { tipo: 'texto', ruta, motivo: 'Cambio no permitido', contenido: 'print("x")' }] }, goodValidation, { review }), /environment\.py/);
    }
  }
  await assert.rejects(() => prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [
    { tipo: 'eliminar', ruta: 'src\\test\\features\\environment.py', motivo: 'x', impacto: 'x' }] }, goodValidation, { review: true }), /environment\.py/);
  await assert.rejects(() => applyWebChange(root, 'revision', { status: 'pending', ruta: 'src\\test\\features\\environment.py',
    validacion: { ok: true } }, goodValidation), { status: 409 });
  const [allowed] = await prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [
    { tipo: 'texto', ruta: 'src\\test\\pages\\Objects\\excelObjects.py', motivo: 'Constantes', contenido: 'x = "y"' }] }, goodValidation, { review: true });
  assert.equal(allowed.operacion === 'modificar' || allowed.operacion === 'crear', true);
});

test('rechaza eliminar archivos que cambiaron después de preparar la propuesta', async (t) => {
  const { root, base } = await fixture(t);
  const file = path.join(base, 'features', 'steps', 'obsoleto.py');
  await writeFile(file, '# versión inicial');
  const context = await readWebReviewContext(root);
  const [change] = await prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [{
    tipo: 'eliminar', ruta: 'src\\test\\features\\steps\\obsoleto.py', motivo: 'Retirar', impacto: 'Revisar dependencias.',
  }] }, goodValidation, { review: true });
  await writeFile(file, '# cambio externo');
  await assert.rejects(() => applyWebChange(root, 'revision', change, goodValidation), { status: 409 });
  assert.equal(await readFile(file, 'utf8'), '# cambio externo');
});

test('bloquea aplicación si falta el intérprete de validación', async (t) => {
  const { root, base, context } = await fixture(t);
  const change = { tipo: 'texto', ruta: 'src\\test\\features\\steps\\nuevo.py', motivo: 'Pasos', contenido: 'print("ejemplo")' };
  const [item] = await prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [change] });
  assert.equal(item.validacion.ok, false);
  assert.match(item.validacion.message, /WEB\\\.venv/);
  await assert.rejects(() => applyWebChange(root, 'test', item), { status: 409 });
  await assert.rejects(() => readFile(path.join(base, 'features', 'steps', 'nuevo.py')), { code: 'ENOENT' });
});

test('rechaza rutas no permitidas, filas inseguras y cambios simultáneos', async (t) => {
  const { root, base, context } = await fixture(t);
  const text = { tipo: 'texto', ruta: 'src\\test\\features\\example.feature', motivo: 'Ampliar', contenido: 'Feature: Nuevo' };
  await assert.rejects(() => prepareWebProposal(root, context, {
    respuesta: 'Propuesta', cambios: [{ ...text, ruta: 'src\\test\\features\\..\\..\\ajeno.py' }],
  }, goodValidation), /no es válido/);
  const excel = { tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Datos',
    hojas: [{ hoja: 'Login', filas: [{ Ejecutar: 'SI', correo: 'prueba@example.invalid' }] }] };
  await assert.rejects(() => prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [excel] }, goodValidation), /Ejecutar=NO/);
  const [item] = await prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [text] }, goodValidation);
  const file = path.join(base, 'features', 'example.feature');
  await writeFile(file, 'Cambio de otra persona');
  await assert.rejects(() => applyWebChange(root, 'test', item, goodValidation), { status: 409 });
  assert.equal(await readFile(file, 'utf8'), 'Cambio de otra persona');
});

test('prepara y aplica en orden una hoja, sus columnas y filas sin modificar otras hojas', async (t) => {
  const { root, base, context } = await fixture(t);
  const file = path.join(base, 'resources', 'data', 'excel', 'Data.xlsx');
  const original = await readFile(file);
  const [existing] = await readExcelFile(original);
  const changes = await prepareWebProposal(root, context, { respuesta: 'Propuesta', cambios: [{
    tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Datos ficticios',
    hojas: [{ hoja: 'Busqueda', crear: true, columnas: ['Ejecutar', 'url', 'busqueda'],
      filas: [{ Ejecutar: 'NO', url: 'https://example.test', busqueda: 'ficticio' }] }],
  }] }, goodValidation);
  assert.deepEqual(changes.map((item) => item.operacion), ['crear hoja', 'agregar columna', 'agregar columna', 'anexar filas']);
  assert.deepEqual(await readFile(file), original);
  for (const [index, item] of changes.entries()) {
    if (index) {
      assert.equal(item.dependeDe, changes[index - 1].id);
      item.expectedHash = changes[index - 1].appliedHash;
    }
    await applyWebChange(root, 'test', item, goodValidation);
    await readWebContext(root);
  }
  const sheets = await readExcelFile(await readFile(file));
  assert.deepEqual(sheets.find((sheet) => sheet.sheet === 'Login'), existing);
  assert.deepEqual(sheets.find((sheet) => sheet.sheet === 'Busqueda').data, [
    ['Ejecutar', 'url', 'busqueda'], ['NO', 'https://example.test', 'ficticio'],
  ]);
});

test('rechaza hojas, columnas y filas nuevas inválidas', async (t) => {
  const { root, context } = await fixture(t);
  const proposal = (addition) => ({ respuesta: 'Propuesta', cambios: [{
    tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Datos', hojas: [addition],
  }] });
  await assert.rejects(() => prepareWebProposal(root, context, proposal({ hoja: '../ruta', crear: true, columnas: ['Ejecutar'] }), goodValidation), /hoja/);
  await assert.rejects(() => prepareWebProposal(root, context, proposal({ hoja: 'LOGIN', crear: true, columnas: ['Ejecutar'] }), goodValidation), /ya existe/);
  await assert.rejects(() => prepareWebProposal(root, context, proposal({ hoja: 'Nueva', crear: true, columnas: ['url'] }), goodValidation), /Ejecutar/);
  await assert.rejects(() => prepareWebProposal(root, context, proposal({ hoja: 'Login', columnas: ['correo'] }), goodValidation), /repetidos/);
  await assert.rejects(() => prepareWebProposal(root, context, proposal({
    hoja: 'Nueva', crear: true, columnas: ['Ejecutar'], filas: [{ Ejecutar: 'SI' }],
  }), goodValidation), /Ejecutar=NO/);
});

test('mantiene compatible una copia en memoria del Excel del framework con openpyxl', async (t) => {
  const root = path.resolve('framework-automation-als-main', 'WEB');
  const file = path.join(root, 'src', 'test', 'resources', 'data', 'excel', 'Data.xlsx');
  const python = path.join(root, '.venv', 'Scripts', 'python.exe');
  let original;
  try {
    original = await readFile(file);
    await access(python);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el Excel o el intérprete del framework.');
    return;
  }
  const before = await readExcelFile(original);
  const existing = new Set(before.map((sheet) => sheet.sheet.toLowerCase()));
  let index = 1;
  while (existing.has(`grabacion_test_${index}`)) index++;
  const name = `Grabacion_Test_${index}`;
  let updated = createWorkbookSheet(await inspectWorkbook(original), name);
  updated = appendWorkbookColumn(await inspectWorkbook(updated), name, 'busqueda');
  updated = appendWorkbookRows(await inspectWorkbook(updated), [{
    hoja: name, filas: [{ Ejecutar: 'NO', busqueda: 'dato ficticio' }],
  }]);
  const after = await readExcelFile(updated);
  assert.ok(before.every((sheet) => JSON.stringify(after.find((item) => item.sheet === sheet.sheet)) === JSON.stringify(sheet)),
    'Las hojas originales deben conservar sus datos.');
  const code = [
    'import io, sys, openpyxl',
    'book = openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()))',
    `sheet = book[${JSON.stringify(name)}]`,
    'assert sheet["A1"].value == "Ejecutar"',
    'assert sheet["B1"].value == "busqueda"',
    'assert sheet["A2"].value == "NO"',
    'assert sheet["B2"].value == "dato ficticio"',
  ].join('\n');
  const result = spawnSync(python, ['-I', '-B', '-c', code], { input: updated });
  assert.equal(result.status, 0, String(result.stderr));
});
