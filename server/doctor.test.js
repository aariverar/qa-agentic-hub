import assert from 'node:assert/strict';
import test from 'node:test';
import { atLeast, collectChecks, findPython, formatChecks, parseVersion } from './doctor.js';

test('parseVersion y atLeast comparan versiones numéricas', () => {
  assert.deepEqual(parseVersion('Python 3.12.3'), [3, 12, 3]);
  assert.deepEqual(parseVersion('v24.1.0'), [24, 1, 0]);
  assert.equal(parseVersion('sin versión'), null);
  assert.ok(atLeast([3, 12, 3], [3, 10, 0]));
  assert.ok(atLeast([20, 0, 0], [20, 0, 0]));
  assert.ok(!atLeast([3, 9, 18], [3, 10, 0]));
  assert.ok(!atLeast(null, [1, 0, 0]));
});

test('findPython usa el primer intérprete que responde', async () => {
  const calls = [];
  const exec = async (command, args) => {
    calls.push(command);
    if (command === 'python3' || command === 'py') throw new Error('no existe');
    return { stdout: 'Python 3.11.4\n', stderr: '' };
  };
  const found = await findPython(exec);
  assert.deepEqual(found.version, [3, 11, 4]);
  assert.equal(found.command, 'python');
  assert.ok(calls.length >= 2);
  assert.equal(await findPython(async () => { throw new Error('nada'); }), null);
});

test('collectChecks avisa del framework ausente sin tratarlo como error bloqueante', async () => {
  const exec = async () => ({ stdout: 'Python 3.12.1 git version 2.45.0', stderr: '' });
  const config = { frameworkDirectory: 'Z:\\no-existe\\framework', dataDirectory: process.env.TEMP || '.', port: 4310 };
  const checks = await collectChecks({ root: process.cwd(), config, exec, ports: false });
  const framework = checks.find((check) => check.name === 'Framework de automatización');
  assert.equal(framework.status, 'warn');
  assert.ok(!checks.some((check) => check.name.startsWith('Entorno Python')));
  assert.match(formatChecks(checks), /QA_HUB_FRAMEWORK_DIR/);
});
