import { execFile } from 'node:child_process';
import { access, mkdir, readdir, writeFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { playwrightDriver, venvPython } from './paths.js';

const run = promisify(execFile);
const exists = (file) => access(file).then(() => true, () => false);

export function parseVersion(text) {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text));
  return match ? [Number(match[1]), Number(match[2]), Number(match[3] || 0)] : null;
}

export function atLeast(version, minimum) {
  if (!version) return false;
  for (let index = 0; index < minimum.length; index += 1) {
    if (version[index] > minimum[index]) return true;
    if (version[index] < minimum[index]) return false;
  }
  return true;
}

export async function findPython(exec = run) {
  const candidates = process.platform === 'win32' ? [['py', ['-3']], ['python', []]] : [['python3', []], ['python', []]];
  for (const [command, args] of candidates) {
    try {
      const { stdout, stderr } = await exec(command, [...args, '--version'], { timeout: 10000 });
      const version = parseVersion(`${stdout} ${stderr}`);
      if (version) return { command, args, version };
    } catch { /* se prueba el siguiente candidato */ }
  }
  return null;
}

function portFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

async function chromiumInstalled(env = process.env) {
  const bases = [];
  if (env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0') bases.push(env.PLAYWRIGHT_BROWSERS_PATH);
  if (process.platform === 'win32') bases.push(path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright'));
  else if (process.platform === 'darwin') bases.push(path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'));
  else bases.push(path.join(os.homedir(), '.cache', 'ms-playwright'));
  for (const base of bases) {
    try {
      if ((await readdir(base)).some((name) => /^chromium-\d+/.test(name))) return true;
    } catch { /* la carpeta puede no existir */ }
  }
  return false;
}

// Cada comprobación devuelve { name, status: 'ok' | 'warn' | 'fail', detail, fix }.
export async function collectChecks({ root, config, env = process.env, exec = run, ports = true }) {
  const checks = [];
  const add = (name, status, detail, fix = '') => checks.push({ name, status, detail, fix });

  const node = parseVersion(process.version);
  add('Node.js', atLeast(node, [20, 0, 0]) ? 'ok' : 'fail', process.version, 'Instala Node.js 20 o superior (nodejs.org).');

  try {
    const { stdout } = await exec('git', ['--version'], { timeout: 10000 });
    add('Git', 'ok', stdout.trim());
  } catch {
    add('Git', 'fail', 'no se encontró', 'Instala Git (git-scm.com).');
  }

  const python = await findPython(exec);
  if (!python) add('Python', 'fail', 'no se encontró', 'Instala Python 3.10 o superior (python.org) y marca «Add to PATH».');
  else add('Python', atLeast(python.version, [3, 10, 0]) ? 'ok' : 'fail', python.version.join('.'), 'El framework necesita Python 3.10 o superior.');

  add('.env', await exists(path.join(root, '.env')) ? 'ok' : 'warn', await exists(path.join(root, '.env')) ? 'presente' : 'no existe',
    'Ejecuta «npm run setup» (copia .env.example y genera un código de acceso fijo).');

  const framework = config.frameworkDirectory;
  const hasFramework = await exists(path.join(framework, 'WEB'));
  add('Framework de automatización', hasFramework ? 'ok' : 'warn', framework,
    'Copia o clona el framework junto al hub, o apunta QA_HUB_FRAMEWORK_DIR a su carpeta. Sin él, Automation Engineer y Test Executor no funcionan.');

  if (hasFramework) {
    const hasPython = await exists(venvPython(framework));
    add('Entorno Python del framework (WEB/.venv)', hasPython ? 'ok' : 'warn', hasPython ? 'listo' : 'sin crear', 'Ejecuta «npm run setup».');
    const hasDriver = await exists(playwrightDriver(framework));
    add('Playwright en WEB/.venv', hasDriver ? 'ok' : 'warn', hasDriver ? 'instalado' : 'no instalado',
      'Ejecuta «npm run setup» (instala los requirements del framework).');
    const hasChromium = await chromiumInstalled(env);
    add('Chromium de Playwright', hasChromium ? 'ok' : 'warn', hasChromium ? 'instalado' : 'no encontrado',
      'Ejecuta «npm run setup» o «WEB/.venv python -m playwright install chromium».');
  }

  try {
    await mkdir(config.dataDirectory, { recursive: true });
    const probe = path.join(config.dataDirectory, '.doctor');
    await writeFile(probe, 'ok');
    await rm(probe, { force: true });
    add('Carpeta de datos', 'ok', config.dataDirectory);
  } catch (error) {
    add('Carpeta de datos', 'fail', `${config.dataDirectory}: ${error.code || error.message}`, 'Define QA_HUB_DATA_DIR con una carpeta donde puedas escribir.');
  }

  if (ports) {
    const apiFree = await portFree(config.port);
    add(`Puerto ${config.port} (servidor)`, apiFree ? 'ok' : 'warn', apiFree ? 'libre' : 'en uso (¿ya está corriendo el hub?)', 'Cambia QA_HUB_PORT o cierra el proceso que lo usa.');
    const webFree = await portFree(5173);
    add('Puerto 5173 (interfaz)', webFree ? 'ok' : 'warn', webFree ? 'libre' : 'en uso (¿ya está corriendo el hub?)', 'Cierra el proceso que usa el puerto 5173.');
  }
  return checks;
}

export function formatChecks(checks) {
  const icons = { ok: '✔', warn: '!', fail: '✖' };
  return checks.map((check) => `${icons[check.status]} ${check.name}: ${check.detail}${check.status !== 'ok' && check.fix ? `\n    → ${check.fix}` : ''}`).join('\n');
}
