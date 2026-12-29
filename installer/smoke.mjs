// Comprueba que una instalación (o build/stage) funciona SIN nada del equipo de desarrollo: ni Node, Python, Git ni variables.
//   node installer/smoke.mjs [carpeta-del-hub]      (por defecto build/stage)
import { execFile, spawn } from 'node:child_process';
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const home = path.resolve(process.argv[2] || path.join(root, 'build', 'stage'));
const system = process.env.SystemRoot || 'C:\\Windows';
const port = 4390 + Math.floor(Math.random() * 90);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ` — ${detail}` : ''}`); };
const exists = (file) => access(file).then(() => true, () => false);

// Entorno mínimo de Windows: sin PATH de desarrollo, sin variables del hub y sin PYTHONPATH.
const dataDirectory = await mkdtemp(path.join(os.tmpdir(), 'hub-smoke-'));
const cleanEnv = {
  SystemRoot: system, windir: system, COMSPEC: path.join(system, 'System32', 'cmd.exe'), PATH: `${path.join(system, 'System32')};${system}`,
  TEMP: os.tmpdir(), TMP: os.tmpdir(), USERPROFILE: os.homedir(), LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA,
  HOMEDRIVE: process.env.HOMEDRIVE, HOMEPATH: process.env.HOMEPATH,
  QA_HUB_HOME: home, QA_HUB_DATA_DIR: dataDirectory, QA_HUB_PORT: String(port), QA_HUB_NO_BROWSER: '1',
};

const node = path.join(home, 'runtime', 'node', 'node.exe');
const python = path.join(home, 'runtime', 'python', 'python.exe');
const run = (file, args, options = {}) => new Promise((resolve) => {
  execFile(file, args, { env: { ...cleanEnv, PYTHONNOUSERSITE: '1', PLAYWRIGHT_BROWSERS_PATH: path.join(home, 'runtime', 'browsers') }, timeout: 120000, windowsHide: true, maxBuffer: 20e6, ...options },
    (error, stdout, stderr) => resolve({ ok: !error, stdout: String(stdout), stderr: String(stderr), error }));
});

let server;
try {
  check('Node incluido', await exists(node));
  check('Python incluido', await exists(python));
  check('No hay un entorno virtual del equipo de desarrollo', !(await exists(path.join(home, 'framework-seed', 'WEB', '.venv'))));

  const version = await run(python, ['-s', '-c', 'import sys; print(sys.version.split()[0], sys.prefix)']);
  check('Python arranca sin Python instalado en el equipo', version.ok, version.stdout.trim());
  const modules = await run(python, ['-s', '-c', 'import behave, playwright, openpyxl, docx, docxtpl, PIL, psutil, sqlalchemy, pyodbc, jinja2, win32com.client; print("ok")']);
  check('Librerías del framework (con -s: ignora las del usuario)', modules.ok && /ok/.test(modules.stdout), modules.ok ? '' : modules.stderr.trim().split('\n').at(-1));

  const driver = path.join(home, 'runtime', 'python', 'Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs');
  const browser = await run(node, ['--input-type=module', '-e',
    `import { chromium } from ${JSON.stringify(pathToFileURL(driver).href)};
     const b = await chromium.launch({ headless: true }); const p = await b.newPage();
     await p.setContent('<title>listo</title>'); console.log(await p.title()); await b.close();`]);
  check('Chromium incluido abre una página (Playwright desde Node)', browser.ok && /listo/.test(browser.stdout), browser.ok ? '' : browser.stderr.trim().split('\n').at(-1));

  server = spawn(node, [path.join(home, 'app', 'server', 'index.js')], { env: cleanEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  server.stdout.on('data', (chunk) => { output += chunk; });
  server.stderr.on('data', (chunk) => { output += chunk; });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60 && !output.includes('Servidor de agentes disponible'); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 500));
  check('El servidor arranca con el Node incluido', output.includes('Servidor de agentes disponible'), output.includes('Servidor') ? '' : output.trim().split('\n').at(-1));

  const page = await fetch(`${base}/`);
  check('Entrega la interfaz compilada', page.status === 200 && /<div id="root">/.test(await page.text()));
  const asset = /assets\/[^"']+\.js/.exec(await (await fetch(`${base}/`)).text())?.[0];
  check('Entrega los archivos de la interfaz', Boolean(asset) && (await fetch(`${base}/${asset}`)).status === 200);
  check('La API exige el código de acceso', (await fetch(`${base}/api/documents`)).status === 401);
  const code = (await readFile(path.join(dataDirectory, 'access-code.txt'), 'utf8')).trim();
  const headers = { Authorization: `Bearer ${code}`, Origin: base };
  check('Con el código guardado entra como propietario', (await fetch(`${base}/api/documents`, { headers })).status === 200);
  check('El framework se preparó en la carpeta de datos', await exists(path.join(dataDirectory, 'framework', 'WEB', 'src', 'test')));
  check('Las skills incluidas están disponibles', (await readdir(path.join(home, 'app', 'skills'))).length > 0);

  const scenarios = await fetch(`${base}/api/framework/web/scenarios`, { headers });
  const body = await scenarios.json().catch(() => ({}));
  check('El hub lista los escenarios del framework con el Python incluido', scenarios.status === 200 && Array.isArray(body.scenarios ?? body), scenarios.status === 200 ? '' : JSON.stringify(body).slice(0, 160));

  const behave = await run(python, ['-s', '-m', 'behave', '--dry-run', '--no-summary', '-f', 'null'], { cwd: path.join(dataDirectory, 'framework', 'WEB') });
  check('Behave carga features y steps del framework', behave.ok, behave.ok ? '' : (behave.stderr || behave.stdout).trim().split('\n').slice(-2).join(' | '));
} finally {
  if (server) server.kill();
  await new Promise((resolve) => setTimeout(resolve, 600));
  await rm(dataDirectory, { recursive: true, force: true }).catch(() => {});
}
const failed = results.filter((item) => !item.ok).length;
console.log(`\n${failed ? `✖ ${failed} comprobación(es) fallaron` : '✔ Todo correcto'} (${results.length} comprobaciones)`);
process.exitCode = failed ? 1 : 0;
