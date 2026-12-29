import assert from 'node:assert/strict';
import test from 'node:test';
import { businessSentence, buildCaseBrief, checklistOf, linkCoverage, splitLines, suggestLinks } from './caseBrief.js';

const caso = {
  id: 'CP-001', titulo: 'Registro exitoso', CDP: 'CP-001', 'Módulo': 'Registro', 'Perfil / Rol': 'Cliente nuevo',
  'Datos de Entrada/Precondiciones': 'Correo: ana@ejemplo.test\nNombre: Ana',
  Pasos: '1. Ingresar al formulario de registro\n2. Completar nombre y correo\n3. Presionar el botón Registrar',
  'Resultado Esperado': 'Se muestra el mensaje «Registro exitoso»',
};

test('splitLines separa pasos por línea, por numeración en una sola línea o por punto y coma', () => {
  assert.deepEqual(splitLines('1. Abrir\n2) Escribir\n- Enviar'), ['Abrir', 'Escribir', 'Enviar']);
  assert.deepEqual(splitLines('1. Abrir la página 2. Escribir el nombre 3. Enviar'), ['Abrir la página', 'Escribir el nombre', 'Enviar']);
  assert.deepEqual(splitLines('Abrir; Escribir'), ['Abrir', 'Escribir']);
  assert.deepEqual(splitLines('   '), []);
});

test('un caso completo queda listo y conserva sus pasos y su resultado', () => {
  const brief = buildCaseBrief(caso);
  assert.equal(brief.pasos.length, 3);
  assert.equal(brief.pasos[0], 'Ingresar al formulario de registro');
  assert.match(brief.resultado, /Registro exitoso/);
  assert.equal(brief.listo, true);
  assert.ok(!brief.preguntas.some((item) => item.id === 'datos'), 'los datos ya son concretos');
  assert.deepEqual(brief.preguntas.map((item) => item.id), ['acceso'], 'el perfil pide el punto de partida de la grabación');
});

test('lo que el caso no dice se convierte en preguntas y las respuestas las cierran', () => {
  const pobre = { id: 'CP-2', titulo: 'Ingreso', Pasos: 'Ingresar usuario y clave', 'Resultado Esperado': 'Funciona correctamente', 'Datos de Entrada/Precondiciones': '' };
  const brief = buildCaseBrief(pobre);
  assert.equal(brief.listo, false);
  assert.deepEqual(brief.preguntas.filter((item) => item.bloqueante).map((item) => item.id), ['resultado']);
  assert.ok(brief.preguntas.some((item) => item.id === 'datos' && !item.bloqueante));
  const answered = buildCaseBrief(pobre, { resultado: 'Se muestra el panel «Mi cuenta»', datos: 'usuario: ana' });
  assert.equal(answered.listo, true);
  assert.ok(!answered.preguntas.some((item) => item.id === 'resultado' || item.id === 'datos'));
  assert.match(answered.resultado, /Mi cuenta/);
  const sinPasos = buildCaseBrief({ id: 'CP-3', titulo: 'x' });
  assert.equal(sinPasos.listo, false);
  assert.equal(buildCaseBrief({ id: 'CP-3', titulo: 'x' }, { pasos: 'Abrir\nCerrar' }).pasos.length, 2);
});

test('la URL del caso se sugiere solo si aparece escrita', () => {
  assert.equal(buildCaseBrief({ ...caso, Pasos: '1. Abrir https://tienda.test/registro.\n2. Enviar' }).urlSugerida, 'https://tienda.test/registro');
  assert.equal(buildCaseBrief(caso).urlSugerida, '');
});

test('la guía enlaza acciones grabadas con pasos del caso y marca los huecos', () => {
  const brief = buildCaseBrief(caso);
  const checklist = checklistOf(brief);
  assert.deepEqual(checklist.map((item) => item.tipo), ['paso', 'paso', 'paso', 'resultado']);
  const steps = [
    { action: 'navigate' },
    { action: 'fill', label: 'Nombre', value: 'Ana' },
    { action: 'fill', label: 'Correo', value: 'ana@ejemplo.test' },
    { action: 'click', label: 'Registrar' },
    { action: 'assert', label: 'Mensaje', assertion: { type: 'text', expected: 'Registro exitoso' } },
  ];
  const links = suggestLinks(brief, steps);
  assert.deepEqual(links, [0, 2, 2, 3, 4]);
  const linked = steps.map((step, index) => (links[index] ? { ...step, casoPaso: links[index] } : step));
  const coverage = linkCoverage(brief, linked);
  assert.deepEqual(coverage.items.map((item) => item.estado), ['sin_accion', 'cubierto', 'cubierto', 'cubierto']);
  assert.equal(coverage.completo, false);
  assert.deepEqual(coverage.sinPaso, []);
  const extra = linkCoverage(brief, [...linked, { action: 'click', label: 'Otro' }]);
  assert.deepEqual(extra.sinPaso, [6]);
});

test('businessSentence deja una frase legible y segura para Behave', () => {
  assert.equal(businessSentence('3. presionar el botón <Registrar> {ahora}.'), 'Presionar el botón Registrar ahora');
  assert.equal(businessSentence('Se muestra el mensaje «Registro exitoso»'), 'Se muestra el mensaje "Registro exitoso"');
  assert.equal(businessSentence('ok'), '');
});
