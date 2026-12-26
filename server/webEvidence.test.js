import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { evidenceForExecution, listEvidence } from './webEvidence.js';

test('solo muestra PDF con Word modificado durante la ejecución, también al recuperar el reporte', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'office-evidence-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const report = 'report-01-01-26_00-00-01';
  const directory = path.join(root, 'WEB', 'src', 'test', 'reports', report);
  const words = path.join(directory, 'Evidencias_Word');
  const pdfs = path.join(directory, 'Evidencias_PDF');
  await mkdir(words, { recursive: true });
  await mkdir(pdfs, { recursive: true });
  await writeFile(path.join(directory, 'overview-features.html'), 'simulado');
  for (const name of ['actual', 'anterior', 'futuro', 'sin-word']) {
    await writeFile(path.join(pdfs, `${name}.pdf`), 'simulado');
  }
  for (const [name, time] of [
    ['anterior', '2026-01-01T00:00:00Z'],
    ['actual', '2026-01-01T00:01:30Z'],
    ['futuro', '2026-01-01T00:03:00Z'],
  ]) {
    const word = path.join(words, `${name}.docx`);
    await writeFile(word, 'simulado');
    await utimes(word, new Date(time), new Date(time));
  }
  const files = await listEvidence(root, report);
  const result = await evidenceForExecution(files, {
    startedAt: '2026-01-01T00:01:00Z',
    finishedAt: '2026-01-01T00:02:00Z',
  });
  assert.deepEqual(result.files.map((file) => file.name).sort(), ['actual.pdf', 'overview-features.html']);
  assert.equal(result.omittedPdfs, 3);
  const unknown = await evidenceForExecution(files, { startedAt: 'fecha inválida' });
  assert.deepEqual(unknown.files.map((file) => file.kind), ['html']);
  assert.equal(unknown.omittedPdfs, 4);
});
