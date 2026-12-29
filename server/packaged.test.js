import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createApp } from './app.js';
import { ActivityStore } from './activityStore.js';
import { AuditLog } from './auditLog.js';
import { CheckpointStore } from './checkpointStore.js';
import { DocumentStore } from './documents.js';
import { isPackaged, packagedEnvironment, persistentAccessCode, seedFramework } from './packaged.js';

const temp = async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'office-packaged-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
};
const exists = (file) => stat(file).then(() => true, () => false);

test('la instalación define sus rutas sin pisar lo que la persona configuró', () => {
  assert.equal(isPackaged({}), false);
  assert.equal(isPackaged({ QA_HUB_HOME: 'C:\\Hub' }), true);
  const env = { PLAYWRIGHT_BROWSERS_PATH: 'D:\\mis-navegadores' };
  const paths = packagedEnvironment(path.join('C:', 'Hub'), env);
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, 'D:\\mis-navegadores');
  assert.equal(env.QA_HUB_PYTHON, path.join('C:', 'Hub', 'runtime', 'python', 'python.exe'));
  assert.ok(env.QA_HUB_PLAYWRIGHT_DRIVER.endsWith(path.join('playwright', 'driver', 'package', 'index.mjs')));
  assert.equal(paths.staticDirectory, path.join('C:', 'Hub', 'app', 'dist'));
  assert.equal(paths.frameworkSeed, path.join('C:', 'Hub', 'framework-seed'));
});

test('el código de acceso se conserva entre arranques', async (t) => {
  const directory = await temp(t);
  const first = await persistentAccessCode(path.join(directory, 'datos'));
  assert.ok(first.length >= 24);
  assert.equal(await persistentAccessCode(path.join(directory, 'datos')), first);
  await writeFile(path.join(directory, 'datos', 'access-code.txt'), 'corto');
  assert.notEqual(await persistentAccessCode(path.join(directory, 'datos')), 'corto', 'un código demasiado corto se reemplaza');
});

test('el framework inicial no pisa los cambios de la persona, no resucita lo que borró y suma lo nuevo al actualizar', async (t) => {
  const directory = await temp(t);
  const seed = path.join(directory, 'seed');
  const target = path.join(directory, 'datos', 'framework');
  await mkdir(path.join(seed, 'WEB', 'features'), { recursive: true });
  await writeFile(path.join(seed, 'WEB', 'features', 'a.feature'), 'original A');
  await writeFile(path.join(seed, 'WEB', 'features', 'b.feature'), 'original B');

  assert.deepEqual(await seedFramework(seed, target), { copied: 2, skipped: 0 });
  assert.equal(await readFile(path.join(target, 'WEB', 'features', 'a.feature'), 'utf8'), 'original A');

  await writeFile(path.join(target, 'WEB', 'features', 'a.feature'), 'editado por la persona');
  await rm(path.join(target, 'WEB', 'features', 'b.feature'));
  await writeFile(path.join(seed, 'WEB', 'features', 'a.feature'), 'nueva versión A');
  await writeFile(path.join(seed, 'WEB', 'features', 'c.feature'), 'nuevo C');
  const update = await seedFramework(seed, target);
  assert.equal(update.copied, 1);
  assert.equal(await readFile(path.join(target, 'WEB', 'features', 'a.feature'), 'utf8'), 'editado por la persona');
  assert.equal(await exists(path.join(target, 'WEB', 'features', 'b.feature')), false);
  assert.equal(await readFile(path.join(target, 'WEB', 'features', 'c.feature'), 'utf8'), 'nuevo C');
  assert.deepEqual(await seedFramework(path.join(directory, 'no-existe'), target), { copied: 0, skipped: 0 });
});

test('con la interfaz compilada, el mismo servidor la entrega sin código pero la API sigue protegida y acepta su propio origen', async (t) => {
  const directory = await temp(t);
  const dist = path.join(directory, 'dist');
  await mkdir(path.join(dist, 'assets'), { recursive: true });
  await writeFile(path.join(dist, 'index.html'), '<!doctype html><title>Hub</title><div id="root"></div>');
  await writeFile(path.join(dist, 'assets', 'app.js'), 'console.log("ui")');
  const store = new DocumentStore(path.join(directory, 'documents'));
  await store.initialize();
  const activityStore = new ActivityStore(directory);
  await activityStore.initialize();
  const audit = new AuditLog(directory, { actor: () => ({ user: 'prueba', host: 'equipo' }) });
  await audit.initialize();
  const checkpoints = new CheckpointStore(path.join(directory, 'checkpoints'));
  await checkpoints.initialize();
  const token = 'codigo-de-acceso-de-prueba-0123456789';
  const app = createApp({ store, activityStore, audit, checkpoints, accessToken: token, reportDirectory: path.join(directory, 'reports'),
    staticDirectory: dist, allowedOrigins: ['http://127.0.0.1:4310'] });
  const server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /<title>Hub<\/title>/);
  assert.match(await (await fetch(`${base}/assets/app.js`)).text(), /ui/);
  assert.match(await (await fetch(`${base}/vista/desconocida`)).text(), /<title>Hub<\/title>/, 'las rutas de la interfaz vuelven al index');
  assert.equal((await fetch(`${base}/api/documents`)).status, 401, 'la API exige el código');
  assert.equal((await fetch(`${base}/api/documents`, { headers: { Authorization: `Bearer ${token}`, Origin: 'http://127.0.0.1:4310' } })).status, 200);
  assert.equal((await fetch(`${base}/api/documents`, { headers: { Authorization: `Bearer ${token}`, Origin: 'http://evil.test' } })).status, 403);
});
