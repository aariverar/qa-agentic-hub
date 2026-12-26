import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTools, limits } from './agentTools.js';
import { documentText, documentsScope, excelScope, frameworkScope } from './toolScopes.js';

const call = (toolkit, name, args = {}) => toolkit.tools.find((tool) => tool.name === name).handler(args, {});

const framework = { files: [{ ruta: 'src\\test\\pages\\login.py', contenido: 'x'.repeat(15000) }, { ruta: 'src\\test\\features\\a.feature', contenido: 'Feature: A' }] };

test('las herramientas son la intersección entre los permisos del agente y lo que la tarea ofrece', () => {
  const scope = { framework: frameworkScope(framework), excel: excelScope({ workbook: { sheets: [{ name: 'Login', headers: ['Ejecutar'], nextIndex: 3 }] } }) };
  assert.deepEqual(buildTools({ permissions: ['framework:read'], scope }).names, ['list_framework_files', 'read_framework_file']);
  assert.deepEqual(buildTools({ permissions: [], scope }).names, [], 'sin permiso no hay herramientas aunque la tarea ofrezca recursos');
  assert.deepEqual(buildTools({ permissions: ['documents:read', 'reports:read'], scope }).names, [], 'sin recursos en el alcance no hay herramientas');
  assert.deepEqual(buildTools({ permissions: ['permiso:inventado'], scope }).names, []);
});

test('solo lee lo permitido, por tramos, y devuelve los errores como texto sin lanzar', async () => {
  const log = [];
  const toolkit = buildTools({ permissions: ['framework:read', 'excel:headers'], scope: { framework: frameworkScope(framework), excel: excelScope({ workbook: { sheets: [{ name: 'Login', headers: ['Ejecutar', 'correo'], nextIndex: 3 }] } }) }, onCall: (entry) => log.push(entry) });
  const first = JSON.parse(await call(toolkit, 'read_framework_file', { ruta: 'src\\test\\pages\\login.py' }));
  assert.equal(first.total, 15000);
  assert.equal(first.hayMas, true);
  assert.equal(first.contenido.length, 6000);
  assert.equal(JSON.parse(await call(toolkit, 'read_framework_file', { ruta: 'src\\test\\pages\\login.py', offset: 12000 })).hayMas, false);
  assert.match(await call(toolkit, 'read_framework_file', { ruta: 'WEB\\.env' }), /^Error: Esa ruta no está entre los archivos permitidos/);
  assert.match(await call(toolkit, 'read_framework_file', { ruta: '..\\..\\secretos.txt' }), /^Error/);
  assert.deepEqual(JSON.parse(await call(toolkit, 'get_excel_structure'))[0], { hoja: 'Login', cabeceras: ['Ejecutar', 'correo'], siguienteIndice: 3 });
  assert.equal(log.filter((entry) => entry.denied).length, 2);
});

test('limita el número de lecturas por tarea', async () => {
  const toolkit = buildTools({ permissions: ['framework:read'], scope: { framework: frameworkScope(framework) } });
  for (let index = 0; index < limits.maxCalls; index += 1) await call(toolkit, 'list_framework_files');
  assert.match(await call(toolkit, 'list_framework_files'), /límite de lecturas/);
});

test('los documentos se reconstruyen sin el solapamiento entre fragmentos y solo se leen los seleccionados', async () => {
  const text = 'abcdefghij'.repeat(250);
  const document = { id: 'doc-1', name: 'a.txt', chunks: [
    { location: 'Hoja 1', text: text.slice(0, 1200) }, { location: 'Hoja 1', text: text.slice(1000, 2200) }, { location: 'Hoja 1', text: text.slice(2000) },
  ] };
  assert.equal(documentText(document), `[Hoja 1]\n${text}`);
  const scope = documentsScope([document, { id: 'doc-2', name: 'b.txt', chunks: [{ location: '', text: 'otro' }] }], ['doc-1']);
  assert.deepEqual(scope.ids, ['doc-1']);
  const toolkit = buildTools({ permissions: ['documents:read'], scope: { documents: scope } });
  assert.match(await call(toolkit, 'read_document', { documentId: 'doc-2' }), /^Error: Ese documento no está entre los seleccionados/);
  const found = JSON.parse(await call(toolkit, 'find_in_documents', { texto: 'ABCDEFGHIJ' }));
  assert.ok(found.coincidencias.length > 0 && found.coincidencias.length <= 8);
});
