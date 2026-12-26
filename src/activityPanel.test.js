import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('el panel de actividad resume cada agente y deja el detalle en un desplegable', async (t) => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  t.after(() => vite.close());
  const { default: ActivityPanel } = await vite.ssrLoadModule('/src/ActivityPanel.jsx');
  const records = {
    analyst: {
      status: 'completed',
      received: { question: 'Analiza el módulo de pagos', project: 'Protecta', documents: ['pagos.pdf', 'reglas.docx'], analystInput: false },
      delivered: { answer: 'Respuesta larga del análisis', sources: [{ name: 'pagos.pdf', location: 'Página 1' }, { name: 'pagos.pdf', location: 'Página 1' }], report: true, handoff: true },
    },
    designer: { status: 'working', received: { question: 'Diseña', project: 'Protecta', documents: [], analystInput: true } },
  };
  const html = renderToStaticMarkup(React.createElement(ActivityPanel, {
    records, meeting: null, visibleAgents: { analyst: true, designer: true, automation: true, executor: true, intelligence: true },
    onSelect() {}, runs: [], projects: [], connected: { analyst: true, designer: true }, trackingReady: true,
    progress: { designer: { percent: 42, label: 'Diseñando casos del bloque 2 de 3' } },
  }));
  assert.match(html, /Con entrega<b>1<\/b>/);
  assert.match(html, /Trabajando<b>1<\/b>/);
  assert.match(html, /2 documentos/);
  assert.match(html, /Excel listo/);
  assert.match(html, /Diseñando casos del bloque 2 de 3/);
  assert.match(html, /width:42%/);
  assert.match(html, /<details[^>]*>\s*<summary>Ver detalle<\/summary>/);
});
