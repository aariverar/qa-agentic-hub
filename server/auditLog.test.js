import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AuditLog, auditCsv, stable } from './auditLog.js';

const actor = () => ({ user: 'ana', host: 'equipo' });

test('encadena los registros con hashes, continúa tras reiniciar y detecta ediciones', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'audit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const log = new AuditLog(directory, { actor });
  await log.initialize();
  assert.deepEqual(await log.verify(), { ok: true, entries: 0, head: null });
  await Promise.all([
    log.append('task.finished', { agent: 'analyst', projectId: 'p1', runId: 'r1', model: 'auto', status: 'completed', sources: [{ name: 'a.pdf' }] }),
    log.append('file.changed', { agent: 'automation', projectId: 'p1', files: [{ ruta: 'features\\x.feature', after: 'abc' }] }),
    log.append('review.decided', { agent: 'designer', projectId: 'p2', detail: 'approved' }),
  ]);
  const verified = await log.verify();
  assert.deepEqual([verified.ok, verified.entries], [true, 3]);

  const reopened = new AuditLog(directory, { actor });
  await reopened.initialize();
  const next = await reopened.append('project.deleted', { detail: '2 proyectos' });
  assert.equal(next.seq, 4);
  assert.equal(next.prev, verified.head);
  assert.equal((await reopened.verify()).ok, true);

  const { entries, total } = await reopened.list({ projectId: 'p1' });
  assert.deepEqual([total, entries.map((entry) => entry.event)], [2, ['file.changed', 'task.finished']]);
  assert.equal((await reopened.list({ event: 'task' })).total, 1, 'el prefijo del evento sirve de filtro');
  assert.equal((await reopened.list({ limit: 2 })).entries.length, 2);
  assert.equal(entries[0].actor.user, 'ana');

  const lines = (await readFile(log.file, 'utf8')).split('\n').filter(Boolean);
  const edited = [...lines];
  edited[1] = lines[1].replace('"projectId":"p1"', '"projectId":"p9"');
  await writeFile(log.file, `${edited.join('\n')}\n`);
  assert.deepEqual(await reopened.verify(), { ok: false, entries: 2, brokenAt: 2 });
  await writeFile(log.file, `${[lines[0], lines[2], lines[3]].join('\n')}\n`);
  assert.equal((await reopened.verify()).ok, false, 'quitar una línea también se detecta');
});

test('exporta CSV con comillas escapadas y resume fuentes y archivos', () => {
  const csv = auditCsv([{ seq: 1, at: '2026-01-01T00:00:00Z', actor: { user: 'ana', host: 'pc' }, event: 'task.finished', agent: 'analyst',
    status: 'completed', sources: [{}, {}], detail: 'dijo "hola"' }]);
  assert.match(csv, /^seq,at,actor,event/);
  assert.match(csv, /"ana@pc"/);
  assert.match(csv, /completed · 2 fuente\(s\) · dijo ""hola""/);
  assert.equal(stable({ b: 1, a: [2, { d: undefined, c: 3 }] }), '{"a":[2,{"c":3}],"b":1}');
});
