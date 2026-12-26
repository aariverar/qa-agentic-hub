import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AgentRuntime, agentDefinitions, describeAgent } from './agentRuntime.js';
import { SkillStore, parseSkill } from './skills.js';

const bundled = fileURLToPath(new URL('../skills', import.meta.url));
const skill = (name, extra = '') => `---\nname: ${name}\ndescription: Descripción suficientemente larga para la skill ${name}.\nversion: 1.2.0\n${extra}---\n# ${name}\nContenido de la skill.\n`;

async function temp(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'skills-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('todas las skills incluidas en el hub existen, son válidas y coinciden con las definiciones de los agentes', async () => {
  const seen = new Set();
  for (const definition of Object.values(agentDefinitions)) {
    for (const source of definition.skills?.sources ?? []) {
      for (const name of source.names) {
        const text = await readFile(path.join(bundled, source.key, name, 'SKILL.md'), 'utf8');
        const meta = parseSkill(text, name);
        assert.match(meta.version, /^\d+\.\d+\.\d+$/, `${name} necesita una versión`);
        seen.add(`${source.key}/${name}`);
      }
    }
  }
  assert.equal(seen.size, 21);
  const published = (await readdir(bundled, { recursive: true })).filter((file) => file.endsWith('SKILL.md')).length;
  assert.equal(published, seen.size, 'no sobra ni falta ninguna skill (Defect Analyst reutiliza las de Test Executor)');
});

test('rechaza skills inválidas: nombre distinto, herramientas autoaprobadas, descripción corta o contenido vacío', () => {
  assert.equal(parseSkill(skill('buena-skill'), 'buena-skill').version, '1.2.0');
  assert.throws(() => parseSkill(skill('otra'), 'buena-skill'), /no coincide/);
  assert.throws(() => parseSkill(skill('buena-skill', 'allowed-tools: shell\n'), 'buena-skill'), /allowed-tools/);
  assert.throws(() => parseSkill('---\nname: buena-skill\ndescription: corta\n---\ncuerpo', 'buena-skill'), /descripción/);
  assert.throws(() => parseSkill('---\nname: buena-skill\ndescription: Descripción suficientemente larga aquí.\n---\n', 'buena-skill'), /contenido/);
  assert.throws(() => parseSkill('x'.repeat(30000), 'buena-skill'), /supera/);
  assert.throws(() => parseSkill('---\nname: Mala_Skill\ndescription: Descripción suficientemente larga aquí.\n---\ncuerpo', 'Mala_Skill'), /no es válido/);
});

test('descarga de GitHub, cae a la copia guardada y luego a la incluida, y suma las skills locales sin pisar las del repositorio', async (t) => {
  const root = await temp(t);
  const definition = agentDefinitions.designer;
  const urls = [];
  let online = true;
  const fetcher = async (url) => {
    urls.push(url);
    if (!online) throw new Error('sin red');
    const name = url.split('/skills/')[1].split('/')[0];
    return { ok: true, text: async () => skill(name).replace('1.2.0', '9.9.9') };
  };
  const local = path.join(root, 'local');
  await mkdir(path.join(local, 'designer', 'estilo-del-cliente'), { recursive: true });
  await writeFile(path.join(local, 'designer', 'estilo-del-cliente', 'SKILL.md'), skill('estilo-del-cliente'));
  await mkdir(path.join(local, 'designer', 'traceability-matrix'), { recursive: true });
  await writeFile(path.join(local, 'designer', 'traceability-matrix', 'SKILL.md'), skill('traceability-matrix'));
  await mkdir(path.join(local, 'designer', 'rota'), { recursive: true });
  await writeFile(path.join(local, 'designer', 'rota', 'SKILL.md'), 'sin frontmatter');
  const store = new SkillStore({ directory: path.join(root, 'cache'), bundledDirectory: bundled, localDirectory: local, fetcher, ttlMs: 0 });

  const first = await store.resolve(definition);
  assert.match(urls[0], /raw\.githubusercontent\.com\/aariverar\/agente-test-designer\/main\/\.github\/skills\/.+\/SKILL\.md$/);
  assert.deepEqual(first.skills.map((item) => [item.name, item.source]), [
    ['case-writing-quality', 'remote'], ['estilo-del-cliente', 'local'], ['test-design-techniques', 'remote'], ['traceability-matrix', 'remote'],
  ]);
  assert.equal(first.skills[0].version, '9.9.9');
  assert.equal(first.warnings.length, 2, 'avisa de la local repetida y de la local inválida');
  assert.deepEqual((await readdir(first.directory)).sort(), ['case-writing-quality', 'estilo-del-cliente', 'test-design-techniques', 'traceability-matrix']);

  online = false;
  const offline = await store.resolve(definition);
  assert.deepEqual(new Set(offline.skills.filter((item) => item.source !== 'local').map((item) => item.source)), new Set(['cache']));
  assert.equal(offline.skills.find((item) => item.name === 'test-design-techniques').version, '9.9.9');
  assert.match(offline.warnings.join(' '), /copia guardada/);

  const fresh = new SkillStore({ directory: path.join(root, 'otra-cache'), bundledDirectory: bundled, fetcher, ttlMs: 0 });
  const fallback = await fresh.resolve(definition);
  assert.deepEqual(new Set(fallback.skills.map((item) => item.source)), new Set(['bundled']));
  assert.notEqual(fallback.fingerprint, first.fingerprint);
});

test('el modo bundled no consulta la red, reutiliza el resultado durante el TTL y ignora a los agentes sin skills', async (t) => {
  const root = await temp(t);
  let calls = 0;
  const store = new SkillStore({ directory: path.join(root, 'cache'), bundledDirectory: bundled, mode: 'bundled', fetcher: async () => { calls += 1; throw new Error('no debe llamarse'); } });
  const [a, b] = await Promise.all([store.resolve(agentDefinitions.analyst), store.resolve(agentDefinitions.analyst)]);
  assert.equal(a, b);
  assert.equal(calls, 0);
  assert.deepEqual(a.skills.map((item) => item.name), ['acceptance-criteria', 'gap-detection', 'requirements-extraction', 'risk-assessment']);
  assert.equal(await store.resolve({ id: 'x' }), null);
});

test('el motor entrega a Copilot solo la herramienta «skill» y la carpeta de skills, y registra cuáles se usaron', async (t) => {
  const root = await temp(t);
  const seen = [];
  const store = new SkillStore({ directory: path.join(root, 'cache'), bundledDirectory: bundled, mode: 'bundled' });
  const runtime = new AgentRuntime({
    skills: store,
    runner: async (profile, instructions, input, options) => { seen.push({ instructions, options }); options.onSkill('risk-assessment'); return 'ok'; },
  });
  const task = runtime.begin('analyst', '00000000-0000-4000-8000-000000000001');
  await runtime.resolveSkills(task);
  await task.run('perfil', 'instrucciones', {});
  assert.deepEqual(seen[0].options.tools, ['skill']);
  assert.equal(seen[0].options.skills.directories[0], task.skillSet.directory);
  assert.match(seen[0].instructions, /SKILLS DISPONIBLES.*requirements-extraction/s);
  assert.match(seen[0].instructions, /el formato de salida JSON .* prevalecen/s);
  assert.deepEqual(task.snapshot().skillsInvoked, ['risk-assessment']);
  assert.equal(task.snapshot().skills.length, 4);

  const executor = runtime.begin('executor', '00000000-0000-4000-8000-000000000002');
  assert.equal(await runtime.resolveSkills(executor), null, 'el executor no usa Copilot, no carga skills');
  const plain = new AgentRuntime({ runner: async (...args) => { seen.push(args[3]); return 'ok'; } });
  await plain.begin('analyst', '00000000-0000-4000-8000-000000000003').run('p', 'i', {});
  assert.deepEqual(seen.at(-1).tools, [], 'sin skills no se habilita ninguna herramienta');
  assert.ok(!('skills' in seen.at(-1)));
});

test('el catálogo lista las skills de cada agente y sus repositorios', () => {
  const analyst = describeAgent(agentDefinitions.analyst);
  assert.deepEqual(analyst.skillRepositories, ['aariverar/agente-qa-analist']);
  assert.equal(analyst.skills.length, 4);
  const defect = describeAgent(agentDefinitions.defect);
  assert.deepEqual(defect.skillRepositories, ['aariverar/agente-defect-analyst', 'aariverar/agente-test-executor']);
  assert.equal(defect.skills.includes('behave-output-triage'), true);
});
