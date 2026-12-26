import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { can, capabilities, roles, routeRule, seesAllProjects } from './permissions.js';

test('todas las rutas del servidor tienen una regla de permiso (las que no, se deniegan)', async () => {
  const directory = new URL('./routes/', import.meta.url);
  const missing = [];
  let count = 0;
  for (const file of await readdir(directory)) {
    if (!file.endsWith('.js') || file.endsWith('.test.js')) continue;
    const source = await readFile(new URL(file, directory), 'utf8');
    for (const [, method, route] of source.matchAll(/app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
      count += 1;
      const sample = route.replace(/:[A-Za-z]+/g, 'x');
      if (!routeRule(method.toUpperCase(), sample)) missing.push(`${method.toUpperCase()} ${route}`);
    }
  }
  assert.ok(count > 50, 'se encontraron las rutas');
  assert.deepEqual(missing, []);
});

test('los roles solo usan permisos que existen y respetan la separación de funciones', () => {
  for (const role of Object.values(roles)) assert.ok(role.capabilities.every((capability) => capability in capabilities));
  const manager = { role: 'manager' };
  assert.ok(can(manager, 'review:decide') && can(manager, 'audit:read'));
  assert.ok(!can(manager, 'analyst:run') && !can(manager, 'designer:run') && !can(manager, 'automation:apply'), 'quien gobierna no genera ni aplica');
  assert.ok(!can({ role: 'qa' }, 'review:decide'), 'quien diseña no aprueba');
  assert.ok(!can({ role: 'automation' }, 'review:decide') && can({ role: 'automation' }, 'automation:apply'));
  assert.deepEqual(roles.reader.capabilities, ['read']);
  assert.ok(Object.keys(capabilities).every((capability) => can({ role: 'admin' }, capability)));
  assert.ok(!can({ role: 'inventado' }, 'read') && !can(null, 'read'));
  assert.ok(seesAllProjects({ role: 'admin' }) && seesAllProjects({ role: 'manager' }) && !seesAllProjects({ role: 'qa' }));
});

test('extrae los parámetros y distingue las rutas públicas', () => {
  assert.equal(routeRule('GET', '/api/auth/config').public, true);
  assert.deepEqual(routeRule('PATCH', '/api/executions/abc/review').params, { id: 'abc' });
  assert.equal(routeRule('PATCH', '/api/executions/abc/review').by, 'run');
  assert.equal(routeRule('GET', '/api/executor/web/runs/r1/evidence/f1').params.runId, 'r1');
  assert.equal(routeRule('PUT', '/api/admin/lo-que-sea').cap, 'users:manage');
  assert.equal(routeRule('GET', '/api/ruta-inexistente'), null);
  assert.equal(routeRule('DELETE', '/api/analyst'), null, 'un método sin regla se deniega');
});
