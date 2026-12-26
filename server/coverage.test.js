import assert from 'node:assert/strict';
import test from 'node:test';
import { findUncoveredRequirements, mergeAdditionalCases, askDesigner } from './designer.js';
import { askAnalyst } from './analyst.js';
import { planBlocks } from './batching.js';
import { evidenceBudget, retrieveEvidence, uniqueSources } from './documents.js';

const makeDocument = (id, name, chunks) => ({
  id, name, uploadedAt: '2026-01-01', chunks: chunks.map((text, index) => ({ id: `${id}-${index}`, location: `Página ${index + 1}`, text })),
});

test('un documento que cabe se envía completo y en orden, sin descartar fragmentos poco relevantes', () => {
  const document = makeDocument('a', 'a.txt', ['Introducción general', 'Regla de descuentos', 'Apéndice de auditoría']);
  const { fragments, coverage } = retrieveEvidence([document], 'descuentos', ['a']);
  assert.deepEqual(fragments.map((fragment) => fragment.text), ['Introducción general', 'Regla de descuentos', 'Apéndice de auditoría']);
  assert.equal(coverage.truncated, false);
});

test('un documento grande excede 8 fragmentos y reparte la evidencia por todo el contenido', () => {
  const chunks = Array.from({ length: 200 }, (_, index) => `Sección ${index} ${'texto '.repeat(150)}${index === 150 ? 'cupones' : ''}`);
  const document = makeDocument('a', 'a.txt', chunks);
  const { fragments, coverage } = retrieveEvidence([document], 'cupones', ['a']);
  const total = fragments.reduce((sum, fragment) => sum + fragment.text.length, 0);
  assert.ok(fragments.length > 8);
  assert.ok(total <= evidenceBudget);
  assert.equal(coverage.truncated, true);
  assert.ok(fragments.some((fragment) => fragment.text.includes('cupones')), 'incluye lo relevante');
  const sections = fragments.map((fragment) => Number(fragment.text.match(/Sección (\d+)/)[1]));
  assert.deepEqual(sections, [...sections].sort((a, b) => a - b), 'conserva el orden del documento');
  assert.ok(sections.some((section) => section < 40) && sections.some((section) => section > 160), 'cubre inicio y final');
});

test('cada documento seleccionado recibe parte del presupuesto', () => {
  const big = (id) => makeDocument(id, `${id}.txt`, Array.from({ length: 120 }, (_, index) => `${id} ${index} ${'dato '.repeat(200)}`));
  const { fragments } = retrieveEvidence([big('a'), big('b'), big('c')], 'dato', ['a', 'b', 'c']);
  for (const id of ['a', 'b', 'c']) assert.ok(fragments.filter((fragment) => fragment.documentId === id).length >= 10);
  assert.equal(uniqueSources(fragments).length, new Set(fragments.map((fragment) => `${fragment.documentId}|${fragment.location}`)).size);
});

const format = { hoja: 'Casos', columnas: ['CDP', 'Nombre'], origen: 'perfil' };
const caseRow = (id, name) => ({ id, titulo: name, CDP: id, Nombre: name });

test('detecta requerimientos sin casos y fusiona los nuevos sin duplicar identificadores', () => {
  const result = { casos: [caseRow('CDP-1', 'Cupón vencido')], trazabilidad: [{ requerimiento: 'REQ-1', casos: 'CDP-1' }] };
  const analyst = { requerimientos: [{ id: 'REQ-1' }, { id: 'REQ-10' }, { id: 'REQ-2' }] };
  assert.deepEqual(findUncoveredRequirements(result, analyst).map((item) => item.id), ['REQ-10', 'REQ-2']);
  const merged = mergeAdditionalCases(result, { casos: [caseRow('CDP-1', 'Cupón de otro país'), caseRow('CDP-1', 'Cupón vencido')], escenarios: [] }, format);
  assert.deepEqual(merged.casos.map((item) => item.CDP), ['CDP-1', 'CDP-1-2']);
  assert.equal(merged.added, 1);
});

test('Test Designer pide un segundo pase solo para los requerimientos sin cobertura', async () => {
  const calls = [];
  const profile = '## FORMATO OBLIGATORIO\n\n| CDP | Nombre |\n|---|---|\n';
  const answers = [
    { respuesta: 'Primera', casos: [{ CDP: 'CDP-1', Nombre: 'Cubre REQ-1' }], trazabilidad: [{ requerimiento: 'REQ-1', casos: 'CDP-1' }] },
    { respuesta: 'Segunda', casos: [{ CDP: 'CDP-2', Nombre: 'Cubre REQ-2' }], trazabilidad: [{ requerimiento: 'REQ-2', casos: 'CDP-2' }] },
  ];
  const run = async (_profile, instructions, input, options) => {
    calls.push({ instructions, input, options });
    return JSON.stringify(answers[calls.length - 1]);
  };
  const analyst = { requerimientos: [{ id: 'REQ-1' }, { id: 'REQ-2' }] };
  const result = await askDesigner('Diseña', [], analyst, { truncated: false, includedChunks: 1, totalChunks: 1 }, { run, profile });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].input.requerimientos_sin_cobertura.map((item) => item.id), ['REQ-2']);
  assert.match(calls[0].instructions, /No existe cantidad mínima, máxima ni objetivo/);
  assert.deepEqual(result.casos.map((item) => item.CDP), ['CDP-1', 'CDP-2']);
  assert.match(result.respuesta, /se completaron casos para 1 elemento\(s\) del analista/);

  calls.length = 0;
  answers[0].trazabilidad.push({ requerimiento: 'REQ-2', casos: 'CDP-1' });
  await askDesigner('Diseña', [], analyst, null, { run, profile });
  assert.equal(calls.length, 1);
});

test('con entrega del analista, Test Designer la usa como insumo: pide casos también para los riesgos altos sin cubrir', async () => {
  const calls = [];
  const profile = '## FORMATO OBLIGATORIO\n\n| CDP | Nombre |\n|---|---|\n';
  const answers = [
    { respuesta: 'Primera', casos: [{ CDP: 'CDP-1', Nombre: 'Cubre REQ-1' }], trazabilidad: [{ requerimiento: 'REQ-1', casos: 'CDP-1' }] },
    { respuesta: 'Segunda', casos: [{ CDP: 'CDP-2', Nombre: 'Cubre R-1' }], trazabilidad: [{ requerimiento: 'R-1', casos: 'CDP-2' }] },
  ];
  const run = async (_profile, instructions, input) => {
    calls.push({ instructions, input });
    return JSON.stringify(answers[calls.length - 1]);
  };
  const analyst = {
    requerimientos: [{ id: 'REQ-1' }],
    riesgos: [{ id: 'R-1', riesgo: 'Pérdida de datos', impacto: 'Alto', probabilidad: 'Media' }, { id: 'R-2', riesgo: 'Texto cortado', impacto: 'Bajo' }],
  };
  const result = await askDesigner('Diseña', [], analyst, null, { run, profile });
  assert.match(calls[0].instructions, /RED DE AGENTES/);
  assert.deepEqual(calls[1].input.requerimientos_sin_cobertura.map((item) => item.id), ['R-1'], 'solo el riesgo alto sin cubrir');
  assert.match(calls[1].instructions, /requerimientos y riesgos de impacto alto/);
  assert.deepEqual(result.casos.map((item) => item.CDP), ['CDP-1', 'CDP-2']);

  calls.length = 0;
  await askDesigner('Diseña', [{ documentId: 'd', name: 'd.txt', location: 'p1', text: 'x' }], null, null, { run: async (...args) => { calls.push(args[1]); return JSON.stringify(answers[0]); }, profile });
  assert.ok(!/RED DE AGENTES/.test(calls[0]), 'sin entrega del analista no se agrega la regla de red');
});

const fragment = (name, location, text) => ({ documentId: name, name, location, uploadedAt: '2026-01-01', text });

test('planBlocks divide sin descartar nada y quita el solape de 200 caracteres', () => {
  const first = 'a'.repeat(1000) + 'b'.repeat(200);
  const second = 'b'.repeat(200) + 'c'.repeat(1000);
  const all = [fragment('d', 'Documento', first), fragment('d', 'Documento', second), fragment('d', 'Documento', 'z'.repeat(1200))];
  const blocks = planBlocks(all, 2300);
  assert.equal(blocks.length, 2);
  assert.equal(blocks.flat().length, 3);
  assert.equal(blocks[0][1].text, 'c'.repeat(1000));
  assert.equal(planBlocks(all, 1_000_000).length, 1);
});

test('QA Analyst analiza todos los bloques, une las filas sin duplicar y hace la revisión transversal', async () => {
  const calls = [];
  const answer = (id, desc) => ({
    respuesta: `Resumen ${id}`,
    requerimientos: [{ id, descripcion: desc, tipo: 'Funcional', fuente: 'doc', estado: 'Documentado' }],
    riesgos: [], vacios_contradicciones: [], criterios_propuestos: [],
  });
  const responses = [answer('R-1', 'Primera regla'), answer('R-1', 'Segunda regla'), answer('R-9', 'Primera regla'),
    { ...answer('X', 'ignorado'), respuesta: 'Global', requerimientos: [], vacios_contradicciones: [{ id: 'X-1', tipo: 'Contradicción', descripcion: 'Entre bloques', fuente: 'doc', pregunta_pendiente: '¿?' }] }];
  const run = async (_profile, instructions, input) => { calls.push({ instructions, input }); return JSON.stringify(responses[calls.length - 1]); };
  const fragments = [fragment('d', 'P1', 'x'.repeat(900)), fragment('d', 'P2', 'y'.repeat(900)), fragment('d', 'P3', 'z'.repeat(900))];
  const progress = [];
  const result = await askAnalyst('Analiza', fragments, null, { run, profile: 'perfil', budget: 1000, onProgress: (percent) => progress.push(percent) });
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.slice(0, 3).map((call) => call.input.fragmentos_recuperados.length), [1, 1, 1]);
  assert.deepEqual(calls[1].input.ya_registrado.map((item) => item.id), ['R-1']);
  assert.match(calls[2].instructions, /bloque 3 de 3/);
  assert.deepEqual(result.requerimientos.map((item) => item.id), ['R-1', 'R-1-2']);
  assert.equal(result.vacios_contradicciones.length, 1);
  assert.match(result.respuesta, /^Global/);
  assert.deepEqual(progress, [...progress].sort((a, b) => a - b));
});

test('Test Designer procesa todos los bloques de fuentes y completa la cobertura en grupos', async () => {
  const profile = '## FORMATO OBLIGATORIO\n\n| CDP | Nombre |\n|---|---|\n';
  const calls = [];
  const responses = [
    { respuesta: 'B1', casos: [{ CDP: 'CDP-1', Nombre: 'Uno' }] },
    { respuesta: 'B2', casos: [{ CDP: 'CDP-2', Nombre: 'Dos' }] },
    { respuesta: 'Extra', casos: [{ CDP: 'CDP-3', Nombre: 'Cubre REQ-5' }], trazabilidad: [{ requerimiento: 'REQ-5', casos: 'CDP-3' }] },
  ];
  const run = async (_profile, _instructions, input) => { calls.push(input); return JSON.stringify(responses[calls.length - 1]); };
  const fragments = [fragment('d', 'P1', 'x'.repeat(900)), fragment('d', 'P2', 'y'.repeat(900))];
  const analyst = { requerimientos: [{ id: 'REQ-5', descripcion: 'Regla' }], criterios_propuestos: [{ requerimiento_relacionado: 'REQ-5', criterio_verificable: 'Criterio' }] };
  const result = await askDesigner('Diseña', fragments, analyst, null, { run, profile, budget: 1000 });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1].casos_existentes.map((item) => item.id), ['CDP-1']);
  assert.equal(calls[2].criterios_relacionados.length, 1);
  assert.deepEqual(result.casos.map((item) => item.CDP), ['CDP-1', 'CDP-2', 'CDP-3']);
  assert.match(result.respuesta, /Diseño completo de 2 bloques/);
});
