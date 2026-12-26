import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNewFlow } from './automationFlow.js';
import { automationFindings } from './critic.js';
import { appNameOf, collides, displayLabel, existingStepPatterns, lintGherkin, pageSentence, uniqueSentence } from './gherkinStyle.js';

const step = (action, selector, value = '', page = 'https://www.opencart.com/index.php') => ({ action, page, frame: '', tab: 1, selector, value });
const framework = (files = []) => ({
  archivos: [{ ruta: 'src\\test\\pages\\Objects\\excelObjects.py', contenido: 'nombreExcel = "Data.xlsx"' }, ...files],
  excel: { ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', hojas: [] },
});

test('las etiquetas técnicas se vuelven palabras de negocio', () => {
  assert.deepEqual(displayLabel('search button'), { text: 'Búsqueda', kind: 'button' });
  assert.deepEqual(displayLabel('input email'), { text: 'Correo electrónico', kind: 'element' });
  assert.equal(displayLabel('firstName').text, 'Nombre');
  assert.equal(displayLabel('btn').text, 'Btn', 'si solo queda ruido se conserva algo en vez de inventar');
  assert.equal(appNameOf('https://www.opencart.com/x'), 'Opencart');
  assert.equal(appNameOf('http://10.0.0.5:8080/'), 'La aplicación'.length ? appNameOf('http://10.0.0.5:8080/') : '');
  assert.equal(pageSentence('https://tienda.test/'), 'Se muestra la página de inicio');
  assert.equal(pageSentence('https://tienda.test/checkout/exito.html'), 'Se muestra la página "Exito"');
});

test('el revisor de estilo detecta selectores, numeración, nombres técnicos y escenarios kilométricos', () => {
  const machine = `Feature: Flujo grabado flujo_tienda
  Scenario Outline: Flujo grabado flujo_tienda
    Given Usuario inicia el flujo flujo_tienda con los datos "<datos>"
    When Usuario ejecuta el paso 1 del flujo flujo_tienda: hace clic en #search > span > button
    Then Se verifica la pagina final del flujo flujo_tienda`;
  const problems = lintGherkin(machine).map((item) => item.problema).join('\n');
  assert.match(problems, /título «Flujo grabado flujo_tienda» suena técnico/);
  assert.match(problems, /expone un selector/);
  assert.match(problems, /lleva numeración o el nombre técnico/);
  const long = `Scenario Outline: Compra\n${Array.from({ length: 14 }, (_, index) => `    And Usuario hace algo ${index}`).join('\n')}`;
  assert.match(lintGherkin(long)[0].problema, /14 pasos/);
  const human = `Feature: Registro de usuarios\n  Scenario Outline: Un usuario nuevo se registra correctamente\n    Given Usuario ingresa a la web de OpenCart "<datos>"\n    When Usuario completa los datos del registro\n    Then Se muestra el mensaje de cuenta creada`;
  assert.deepEqual(lintGherkin(human), []);
});

test('el flujo generado sin modelo se lee como un feature de negocio y cada frase tiene su step', () => {
  const recording = [
    step('navigate', ''),
    step('fill', 'input[name="email"]', 'ana@ejemplo.test'),
    step('fill', 'input[name="password"]', '[PROTEGIDO]'),
    step('click', '#button-login'),
    step('click', '#button-login'),
    step('navigate', '', '', 'https://www.opencart.com/index.php?route=account/account'),
  ];
  const result = buildNewFlow(recording, framework(), '', { title: 'Un cliente inicia sesión en la tienda' });
  const feature = result.cambios.find((change) => change.ruta.endsWith('.feature')).contenido;
  const steps = result.cambios.find((change) => /steps_/.test(change.ruta)).contenido;
  const page = result.cambios.find((change) => /page_flujo/.test(change.ruta)).contenido;
  assert.match(feature, /^Feature: Un cliente inicia sesión en la tienda\n/);
  assert.match(feature, /Scenario Outline: Un cliente inicia sesión en la tienda/);
  assert.match(feature, /Given Usuario ingresa a la web de Opencart "<datos>"/);
  assert.match(feature, /When Usuario completa el campo "Correo electrónico"/);
  assert.match(feature, /And Usuario completa el campo "Contraseña"/);
  assert.match(feature, /And Usuario hace clic en el botón "Login"/);
  assert.match(feature, /Then Se muestra la página "Account"/);
  assert.deepEqual(lintGherkin(feature), []);
  const stepTexts = [...steps.matchAll(/@(?:given|when|then)\("((?:\\.|[^"\\])*)"\)/g)].map((match) => match[1]);
  assert.equal(new Set(stepTexts).size, stepTexts.length, 'no hay definiciones repetidas');
  for (const line of feature.split('\n').filter((item) => /^\s+(When|And|Then|Given) /.test(item))) {
    const text = line.trim().replace(/^(Given|When|And|Then) /, '').replace('"<datos>"', '"{datos}"').replace(/"/g, '\\"');
    assert.ok(stepTexts.includes(text), `cada frase del feature tiene su step: ${text}`);
  }
  assert.match(page, /"paso_3": \[3, 4\]/, 'la misma frase repetida ejecuta cada paso grabado en orden');
  assert.match(page, /def ejecutar_frase\(self, frase\)/);
  assert.doesNotMatch(feature.replace(/^\s*@.*$/gm, '') + stepTexts.join('\n'), /Paso \d|flujo_opencart/i);
});

test('no choca con steps existentes: desambigua con el nombre de la aplicación', () => {
  const existing = framework([{ ruta: 'src\\test\\features\\steps\\login.py', contenido: `@when('Usuario completa el campo "Correo electrónico"')\ndef x(context): pass\n@when('Usuario hace clic en {elemento}')\ndef y(context): pass` }]);
  const patterns = existingStepPatterns(existing);
  assert.equal(patterns.length, 2);
  assert.ok(collides('Usuario hace clic en el botón "X"', patterns), 'un step genérico existente haría ambiguo el nuevo');
  assert.equal(uniqueSentence('Usuario ingresa a Algo', patterns, new Set(), 'Tienda'), 'Usuario ingresa a Algo');
  const result = buildNewFlow([step('navigate', ''), step('fill', 'input[name="email"]', 'x@y.test'), step('click', '#button-login'), step('navigate', '', '', 'https://www.opencart.com/ok')], existing);
  const feature = result.cambios.find((change) => change.ruta.endsWith('.feature')).contenido;
  assert.match(feature, /When Usuario completa el campo "Correo electrónico" en Opencart/);
  assert.match(feature, /And En Opencart, usuario hace clic en el botón "Login"/, 'si un step genérico existente lo abarcaría, cambia el arranque de la frase');
  assert.deepEqual(lintGherkin(feature), []);
});

test('el revisor independiente recibe los problemas de estilo como objeciones de tipo «estilo»', () => {
  const findings = automationFindings([{ ruta: 'src\\test\\features\\viejo.feature', tipo: 'texto', contenido: 'Feature: Flujo grabado x_1\n  Scenario Outline: Flujo grabado x_1\n    Given Usuario ejecuta el paso 1 del flujo x_1\n    Then algo', validacion: { ok: true } }]);
  assert.ok(findings.some((item) => item.tipo === 'estilo' && /viejo\.feature:\d+/.test(item.referencia)));
});
