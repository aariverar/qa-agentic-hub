import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { inspectBehaveAlignment } from './behaveAlignment.js';

const root = path.resolve('framework-automation-als-main');
const feature = {
  ruta: 'src\\test\\features\\carrito.feature',
  contenido: `Feature: Carrito
  @hoja_Carrito
  Scenario Outline: Agregar
    Given Usuario busca "<datos>"
    When Usuario selecciona el producto
    And Usuario elige la opción "15"
    Then El carrito muestra el producto
    Examples:
      | datos |
      | 1 |
      | 2 |
`,
};
const steps = {
  ruta: 'src\\test\\features\\steps\\carrito.py',
  contenido: `from behave import given, when, then
@given('Usuario busca "{datos}"')
def busca(context, datos): pass
@when('Usuario selecciona el producto')
def selecciona(context): pass
`,
};

test('detecta steps propuestos sin Gherkin y reconoce escenarios reutilizados en otros features', async (t) => {
  try { await access(path.join(root, 'WEB', '.venv', 'Scripts', 'python.exe')); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el intérprete WEB.');
    return;
  }
  const unrelated = { ruta: 'src\\test\\features\\login.feature',
    contenido: 'Feature: Login\n  Scenario: Ingresar\n    Given inicio' };
  const proposed = { ...steps, tipo: 'texto' };
  const context = { files: [unrelated, steps] };
  const orphaned = await inspectBehaveAlignment(root, context, [proposed]);
  assert.equal(orphaned.estado, 'analizado');
  assert.equal(orphaned.problemas.filter((item) => item.tipo === 'feature').length, 2);
  assert.equal(orphaned.gherkin.length, 2);
  assert.ok(orphaned.gherkin.every((item) => item.referencias.length === 0));

  const reused = await inspectBehaveAlignment(root, { files: [...context.files, feature] }, [proposed]);
  assert.equal(reused.problemas.some((item) => item.tipo === 'feature'), false);
  assert.ok(reused.gherkin.every((item) => item.referencias.some((ref) => ref.archivo === feature.ruta && ref.estado === 'existente')));

  const mixed = await inspectBehaveAlignment(root, { files: [...context.files, feature] },
    [proposed, { ...unrelated, tipo: 'texto' }]);
  assert.equal(mixed.problemas.some((item) => item.tipo === 'feature'), false);
  assert.ok(mixed.gherkin.every((item) => item.referencias.some((ref) => ref.archivo === feature.ruta)));

  const noFeatures = await inspectBehaveAlignment(root, { files: [steps] }, [proposed]);
  assert.equal(noFeatures.estado, 'analizado');
  assert.equal(noFeatures.problemas.filter((item) => item.tipo === 'feature').length, 2);
});

test('compara ejemplos y steps propuestos o existentes sin ejecutar código', async (t) => {
  try { await access(path.join(root, 'WEB', '.venv', 'Scripts', 'python.exe')); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el intérprete WEB.');
    return;
  }
  const context = { files: [feature, steps], workbook: { sheets: [{ name: 'Carrito', nextIndex: 3 }] } };
  const incomplete = await inspectBehaveAlignment(root, context, [{ ...feature, tipo: 'texto' }]);
  assert.equal(incomplete.estado, 'analizado');
  assert.equal(incomplete.comprobados, 8);
  assert.deepEqual(incomplete.problemas.filter((item) => item.problema === 'sin coincidencia estática').map((item) => item.paso), [
    'Usuario elige la opción "15"', 'El carrito muestra el producto',
  ]);
  const completeSteps = { ...steps, tipo: 'texto', contenido: `${steps.contenido}
@when('Usuario elige la opción "15"')
def opcion(context): pass
@then('El carrito muestra el producto')
def validar(context): pass
raise Exception("no se debe ejecutar")
` };
  const complete = await inspectBehaveAlignment(root, context, [{ ...feature, tipo: 'texto' }, completeSteps]);
  assert.equal(complete.estado, 'analizado');
  assert.equal(complete.problemas.some((item) => item.problema === 'sin coincidencia estática'), false);
});

test('comprueba la cadena step, page, excelObjects y columnas existentes o propuestas', async (t) => {
  try { await access(path.join(root, 'WEB', '.venv', 'Scripts', 'python.exe')); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el intérprete WEB.');
    return;
  }
  const singleFeature = { tipo: 'texto', ruta: 'src\\test\\features\\nuevo.feature', contenido: `Feature: Buscar
  @hoja_Carrito
  Scenario Outline: Buscar producto
    Given Busca "<datos>"
    Examples:
      | datos |
      | 1 |
` };
  const singleStep = { tipo: 'texto', ruta: 'src\\test\\features\\steps\\nuevo.py', contenido: `from behave import given
from src.test.pages.pageCarrito import Carrito
@given('Busca "{datos}"')
def busca(context, datos):
    context.carrito = Carrito(context)
    context.carrito.buscar(datos)
` };
  const page = { tipo: 'texto', ruta: 'src\\test\\pages\\pageCarrito.py', contenido: `from src.test.library.excel_reader import data
import src.test.pages.Objects.excelObjects as excelObjects
class Carrito:
    def get_data(self):
        return data(excelObjects.nombreExcel, excelObjects.nombreCarrito)
    def buscar(self, datos):
        return self.get_data()[int(datos)-1][excelObjects.columnBusqueda]
raise Exception("no se debe ejecutar")
` };
  const objects = { tipo: 'texto', ruta: 'src\\test\\pages\\Objects\\excelObjects.py', contenido: `nombreExcel = "Data.xlsx"
nombreCarrito = "Carrito"
columnBusqueda = "busqueda"
` };
  const excel = { tipo: 'excel', hojas: [{ hoja: 'Carrito', crear: true, columnas: ['Ejecutar', 'busqueda'],
    filas: [{ Ejecutar: 'NO', busqueda: 'ficticio' }] }] };
  const context = { files: [], workbook: { sheets: [] } };
  const changes = [singleFeature, singleStep, page, objects, excel];
  const good = await inspectBehaveAlignment(root, context, changes);
  assert.equal(good.estado, 'analizado');
  assert.deepEqual(good.problemas, []);
  assert.deepEqual(good.limitaciones, []);

  const noMethod = await inspectBehaveAlignment(root, context,
    changes.map((item) => item === singleStep ? { ...item, contenido: item.contenido.replace('.buscar(datos)', '.inexistente(datos)') } : item));
  assert.ok(noMethod.problemas.some((item) => item.problema.includes('no se encontró el método Carrito.inexistente')));

  const badObjects = await inspectBehaveAlignment(root, context,
    changes.map((item) => item === objects ? { ...item, contenido: 'nombreExcel = "Data.xlsx"\nnombreCarrito = "Otra"\n' } : item));
  assert.ok(badObjects.problemas.some((item) => item.problema.includes('falta la constante excelObjects.columnBusqueda')));
  assert.ok(badObjects.problemas.some((item) => item.problema.includes('la page usa la hoja Otra')));

  const badColumn = await inspectBehaveAlignment(root, context,
    changes.map((item) => item === objects ? { ...item, contenido: item.contenido.replace('"busqueda"', '"ausente"') } : item));
  assert.ok(badColumn.problemas.some((item) => item.problema.includes('la columna ausente no existe')));

  const hardcoded = await inspectBehaveAlignment(root, context, changes.map((item) => item === page ? { ...item, contenido: item.contenido.replace(
    '    def buscar(self, datos):\n        return', "    def validar(self, fila):\n        if fila[excelObjects.columnBusqueda] != 'canon':\n            raise ValueError('no coincide')\n    def buscar(self, datos):\n        self.validar(self.get_data()[0])\n        return") } : item));
  assert.ok(hardcoded.problemas.some((item) => item.tipo === 'datos' && item.problema.includes("el literal 'canon'")));

  const emptyCell = await inspectBehaveAlignment(root, context, changes.map((item) => item === excel
    ? { ...item, hojas: [{ ...item.hojas[0], filas: [{ Ejecutar: 'NO', busqueda: '' }] }] } : item));
  assert.ok(emptyCell.problemas.some((item) => item.tipo === 'datos' && item.problema.includes('no tiene valor para la columna busqueda')));
  const executionColumn = await inspectBehaveAlignment(root, context, changes.map((item) => {
    if (item === objects) return { ...item, contenido: `${item.contenido}columnEjecucion = "Ejecutar"\n` };
    if (item === page) return { ...item, contenido: item.contenido.replace('        return self.get_data()',
      "        if self.get_data()[0][excelObjects.columnEjecucion] == 'SI':\n            pass\n        return self.get_data()") };
    return item;
  }));
  assert.equal(executionColumn.problemas.some((item) => item.tipo === 'datos'), false);
});

test('compara la hoja y filas previstas con los Examples sin leer los valores del Excel', async (t) => {
  try { await access(path.join(root, 'WEB', '.venv', 'Scripts', 'python.exe')); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el intérprete WEB.');
    return;
  }
  const context = { files: [steps], workbook: { sheets: [] } };
  const proposed = { ...feature, tipo: 'texto' };
  const missing = await inspectBehaveAlignment(root, context, [proposed]);
  assert.ok(missing.problemas.some((item) => item.problema.includes('hoja declarada no existe')));
  const excel = { tipo: 'excel', hojas: [{ hoja: 'Carrito', crear: true, filas: [{ Ejecutar: 'NO' }] }] };
  const oneRow = await inspectBehaveAlignment(root, context, [proposed, excel]);
  assert.ok(oneRow.problemas.some((item) => item.problema.includes('índice 2')));
  excel.hojas[0].filas.push({ Ejecutar: 'NO' });
  const twoRows = await inspectBehaveAlignment(root, context, [proposed, excel]);
  assert.equal(twoRows.problemas.some((item) => item.tipo === 'datos'), false);
});

test('expone patrones no reconocidos y definiciones pendientes', async (t) => {
  try { await access(path.join(root, 'WEB', '.venv', 'Scripts', 'python.exe')); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('No está disponible el intérprete WEB.');
    return;
  }
  const proposed = { ...steps, tipo: 'texto', contenido: `from behave import given, when, then
@given('Usuario busca "{datos}"')
def busca(context, datos): pass
@when('Usuario selecciona el producto')
def pendiente(context): raise NotImplementedError()
@when(PATRON_DINAMICO)
def dinamico(context): pass
` };
  const result = await inspectBehaveAlignment(root, { files: [feature, steps] }, [proposed]);
  assert.equal(result.alcance, 'features existentes');
  assert.ok(result.problemas.some((item) => item.problema.includes('NotImplementedError')));
  assert.ok(result.limitaciones.some((item) => item.includes('dinámico')));
});
