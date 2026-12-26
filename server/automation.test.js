import test from 'node:test';
import assert from 'node:assert/strict';
import { askAutomation, askFrameworkReview } from './automation.js';
import { lintGherkin } from './gherkinStyle.js';

test('planifica Excel antes del Gherkin y reintenta una propuesta solo de datos', async () => {
  const calls = [];
  const run = async (...args) => {
    calls.push(args);
    if (calls.length === 1) return JSON.stringify({ respuesta: 'Plan de datos', excel: {
      tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Datos', hojas: [],
    } });
    return JSON.stringify(calls.length === 2
      ? { respuesta: 'Datos propuestos', cambios: [] }
      : { respuesta: 'Implementación propuesta', cambios: [{ tipo: 'texto', ruta: 'nuevo.feature' }] });
  };
  const recording = [{ action: 'click', selector: '#boton' }];
  const result = await askAutomation(null, {}, '', '', recording, 'Aparece el producto', run);
  assert.equal(calls.length, 3);
  assert.equal(calls[0][2].resultado_esperado, 'Aparece el producto');
  assert.deepEqual(calls[1][2].grabacion_revisada, recording);
  assert.equal(calls[1][2].plan_excel.respuesta, 'Plan de datos');
  assert.match(calls[2][1], /propuesta anterior solo contenía Excel/);
  assert.deepEqual(result.cambios.map((change) => change.tipo), ['excel', 'texto']);
});

test('no reintenta propuestas que ya incluyen código ni insiste más de una vez', async () => {
  let calls = 0;
  const withCode = async () => {
    calls++;
    if (calls === 1) return JSON.stringify({ respuesta: 'Reutilizar datos', excel: null });
    return JSON.stringify({ respuesta: 'Propuesta', cambios: [{ tipo: 'texto' }] });
  };
  await askAutomation(null, {}, '', '', [{}], 'Resultado', withCode);
  assert.equal(calls, 2);
  calls = 0;
  const onlyExcel = async () => {
    calls++;
    if (calls === 1) return JSON.stringify({ respuesta: 'Datos', excel: {
      tipo: 'excel', ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', motivo: 'Datos', hojas: [],
    } });
    return JSON.stringify({ respuesta: 'Faltan selectores', cambios: [] });
  };
  const result = await askAutomation(null, {}, '', '', [{}], 'Resultado', onlyExcel);
  assert.equal(calls, 3);
  assert.equal(result.respuesta, 'Faltan selectores');
});

test('envía los pasos sin coincidencia para una única revisión sin alterar el plan de datos', async () => {
  const calls = [];
  const run = async (...args) => {
    calls.push(args);
    if (calls.length === 1) return JSON.stringify({ respuesta: 'Reutilizar hoja', excel: null });
    return JSON.stringify({ respuesta: 'Propuesta', cambios: [{ tipo: 'texto', ruta: 'ejemplo.feature' }] });
  };
  const alignment = { estado: 'analizado', alcance: 'features propuestos', problemas: [{ paso: 'Agregar al carrito' }] };
  let checks = 0;
  await askAutomation(null, {}, '', '', [{}], 'Resultado', run, async () => { checks++; return alignment; });
  assert.equal(calls.length, 3);
  assert.equal(checks, 1);
  assert.deepEqual(calls[2][2].comparacion_estatica, alignment);
  assert.equal(calls[2][2].propuesta_anterior.respuesta, 'Propuesta');
  assert.equal(calls[2][2].plan_excel.respuesta, 'Reutilizar hoja');
});

test('pide completar el feature cuando la propuesta solo refactoriza steps y pages sin escenario', async () => {
  const calls = [];
  const run = async (_profile, instructions, input) => {
    calls.push({ instructions, input });
    if (calls.length === 1) return JSON.stringify({ respuesta: 'Reutilizar datos', excel: null });
    assert.match(instructions, /No omitas el \.feature/);
    return JSON.stringify({ respuesta: 'Propuesta', cambios: calls.length === 2
      ? [{ tipo: 'texto', ruta: 'src\\test\\features\\steps\\steps_carrito.py' }]
      : [{ tipo: 'texto', ruta: 'src\\test\\features\\carrito.feature' }] });
  };
  const alignment = { estado: 'analizado', alcance: 'features existentes',
    problemas: [{ tipo: 'feature', paso: 'Buscar', problema: 'ningún escenario Gherkin' }] };
  const result = await askAutomation(null, {}, '', '', [{}], 'Producto visible', run, async () => alignment);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2].input.comparacion_estatica, alignment);
  assert.match(calls[2].input.propuesta_anterior.cambios[0].ruta, /steps_carrito\.py$/);
  assert.match(result.cambios[0].ruta, /carrito\.feature$/);
});

test('permite omitir el resultado esperado pidiendo solo verificaciones básicas inferidas de la grabación', async () => {
  const instructions = [];
  const run = async (_profile, text) => {
    instructions.push(text);
    return JSON.stringify(instructions.length === 1 ? { respuesta: 'Reutilizar hoja', excel: null }
      : { respuesta: 'Propuesta', cambios: [{ tipo: 'texto', ruta: 'src\\test\\features\\flujo.feature' }] });
  };
  await askAutomation(null, {}, '', '', [{}], '', run);
  assert.match(instructions[1], /no debe exigírsele/);
  assert.match(instructions[1], /verificaciones inferidas/);
  assert.match(instructions[1], /No pidas volver a grabar ni aclarar solo por la falta/);
  instructions.length = 0;
  await askAutomation(null, {}, '', '', [{}], 'Producto visible', run);
  assert.doesNotMatch(instructions[1], /no debe exigírsele/);
});

test('exige el .feature: reintenta una vez más si los steps siguen sin escenario y conserva la propuesta si falla', async () => {
  const steps = [{ tipo: 'texto', ruta: 'src\\test\\features\\steps\\steps_carrito.py' }];
  const feature = [...steps, { tipo: 'texto', ruta: 'src\\test\\features\\carrito.feature' }];
  const alignment = { estado: 'analizado', alcance: 'features existentes',
    problemas: [{ tipo: 'feature', paso: 'Buscar', problema: 'ningún escenario Gherkin' }] };
  const calls = [];
  const run = async (_profile, text) => {
    calls.push(text);
    if (calls.length === 1) return JSON.stringify({ respuesta: 'Datos', excel: null });
    return JSON.stringify({ respuesta: 'Propuesta', cambios: calls.length === 4 ? feature : steps });
  };
  let checks = 0;
  const result = await askAutomation(null, {}, '', '', [{}], 'Visible', run, async () => { checks++; return alignment; });
  assert.equal(calls.length, 4);
  assert.equal(checks, 2);
  assert.match(calls[3], /Es obligatorio completar el flujo con un \.feature ejecutable/);
  assert.match(result.cambios.at(-1).ruta, /carrito\.feature$/);

  calls.length = 0;
  const failing = async (_profile, text) => {
    calls.push(text);
    if (calls.length === 1) return JSON.stringify({ respuesta: 'Datos', excel: null });
    if (calls.length === 4) return 'no es JSON';
    return JSON.stringify({ respuesta: 'Propuesta parcial', cambios: steps });
  };
  const partial = await askAutomation(null, {}, '', '', [{}], 'Visible', failing, async () => alignment);
  assert.equal(partial.cambios.length, 1);
  assert.match(partial.respuesta, /No se pudo completar el \.feature faltante/);
});

test('el enfoque feature prioriza crear el Scenario Outline sin reintentos adicionales', async () => {
  const calls = [];
  const run = async (_profile, text) => {
    calls.push(text);
    if (calls.length === 1) return JSON.stringify({ respuesta: 'Datos', excel: null });
    return JSON.stringify({ respuesta: 'Feature', cambios: [{ tipo: 'texto', ruta: 'src\\test\\features\\carrito.feature' }] });
  };
  await askAutomation(null, {}, '', '', [{}], '', run, async () => ({ estado: 'analizado', problemas: [] }), { focus: 'feature' });
  assert.equal(calls.length, 2);
  assert.match(calls[1], /Prioridad de esta solicitud: el flujo debe quedar con un \.feature ejecutable/);
});

test('devuelve reparaciones y una guía de regrabación concreta sin prometer ejecución', async () => {
  const pendientes = [
    { tipo: 'reparar', paso: 'Lectura Excel', motivo: 'Falta una constante',
      acciones: ['Proponer la constante de hoja y actualizar la page.'], verificacion: 'Revisar el comparativo y aprobarlo.' },
    { tipo: 'grabar', paso: 'Agregar al carrito', motivo: 'No se observó la selección de la opción.',
      acciones: ['Navegar desde la búsqueda al producto.', 'Seleccionar la opción y abrir el carrito.'],
      verificacion: 'Confirmar por escrito el producto y la cantidad esperados.' },
  ];
  for (const review of [false, true]) {
    const run = async (_profile, instructions) => {
      assert.match(instructions, /tramo mínimo necesario/);
      assert.match(instructions, /no requiere por sí sola volver a grabar/);
      assert.match(instructions, /solo con autorización/);
      return JSON.stringify({ respuesta: 'Propuesta parcial; falta contexto.', cambios: [], siguientesPasos: pendientes });
    };
    const result = review ? await askFrameworkReview({}, [], run)
      : await askAutomation(null, {}, '', '', null, '', run);
    assert.deepEqual(result.siguientesPasos, pendientes);
  }
});

test('rechaza guías inválidas en lugar de presentarlas como instrucciones válidas', async () => {
  const pending = { tipo: 'grabar', paso: 'Producto', motivo: 'Selector faltante',
    acciones: ['Seleccionar producto'], verificacion: 'Confirmar el resultado' };
  for (const siguientesPasos of [
    {}, [{ ...pending, tipo: 'ejecutar' }], [{ ...pending, acciones: [] }],
    [{ ...pending, verificacion: '' }], [{ ...pending, acciones: ['a'.repeat(401)] }],
    Array.from({ length: 11 }, () => pending),
  ]) {
    await assert.rejects(() => askFrameworkReview({}, [], async () => JSON.stringify({
      respuesta: 'Pendiente', cambios: [], siguientesPasos,
    })), /plan de recuperación/);
  }
});

test('ignora los cambios Excel añadidos a la implementación en lugar de fallar, y los reintenta una vez', async () => {
  await assert.rejects(() => askAutomation(null, {}, '', '', [{}], 'Resultado',
    async () => JSON.stringify({ respuesta: 'Sin plan' })), /plan Excel/);
  let calls = 0;
  const result = await askAutomation(null, {}, '', '', [{}], 'Resultado', async () => {
    calls++;
    return JSON.stringify(calls === 1 ? { respuesta: 'Plan', excel: null }
      : { respuesta: 'Otro Excel', cambios: [{ tipo: 'excel' }, { tipo: 'texto', ruta: 'src\\test\\features\\steps\\a.py' }] });
  });
  assert.equal(calls, 3);
  assert.deepEqual(result.cambios.map((change) => change.tipo), ['texto']);
  assert.match(result.respuesta, /Se ignoraron los cambios Excel/);
  calls = 0;
  const onlyExcel = await askAutomation(null, {}, '', '', [{}], 'Resultado', async () => {
    calls++;
    return JSON.stringify(calls === 1 ? { respuesta: 'Plan', excel: null } : { respuesta: 'Solo Excel', cambios: [{ tipo: 'excel' }] });
  });
  assert.equal(calls, 3);
  assert.deepEqual(onlyExcel.cambios, []);
});

test('solicita una revisión limitada y una propuesta de eliminación con impacto', async () => {
  const framework = { archivos: [{ ruta: 'ejemplo', contenido: 'ficticio' }] };
  let input;
  const run = async (_profile, instructions, value) => {
    assert.match(instructions, /eliminar un archivo\s+individual/);
    assert.match(instructions, /no demuestra que se aplicaron/);
    input = value;
    return JSON.stringify({ respuesta: 'Hay una dependencia sin definición.', cambios: [] });
  };
  const messages = [
    { role: 'user', content: 'Revisa la página.' },
    { role: 'assistant', content: 'Propongo una reparación.' },
    { role: 'user', content: 'Corrige también los pasos.' },
  ];
  const result = await askFrameworkReview(framework, messages, run);
  assert.deepEqual(input.framework_web, framework);
  assert.deepEqual(input.conversacion, messages);
  assert.deepEqual(result.cambios, []);
});

const recording = [
  { action: 'navigate', page: 'http://tienda.test/', frame: '', tab: 1, selector: '', value: '' },
  { action: 'fill', page: 'http://tienda.test/', frame: '', tab: 1, selector: 'input[name="search"]', value: 'camiseta' },
  { action: 'fill', page: 'http://tienda.test/', frame: '', tab: 1, selector: '#clave', value: '[PROTEGIDO]' },
  { action: 'click', page: 'http://tienda.test/', frame: '', tab: 1, selector: '#search > span > button', value: '' },
  { action: 'navigate', page: 'http://tienda.test/buscar', frame: '', tab: 1, selector: '', value: '' },
];
const existingFramework = {
  archivos: [
    { ruta: 'src\\test\\features\\flujo_tienda.feature', contenido: 'Feature: Anterior' },
    { ruta: 'src\\test\\pages\\Objects\\excelObjects.py', contenido: 'nombreExcel = "Data.xlsx"\ncolumnEjecucion = "Ejecutar"\ncolumnURL = "url"' },
  ],
  excel: { ruta: 'src\\test\\resources\\data\\excel\\Data.xlsx', hojas: [{ name: 'flujo_tienda', headers: ['Ejecutar'], nextIndex: 2, supported: true }] },
};

test('toda grabación exige un flujo nuevo y el agente recibe la regla obligatoria', async () => {
  const instructions = [];
  const run = async (_profile, text) => {
    instructions.push(text);
    return JSON.stringify(instructions.length === 1 ? { respuesta: 'Plan', excel: null }
      : { respuesta: 'Propuesta', cambios: [{ tipo: 'texto', ruta: 'src\\test\\features\\nuevo.feature', motivo: 'x', contenido: 'Feature: N' }] });
  };
  await askAutomation(null, existingFramework, '', '', recording, 'Resultado', run);
  assert.match(instructions[0], /crea siempre\s+una hoja nueva/);
  assert.match(instructions[1], /REGLA OBLIGATORIA PARA GRABACIONES/);
});

test('si el agente no crea un .feature nuevo o falla, genera un flujo nuevo completo con nombres únicos', async () => {
  const reusing = async (_profile, _text, input) => JSON.stringify(input.plan_excel === undefined
    ? { respuesta: 'Plan', excel: null }
    : { respuesta: 'Reutilizo', cambios: [{ tipo: 'texto', ruta: 'src\\test\\features\\flujo_tienda.feature', motivo: 'x', contenido: 'Feature: A' }] });
  const failing = async () => 'no es JSON';
  for (const run of [reusing, failing]) {
    const result = await askAutomation(null, existingFramework, '', '', recording, '', run);
    assert.deepEqual(result.cambios.map((change) => change.ruta), [
      'src\\test\\resources\\data\\excel\\Data.xlsx',
      'src\\test\\pages\\Objects\\excelObjects.py',
      'src\\test\\pages\\Objects\\objects_flujo_tienda_2.py',
      'src\\test\\pages\\page_flujo_tienda_2.py',
      'src\\test\\features\\steps\\steps_flujo_tienda_2.py',
      'src\\test\\features\\flujo_tienda_2.feature',
    ]);
    const [excel, objects, locators, page, , feature] = result.cambios;
    assert.match(locators.contenido, /^# Localizadores del flujo flujo_tienda_2/);
    assert.match(locators.contenido, /SEL_01_SEARCH = "input\[name=\\"search\\"\]"/);
    assert.match(page.contenido, /import src\.test\.pages\.Objects\.objects_flujo_tienda_2 as objetos/);
    assert.match(page.contenido, /"selector": objetos\.SEL_01_SEARCH/);
    assert.doesNotMatch(page.contenido, /input\[name=/, 'la page no lleva selectores: salen de Objects');
    assert.deepEqual(excel.hojas[0].columnas, ['Ejecutar', 'url', 'search', 'clave']);
    assert.deepEqual(excel.hojas[0].filas[0], { Ejecutar: 'NO', url: 'http://tienda.test/', search: 'camiseta', clave: '[COMPLETAR]' });
    assert.ok(objects.contenido.startsWith('nombreExcel = "Data.xlsx"\ncolumnEjecucion = "Ejecutar"\ncolumnURL = "url"'));
    assert.match(objects.contenido, /hoja_flujo_tienda_2 = "flujo_tienda_2"/);
    assert.match(page.contenido, /URL_FINAL = "http:\/\/tienda\.test\/buscar"/);
    assert.match(feature.contenido, /@hoja_flujo_tienda_2\n/);
    assert.match(feature.contenido, /Given Usuario ingresa a la web de Tienda 2 "<datos>"/);
    assert.match(feature.contenido, /When Usuario completa el campo "Búsqueda"/);
    assert.doesNotMatch(feature.contenido.replace(/^\s*@.*$/gm, ''), /paso \d|flujo_tienda|Flujo grabado|#/i, 'el feature no lleva numeración, nombres técnicos ni selectores');
    assert.deepEqual(lintGherkin(feature.contenido), [], 'el feature generado pasa el revisor de estilo');
    assert.equal(result.siguientesPasos.length, 2);
  }
});

test('conserva la propuesta del agente si ya crea un .feature nuevo coherente', async () => {
  const feature = { tipo: 'texto', ruta: 'src\\test\\features\\propio.feature', motivo: 'x', contenido: 'Feature: P' };
  const run = async (_profile, _text, input) => JSON.stringify(input.plan_excel === undefined
    ? { respuesta: 'Plan', excel: null } : { respuesta: 'Propia', cambios: [feature] });
  const aligned = async () => ({ estado: 'analizado', problemas: [{ tipo: 'feature', archivo: 'otro.py' }] });
  assert.equal((await askAutomation(null, existingFramework, '', '', recording, '', run, aligned)).respuesta, 'Propia');
  const ambiguous = async () => ({ estado: 'analizado', problemas: [{ tipo: 'given', archivo: feature.ruta, problema: 'posibles definiciones ambiguas' }] });
  const replaced = await askAutomation(null, existingFramework, '', '', recording, '', run, ambiguous);
  assert.match(replaced.respuesta, /posibles definiciones ambiguas/);
  assert.equal(replaced.cambios.length, 6);
});
