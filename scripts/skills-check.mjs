import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentDefinitions } from '../server/agentRuntime.js';
import { parseSkill } from '../server/skills.js';

// Compara las skills incluidas en el hub (skills/) con las publicadas en el repositorio de cada agente.
// Uso: npm run skills:check   (sale con código 1 si hay diferencias o faltan archivos)
const bundled = fileURLToPath(new URL('../skills', import.meta.url));
const ref = process.env.QA_HUB_SKILLS_REF || 'main';
let problems = 0;
const seen = new Set();

for (const definition of Object.values(agentDefinitions)) {
  for (const source of definition.skills?.sources ?? []) {
    for (const name of source.names) {
      const key = `${source.repo}/${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const local = await readFile(path.join(bundled, source.key, name, 'SKILL.md'), 'utf8');
      const meta = parseSkill(local, name);
      const url = `https://raw.githubusercontent.com/${source.repo}/${ref}/.github/skills/${name}/SKILL.md`;
      let state;
      try {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
        state = !response.ok ? `FALTA en el repositorio (HTTP ${response.status})`
          : parseSkill(await response.text(), name).sha256 === meta.sha256 ? 'igual' : 'DIFERENTE al del hub';
      } catch (error) {
        state = `sin comprobar (${error.message})`;
      }
      if (state !== 'igual') problems += 1;
      console.log(`${state === 'igual' ? 'OK ' : '!! '} ${key}@${meta.version}: ${state}`);
    }
  }
}
console.log(problems ? `\n${problems} skill(s) por sincronizar.` : `\nLas ${seen.size} skills coinciden con sus repositorios.`);
process.exit(problems ? 1 : 0);
