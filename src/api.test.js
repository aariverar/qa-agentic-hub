import test from 'node:test';
import assert from 'node:assert/strict';
import { readExecutionStream, request } from './api.js';

test('lee eventos fragmentados y detecta una ejecución interrumpida', async () => {
  const encoder = new TextEncoder();
  const headers = { 'Content-Type': 'application/x-ndjson' };
  const response = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"type":"output","text":"hola"}\n{"type":"res'));
      controller.enqueue(encoder.encode('ult","result":{"exitCode":0}}\n'));
      controller.close();
    },
  }), { headers });
  const events = [];
  assert.deepEqual(await readExecutionStream(response, (event) => events.push(event)), { exitCode: 0 });
  assert.equal(events[0].text, 'hola');
  await assert.rejects(() => readExecutionStream(new Response('{"type":"output","text":"sin resultado"}\n', { headers }), () => {}),
    /podría continuar/);
  await assert.rejects(() => readExecutionStream(new Response('{}'), () => {}), /Reinicia npm run dev/);
});

test('explica un fallo de conexión sin afirmar que terminó la ejecución', async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(() => request('/api/executor/web', 'token'), /servidor local.*revisa Indicadores/);
});
