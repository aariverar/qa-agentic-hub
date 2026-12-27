import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { access, copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile, resolveConfig } from '../server/config.js';
import { atLeast, findPython } from '../server/doctor.js';
import { venvDirectory, venvPython } from '../server/paths.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const skipFramework = process.argv.includes('--skip-framework');
const exists = (file) => access(file).then(() => true, () => false);

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', shell: false, ...options });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} terminó con código ${code}`))));
  });
}

// Crea .env desde .env.example con un código de acceso propio de este equipo (no se versiona).
async function prepareEnv() {
  const target = path.join(root, '.env');
  if (await exists(target)) {
    console.log('• .env ya existe; no se modifica.');
    return;
  }
  await copyFile(path.join(root, '.env.example'), target);
  const text = await readFile(target, 'utf8');
  const code = randomBytes(24).toString('base64url');
  await writeFile(target, text.replace(/^QA_HUB_ACCESS_CODE=.*$/m, `QA_HUB_ACCESS_CODE=${code}`));
  console.log('• .env creado con un código de acceso fijo para este equipo.');
  console.log(`• Tu código de acceso (también está en .env): ${code}`);
}

async function prepareFramework(framework) {
  if (!(await exists(path.join(framework, 'WEB')))) {
    console.log(`• No se encontró el framework en ${framework}. Cópialo o define QA_HUB_FRAMEWORK_DIR en .env y vuelve a ejecutar «npm run setup».`);
    return;
  }
  const python = await findPython();
  if (!python || !atLeast(python.version, [3, 10, 0])) throw new Error('Se necesita Python 3.10 o superior en el PATH.');
  const web = path.join(framework, 'WEB');
  if (!(await exists(venvPython(framework)))) {
    console.log('• Creando WEB/.venv…');
    await run(python.command, [...python.args, '-m', 'venv', venvDirectory(framework)]);
  }
  const interpreter = venvPython(framework);
  console.log('• Instalando los requirements del framework (puede tardar)…');
  await run(interpreter, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', path.join(web, 'requirements.txt')]);
  console.log('• Instalando Chromium de Playwright…');
  await run(interpreter, ['-m', 'playwright', 'install', 'chromium']);
}

await prepareEnv();
loadEnvFile(path.join(root, '.env'));
const config = resolveConfig(process.env, root);
if (skipFramework) console.log('• Framework omitido (--skip-framework).');
else await prepareFramework(config.frameworkDirectory);
console.log('\nComprobando el entorno…\n');
await run(process.execPath, [path.join(root, 'scripts', 'doctor.mjs')]);
