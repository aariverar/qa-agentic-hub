import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ActivityStore } from './activityStore.js';

test('persiste proyectos, entregas y ejecuciones concurrentes', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'office-activity-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new ActivityStore(directory);
  await store.initialize();
  const project = await store.addProject('Proyecto de ejemplo');
  await assert.rejects(() => store.addProject('PROYECTO DE EJEMPLO'), { status: 409 });
  await assert.rejects(() => store.start('analyst', 'no-existe'), { status: 400 });
  const [analyst, designer] = await Promise.all([
    store.start('analyst', project.id), store.start('designer', project.id),
  ]);
  await Promise.all([store.finish(analyst.id, 'completed', 'reporte-ejemplo', { respuesta: 'Ejemplo' }), store.finish(designer.id, 'failed')]);
  await store.review(analyst.id, 'approved');
  await assert.rejects(() => store.review(analyst.id, 'rejected', 'Corregir'), { status: 409 });
  const data = await store.list();
  assert.equal(data.runs.length, 2);
  assert.equal(data.runs.find((run) => run.id === analyst.id).review, 'approved');
  assert.equal(data.runs.find((run) => run.id === designer.id).status, 'failed');
  assert.doesNotMatch(await readFile(store.file, 'utf8'), /question|documentIds/);
  assert.equal(data.runs.find((run) => run.id === analyst.id).hasHandoff, true);
  assert.equal(data.runs.find((run) => run.id === analyst.id).handoff, undefined);
  const reopened = new ActivityStore(directory);
  await reopened.initialize();
  assert.equal((await reopened.list()).projects[0].name, 'Proyecto de ejemplo');
  assert.deepEqual(await reopened.getHandoff(analyst.id, project.id), { respuesta: 'Ejemplo' });
});

test('al reiniciar identifica como interrumpida una ejecución incompleta', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'office-interrupted-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new ActivityStore(directory);
  await store.initialize();
  await store.start('intelligence', null);
  const reopened = new ActivityStore(directory);
  await reopened.initialize();
  const [run] = (await reopened.list()).runs;
  assert.equal(run.status, 'interrupted');
  assert.equal(run.durationMs, null);
});

test('exige aprobación de la versión y serializa la eliminación con el inicio del diseño', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'office-review-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new ActivityStore(directory);
  await store.initialize();
  const project = await store.addProject('Proyecto A');
  const other = await store.addProject('Proyecto B');
  const first = await store.start('analyst', project.id);
  const second = await store.start('analyst', project.id);
  assert.equal(first.version, 1);
  assert.equal(second.version, 2);
  await store.finish(first.id, 'completed', null, { respuesta: 'Uno' });
  await store.finish(second.id, 'completed', null, { respuesta: 'Dos' });
  await assert.rejects(() => store.start('designer', project.id, first.id), { status: 409 });
  await assert.rejects(() => store.review(first.id, 'rejected', ''), { status: 400 });
  await store.review(first.id, 'rejected', 'Aclarar requisito');
  await assert.rejects(() => store.start('designer', project.id, first.id), { status: 409 });
  await store.review(second.id, 'approved', 'Revisado');
  await assert.rejects(() => store.start('designer', other.id, second.id), { status: 409 });
  await assert.rejects(() => store.start('designer', null, second.id), { status: 400 });
  const [design, removal] = await Promise.allSettled([
    store.start('designer', project.id, second.id), store.removeHandoff(second.id),
  ]);
  assert.equal(design.status, 'fulfilled');
  assert.equal(removal.status, 'rejected');
  assert.equal(removal.reason.status, 409);
  assert.equal(design.value.handoff.respuesta, 'Dos');
  await store.finish(design.value.id, 'completed');
  await store.removeHandoff(second.id);
  await assert.rejects(() => store.start('designer', project.id, second.id), { status: 409 });
  const reopened = new ActivityStore(directory);
  await reopened.initialize();
  const runs = (await reopened.list()).runs;
  assert.equal(runs.find((run) => run.id === first.id).reviewNotes, 'Aclarar requisito');
  assert.equal(runs.find((run) => run.id === second.id).hasHandoff, false);
  assert.equal(runs.find((run) => run.id === second.id).reviewNotes, undefined);
  assert.equal(runs.find((run) => run.id === design.value.id).analystRunId, second.id);
  assert.equal(runs.find((run) => run.id === design.value.id).analystVersion, 2);
  await reopened.removeReviewNotes(first.id);
  assert.equal((await reopened.list()).runs.find((run) => run.id === first.id).reviewNotes, undefined);
  const historical = await reopened.start('analyst', project.id);
  await reopened.finish(historical.id, 'completed');
  await assert.rejects(() => reopened.review(historical.id, 'approved'), { status: 409 });
});

test('elimina todos los proyectos con su historial y Excel sin tocar el framework ni lo ajeno a los proyectos', async (t) => {
  const reportA = '11111111-1111-4111-8111-111111111111';
  const reportB = '22222222-2222-4222-8222-222222222222';
  const root = await mkdtemp(path.join(os.tmpdir(), 'projects-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const reports = path.join(root, 'reports');
  const framework = path.join(root, 'framework', 'WEB', 'src', 'test', 'features');
  await mkdir(reports, { recursive: true });
  await mkdir(framework, { recursive: true });
  await writeFile(path.join(framework, 'login.feature'), 'Feature: Login');
  await writeFile(path.join(reports, `${reportA}.xlsx`), 'a');
  await writeFile(path.join(reports, `${reportB}.xlsx`), 'b');
  await writeFile(path.join(reports, 'sin-proyecto.xlsx'), 'c');

  const store = new ActivityStore(path.join(root, 'data'));
  await store.initialize();
  await assert.rejects(() => store.removeAllProjects(reports), /No hay proyectos/);
  const first = await store.addProject('Uno');
  const second = await store.addProject('Dos');
  const withReport = async (agent, projectId, reportId) => {
    const run = await store.start(agent, projectId);
    await store.finish(run.id, 'completed', reportId);
    return run;
  };
  await withReport('analyst', first.id, reportA);
  await withReport('designer', second.id, reportB);
  await withReport('executor', first.id, null);
  const loose = await withReport('intelligence', null, null);

  const working = await store.start('automation', second.id);
  await assert.rejects(() => store.removeAllProjects(reports), (error) => error.status === 409);
  assert.equal((await store.list()).projects.length, 2);
  await store.finish(working.id, 'failed');

  const result = await store.removeAllProjects(reports);
  assert.deepEqual(result, { projects: 2, runs: 4, reports: 2 });
  const data = await store.list();
  assert.deepEqual(data.projects, []);
  assert.deepEqual(data.runs.map((run) => run.id), [loose.id]);
  assert.deepEqual((await readdir(reports)).sort(), ['sin-proyecto.xlsx']);
  assert.deepEqual(await readdir(framework), ['login.feature']);
});
