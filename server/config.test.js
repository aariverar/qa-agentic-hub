import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadEnvFile, parseEnv, resolveConfig } from './config.js';
import { defaultDataDirectory, playwrightDriver, venvPython } from './paths.js';

test('parseEnv lee claves, comillas y comentarios sin ejecutar nada', () => {
  const values = parseEnv('# nota\nA=1\nexport B="dos palabras"\nC=\'x\'\nD=valor # comentario\nmal linea\n\nE=');
  assert.deepEqual(values, { A: '1', B: 'dos palabras', C: 'x', D: 'valor', E: '' });
});

test('loadEnvFile no pisa variables del entorno y tolera que falte el archivo', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'office-env-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, '.env');
  await writeFile(file, 'QA_HUB_PORT=5000\nQA_HUB_ACCESS_CODE=desde-archivo\nVACIA=\n');
  const env = { QA_HUB_PORT: '4999' };
  loadEnvFile(file, env);
  assert.equal(env.QA_HUB_PORT, '4999');
  assert.equal(env.QA_HUB_ACCESS_CODE, 'desde-archivo');
  assert.ok(!('VACIA' in env));
  assert.deepEqual(loadEnvFile(path.join(directory, 'no-existe.env'), {}), {});
});

test('resolveConfig usa valores por defecto, acepta el alias antiguo y rechaza puertos inválidos', () => {
  const base = resolveConfig({ LOCALAPPDATA: 'C:\\datos' }, 'C:\\repo');
  assert.equal(base.port, 4310);
  assert.equal(base.accessToken, '');
  assert.equal(base.frameworkDirectory, path.resolve('C:\\repo', 'framework-automation-als-main'));
  assert.equal(resolveConfig({ OFFICE_ACCESS_TOKEN: 'viejo' }).accessToken, 'viejo');
  assert.equal(resolveConfig({ OFFICE_ACCESS_TOKEN: 'viejo', QA_HUB_ACCESS_CODE: 'nuevo' }).accessToken, 'nuevo');
  assert.equal(resolveConfig({ QA_HUB_FRAMEWORK_DIR: 'C:\\otro\\framework' }, 'C:\\repo').frameworkDirectory, path.resolve('C:\\otro\\framework'));
  assert.throws(() => resolveConfig({ QA_HUB_PORT: 'abc' }), /QA_HUB_PORT/);
  assert.throws(() => resolveConfig({ QA_HUB_PORT: '70000' }), /QA_HUB_PORT/);
});

test('las rutas del intérprete y de los datos dependen del sistema operativo', () => {
  const root = path.join('repo', 'framework');
  assert.equal(venvPython(root, 'win32'), path.join(root, 'WEB', '.venv', 'Scripts', 'python.exe'));
  assert.equal(venvPython(root, 'linux'), path.join(root, 'WEB', '.venv', 'bin', 'python'));
  assert.ok(playwrightDriver(root, 'win32').endsWith(path.join('Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs')));
  assert.ok(playwrightDriver(root, 'linux').includes(path.join('.venv', 'lib')));
  const home = path.join('home', 'ana');
  assert.equal(defaultDataDirectory({ LOCALAPPDATA: 'L' }, 'win32', home), path.join('L', 'Oficina3D'));
  assert.equal(defaultDataDirectory({}, 'darwin', home), path.join(home, 'Library', 'Application Support', 'Oficina3D'));
  assert.equal(defaultDataDirectory({}, 'linux', home), path.join(home, '.local', 'share', 'Oficina3D'));
  assert.equal(defaultDataDirectory({ QA_HUB_DATA_DIR: 'datos' }, 'win32', home), path.resolve('datos'));
});
