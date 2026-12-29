import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildNewFlow } from './automationFlow.js';

const root = path.resolve('framework-automation-als-main');
const python = path.join(root, 'WEB', '.venv', 'Scripts', 'python.exe');

const harness = `import json, sys
from playwright.sync_api import sync_playwright
import src.test.library.word_generate as generateWord
from src.test.pages.page_FLOW import page_FLOW, FRASES

class Contexto:
    pass

with sync_playwright() as p:
    navegador = p.chromium.launch(headless=True)
    pw_context = navegador.new_context()
    pagina = pw_context.new_page()
    contexto = Contexto()
    contexto.page = pagina
    contexto.pw_context = pw_context
    contexto.nameImg = []
    objeto = page_FLOW(contexto)
    resultado = {'ok': True, 'error': ''}
    try:
        objeto.lecturaexcel('1')
        objeto.abrir_URL()
        # Igual que Behave: las frases del escenario se ejecutan en el orden del feature.
        orden = sorted((n, clave) for clave, numeros in FRASES.items() for n in numeros)
        for _, clave in orden:
            objeto.ejecutar_frase(clave)
    except Exception as error:
        resultado = {'ok': False, 'error': str(error).splitlines()[0]}
    resultado['evidencias'] = generateWord.EVIDENCIAS
    print('RESULTADO=' + json.dumps(resultado))
    navegador.close()
`;

async function prepare(flow, rowOverrides, directory) {
  const files = Object.fromEntries(flow.cambios.filter((change) => change.tipo === 'texto').map((change) => [change.ruta, change.contenido]));
  const pageFile = Object.keys(files).find((file) => /\\pages\\page_/.test(file));
  const flowName = path.basename(pageFile, '.py').replace(/^page_/, '');
  for (const dir of ['src', 'src/test', 'src/test/library', 'src/test/pages', 'src/test/pages/Objects']) {
    await mkdir(path.join(directory, dir), { recursive: true });
    await writeFile(path.join(directory, dir, '__init__.py'), '');
  }
  const row = { ...flow.cambios.find((change) => change.tipo === 'excel').hojas[0].filas[0], Ejecutar: 'SI', ...rowOverrides };
  await writeFile(path.join(directory, 'row.json'), JSON.stringify(row));
  await writeFile(path.join(directory, 'src/test/library/excel_reader.py'),
    "import json, os\ndef data(nombre, hoja):\n    return [json.load(open(os.path.join(os.getcwd(), 'row.json'), encoding='utf-8'))]\n");
  await writeFile(path.join(directory, 'src/test/library/util_web.py'), 'class UTIL_WEB:\n    @staticmethod\n    def resaltar(elemento):\n        return elemento\n');
  await writeFile(path.join(directory, 'src/test/library/word_generate.py'),
    'EVIDENCIAS = []\ndef generate_word_from_table(*args):\n    pass\ndef send_text(texto):\n    EVIDENCIAS.append(texto)\ndef add_image_to_word(page):\n    return "imagen"\n');
  for (const [file, content] of Object.entries(files)) {
    if (/\\features\\/.test(file)) continue;
    await writeFile(path.join(directory, file.replaceAll('\\', '/')), content, 'utf8');
  }
  await writeFile(path.join(directory, 'harness.py'), harness.replaceAll('FLOW', flowName), 'utf8');
}

// Asíncrono: el servidor HTTP de la prueba vive en este mismo proceso y debe poder responder mientras corre Python.
function run(directory) {
  return new Promise((resolve, reject) => {
    execFile(python, ['harness.py'], { cwd: directory, encoding: 'utf8', timeout: 90000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, (error, stdout, stderr) => {
      const line = (stdout || '').split('\n').find((item) => item.startsWith('RESULTADO='));
      if (!line) return reject(new Error(`El arnés no devolvió resultado: ${stderr || stdout || error?.message}`));
      return resolve(JSON.parse(line.slice('RESULTADO='.length)));
    });
  });
}

test('un flujo vinculado a un caso usa las palabras del caso, agrupa las acciones de cada paso y ejecuta todo de verdad', { timeout: 120000 }, async (t) => {
  try {
    await access(python);
  } catch {
    t.skip('El entorno Python del framework no está instalado.');
    return;
  }
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><meta charset="utf-8"><label for="correo">Correo electrónico</label><input id="correo">
      <label for="clave">Contraseña</label><input id="clave" type="password">
      <button id="entrar" onclick="document.getElementById('mensaje').textContent='Bienvenido, ' + document.getElementById('correo').value">Entrar</button><div id="mensaje"></div>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const at = { page: `http://127.0.0.1:${server.address().port}/`, frame: '', tab: 1 };
  const loc = (kind, selector) => ({ kind, selector, count: 1, unique: true });
  const brief = { id: 'CP-001', titulo: 'CP-001 Ingreso permitido para un cliente', pasos: ['1. Ingresar sus datos de acceso', 'Presionar el botón Entrar'],
    resultado: 'Se muestra el mensaje «Bienvenido, ana»' };
  const caseSteps = [...brief.pasos, brief.resultado];
  const recording = [
    { ...at, action: 'navigate', selector: '', value: '' },
    { ...at, action: 'fill', selector: '#correo', label: 'Correo electrónico', value: 'ana', casoPaso: 1, locators: [loc('id', '#correo')] },
    { ...at, action: 'fill', selector: '#clave', label: 'Contraseña', value: '[PROTEGIDO]', casoPaso: 1, locators: [loc('id', '#clave')] },
    { ...at, action: 'click', selector: '#entrar', label: 'Entrar', casoPaso: 2, locators: [loc('id', '#entrar')] },
    { ...at, action: 'assert', selector: '#mensaje', label: 'Mensaje', casoPaso: 3, assertion: { type: 'text', expected: 'Bienvenido, ana' }, locators: [loc('id', '#mensaje')] },
  ];
  const framework = { archivos: [{ ruta: 'src\\test\\pages\\Objects\\excelObjects.py', contenido: 'nombreExcel = "Data.xlsx"' }], excel: { ruta: 'x', hojas: [] } };
  const flow = buildNewFlow(recording, framework, '', { caseSteps, brief });
  const feature = flow.cambios.find((change) => change.ruta.endsWith('.feature')).contenido;
  assert.match(feature, /Feature: Ingreso permitido para un cliente\n/);
  assert.match(feature, /@hoja_flujo_\S+ @caso_CP-001/);
  assert.match(feature, /When Ingresar sus datos de acceso\n\s+And Presionar el botón Entrar\n\s+Then Se muestra el mensaje "Bienvenido, ana"\n/);
  assert.ok(!/Usuario completa/.test(feature), 'las dos acciones del paso 1 forman una sola frase del caso');
  const page = flow.cambios.find((change) => /\\pages\\page_/.test(change.ruta)).contenido;
  assert.match(page, /GRUPOS = \{\n\s+1: \[1, 2\],/);
  assert.ok(!flow.siguientesPasos.some((item) => /caso pide|no pertenecen/.test(`${item.paso} ${item.motivo}`)), 'cobertura completa: no quedan huecos del caso');
  assert.match(flow.respuesta, /3 de 3 elementos del caso/);

  const directory = await mkdtemp(path.join(os.tmpdir(), 'flow-case-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await prepare(flow, { clave: 'dato-de-prueba' }, directory);
  const executed = await run(directory);
  assert.equal(executed.ok, true, executed.error);
  assert.ok(executed.evidencias.filter((text) => /Correo|Contrase/.test(text)).length >= 2, 'se ejecutaron las dos acciones agrupadas en la primera frase');
  assert.ok(executed.evidencias.some((text) => /Mensaje/.test(text)));
});

test('el flujo señala lo que el caso pide y no se grabó, y las acciones sin paso del caso', () => {
  const at = { page: 'http://127.0.0.1:1/', frame: '', tab: 1 };
  const brief = { id: 'CP-9', titulo: 'x', pasos: ['Abrir el formulario', 'Enviar la solicitud'], resultado: 'Se muestra "Listo"' };
  const recording = [
    { ...at, action: 'navigate', selector: '', value: '' },
    { ...at, action: 'click', selector: '#a', label: 'Enviar', value: '', casoPaso: 2 },
    { ...at, action: 'click', selector: '#b', label: 'Extra', value: '' },
  ];
  const framework = { archivos: [], excel: { ruta: 'x', hojas: [] } };
  const flow = buildNewFlow(recording, framework, '', { caseSteps: [...brief.pasos, brief.resultado], brief });
  const missing = flow.siguientesPasos.find((item) => /no se grabó/.test(item.paso));
  assert.match(missing.paso, /paso 1, resultado esperado/);
  assert.ok(flow.siguientesPasos.some((item) => /no pertenecen a ningún paso/.test(item.paso)));
  assert.match(flow.cambios.find((change) => change.ruta.endsWith('.feature')).contenido, /When Enviar la solicitud\n\s+And Usuario hace clic en/);
});

test('el código generado ejecuta acciones y validaciones reales, usa localizadores alternativos y falla con un resultado incorrecto', { timeout: 120000 }, async (t) => {
  try {
    await access(python);
  } catch {
    t.skip('El entorno Python del framework no está instalado.');
    return;
  }
  let buttonId = 'entrar';
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><meta charset="utf-8"><label for="correo">Correo electrónico</label><input id="correo">
      <label for="clave">Contraseña</label><input id="clave" type="password">
      <button id="${buttonId}" onclick="document.getElementById('mensaje').textContent='Bienvenido, Ana'; this.disabled=true">Entrar</button><div id="mensaje"></div>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const at = { page: url, frame: '', tab: 1 };
  const loc = (kind, selector) => ({ kind, selector, count: 1, unique: true });
  const recording = [
    { ...at, action: 'navigate', selector: '', value: '' },
    { ...at, action: 'fill', selector: '#correo', label: 'Correo electrónico', value: 'ana@ejemplo.test', locators: [loc('id', '#correo'), loc('role', 'role=textbox[name="Correo electrónico"]')] },
    { ...at, action: 'fill', selector: '#clave', label: 'Contraseña', value: '[PROTEGIDO]', locators: [loc('id', '#clave')] },
    { ...at, action: 'click', selector: '#entrar', label: 'Entrar', timeout: 2, locators: [loc('id', '#entrar'), loc('role', 'role=button[name="Entrar"]')] },
    { ...at, action: 'assert', selector: '#mensaje', label: 'Mensaje', assertion: { type: 'text', expected: 'Bienvenido, Ana' }, locators: [loc('id', '#mensaje')] },
    { ...at, action: 'assert', selector: '#entrar', label: 'Entrar', timeout: 2, assertion: { type: 'disabled', expected: '' }, locators: [loc('id', '#entrar'), loc('role', 'role=button[name="Entrar"]')] },
    { ...at, action: 'assert', selector: '', label: '', assertion: { type: 'url', expected: '/' } },
  ];
  const framework = { archivos: [{ ruta: 'src\\test\\pages\\Objects\\excelObjects.py', contenido: 'nombreExcel = "Data.xlsx"' }], excel: { ruta: 'x', hojas: [] } };
  const flow = buildNewFlow(recording, framework, '', { title: 'Un cliente entra y ve su mensaje de bienvenida' });
  const feature = flow.cambios.find((change) => change.ruta.endsWith('.feature')).contenido;
  assert.match(feature, /Then Se muestra el texto esperado en "Mensaje"/);
  assert.match(feature, /And El elemento "Entrar" está deshabilitado/);
  assert.match(feature, /When Usuario completa el campo "Correo electrónico"\n\s+And Usuario completa el campo "Contraseña"\n\s+And Usuario hace clic en el botón "Entrar"/);
  assert.match(feature, /Given Usuario ingresa a la web de la aplicación "<datos>"/);
  assert.equal((feature.match(/Se muestra la página/g) ?? []).length, 1, 'solo la validación de la dirección; no se agrega la verificación inferida de la URL final');

  const directory = await mkdtemp(path.join(os.tmpdir(), 'flow-code-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await prepare(flow, { clave: 'dato-de-prueba' }, directory);

  const passed = await run(directory);
  assert.equal(passed.ok, true, passed.error);
  assert.ok(passed.evidencias.some((text) => /Mensaje/.test(text)), 'cada validación deja evidencia');
  assert.ok(!passed.evidencias.some((text) => /alternativo/.test(text)));

  buttonId = 'otro-id';
  const healed = await run(directory);
  assert.equal(healed.ok, true, `con el id cambiado debe usar el localizador alternativo: ${healed.error}`);
  assert.ok(healed.evidencias.some((text) => /localizador alternativo/.test(text)));

  buttonId = 'entrar';
  await writeFile(path.join(directory, 'row.json'), JSON.stringify({ ...JSON.parse(await (await import('node:fs/promises')).readFile(path.join(directory, 'row.json'), 'utf8')), esperado_mensaje: 'Otro texto' }));
  const failed = await run(directory);
  assert.equal(failed.ok, false, 'un texto distinto al esperado hace fallar el escenario');
  assert.match(failed.error, /Mensaje|text|Locator|Expected|esperado/i);
});
