// Genera el instalador de Windows de TSOFT QA Agentic Hub: node installer/build.mjs  (npm run package)
//   --skip-installer   solo prepara la carpeta build/stage (sin compilar el instalador)
//   --no-minify        copia el código del servidor sin minificar (para depurar el empaquetado)
//   --rebuild-runtime  vuelve a crear Python y Chromium aunque ya estén preparados
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const buildDir = path.join(root, 'build');
const stage = path.join(buildDir, 'stage');
const cache = path.join(buildDir, 'cache');
const output = path.join(buildDir, 'out');
const args = new Set(process.argv.slice(2));
const pythonVersion = '3.12.10';
const bom = '\uFEFF';
const frameworkDirectory = path.resolve(root, process.env.QA_HUB_FRAMEWORK_DIR || 'framework-automation-als-main');

const log = (message) => console.log(`\n▶ ${message}`);
const exists = (file) => stat(file).then(() => true, () => false);

function run(command, commandArgs, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { stdio: 'inherit', shell: false, windowsHide: true, ...options });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} ${commandArgs.slice(0, 3).join(' ')} terminó con código ${code}`))));
  });
}

async function capture(command, commandArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { shell: false, windowsHide: true });
    let text = '';
    child.stdout.on('data', (chunk) => { text += chunk; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(text) : reject(new Error(`${command} terminó con código ${code}`))));
  });
}

async function download(url, file) {
  if (await exists(file)) return;
  await mkdir(path.dirname(file), { recursive: true });
  console.log(`  descargando ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`No se pudo descargar ${url} (HTTP ${response.status}).`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(`${file}.part`));
  await rename(`${file}.part`, file);
}

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(full);
  }
  return files;
}

// Servidor: se minifica cada archivo (sin agruparlos) para que nadie lea el código tal como se escribió.
async function packServer(target) {
  for (const folder of ['server', 'shared']) {
    const files = (await walk(path.join(root, folder))).filter((file) => !/\.test\.js$/.test(file));
    for (const file of files) {
      const destination = path.join(target, path.relative(root, file));
      await mkdir(path.dirname(destination), { recursive: true });
      if (!file.endsWith('.js') || args.has('--no-minify')) {
        await cp(file, destination);
        continue;
      }
      const { code } = await transform(await readFile(file, 'utf8'), { loader: 'js', format: 'esm', target: 'node20', minify: true, legalComments: 'none' });
      await writeFile(destination, code);
    }
  }
}

async function packDependencies(target) {
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  await cp(path.join(root, 'package.json'), path.join(target, 'package.json'));
  await cp(path.join(root, 'package-lock.json'), path.join(target, 'package-lock.json'));
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  await run(npm, ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: target, shell: process.platform === 'win32' });
  // Lo que se instala solo necesita arrancar: sin scripts de desarrollo ni dependencias de compilación.
  await writeFile(path.join(target, 'package.json'), JSON.stringify({ name: manifest.name, version: manifest.version, private: true, type: 'module', dependencies: manifest.dependencies }, null, 2));
  await rm(path.join(target, 'package-lock.json'), { force: true });
  return manifest.version;
}

async function frameworkFiles() {
  // Solo lo versionado: sin .venv, reportes, evidencias ni capturas de ejecuciones anteriores.
  const relative = path.relative(root, frameworkDirectory).replaceAll('\\', '/');
  try {
    const listed = (await capture('git', ['-C', root, 'ls-files', '-z', '--', relative])).split('\0').filter(Boolean);
    if (listed.length) return listed.map((file) => path.join(root, file));
  } catch { /* sin git: se recorre la carpeta */ }
  const ignored = /[\\/](\.venv|__pycache__|reports|Evidencias|screenshots|allure-results|allure-report)[\\/]/;
  return (await walk(frameworkDirectory)).filter((file) => !ignored.test(file));
}

async function packFramework(target) {
  const files = await frameworkFiles();
  for (const file of files) {
    const destination = path.join(target, path.relative(frameworkDirectory, file));
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(file, destination);
  }
  return files.length;
}

// Python completo y portable (paquete NuGet oficial) con las dependencias del framework y Chromium de Playwright.
async function packRuntime(runtime) {
  const requirements = path.join(frameworkDirectory, 'WEB', 'requirements.txt');
  const fingerprint = createHash('sha256').update(await readFile(requirements)).update(pythonVersion).digest('hex');
  const marker = path.join(runtime, 'runtime.json');
  if (!args.has('--rebuild-runtime') && await exists(marker) && JSON.parse(await readFile(marker, 'utf8')).fingerprint === fingerprint) {
    console.log('  Python y Chromium ya están preparados (usa --rebuild-runtime para rehacerlos).');
    return;
  }
  await rm(runtime, { recursive: true, force: true });
  const nupkg = path.join(cache, `python-${pythonVersion}.nupkg`);
  await download(`https://www.nuget.org/api/v2/package/python/${pythonVersion}`, nupkg);
  const unpacked = path.join(cache, `python-${pythonVersion}`);
  await rm(unpacked, { recursive: true, force: true });
  await mkdir(unpacked, { recursive: true });
  await run('tar', ['-xf', nupkg, '-C', unpacked]);
  await mkdir(runtime, { recursive: true });
  const python = path.join(runtime, 'python');
  await cp(path.join(unpacked, 'tools'), python, { recursive: true });
  const interpreter = path.join(python, 'python.exe');
  log('Instalando las dependencias de Python del framework');
  // PYTHONNOUSERSITE: sin esto pip daría por instaladas las librerías de esta computadora (site-packages del usuario) y el
  // Python incluido dependería de ellas.
  const isolated = { ...process.env, PYTHONNOUSERSITE: '1' };
  await run(interpreter, ['-m', 'pip', 'install', '--no-warn-script-location', '--disable-pip-version-check', '--no-cache-dir', '-r', requirements], { env: isolated });
  log('Descargando Chromium de Playwright');
  await run(interpreter, ['-m', 'playwright', 'install', 'chromium'], { env: { ...isolated, PLAYWRIGHT_BROWSERS_PATH: path.join(runtime, 'browsers') } });
  await writeFile(marker, JSON.stringify({ fingerprint, python: pythonVersion }));
}

async function findCompiler() {
  const candidates = [process.env.ISCC, path.join(buildDir, 'tools', 'innosetup', 'ISCC.exe'),
    'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe', 'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe')].filter(Boolean);
  for (const candidate of candidates) if (await exists(candidate)) return candidate;
  log('Instalando Inno Setup (solo para compilar; queda en build/tools)');
  const installer = path.join(cache, 'innosetup.exe');
  await download('https://github.com/jrsoftware/issrc/releases/download/is-6_7_4/innosetup-6.7.4.exe', installer);
  const directory = path.join(buildDir, 'tools', 'innosetup');
  await run(installer, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/CURRENTUSER', `/DIR=${directory}`]);
  return path.join(directory, 'ISCC.exe');
}

async function main() {
  const started = Date.now();
  await mkdir(cache, { recursive: true });
  // Se conserva runtime/ (Python y Chromium tardan en prepararse); todo lo demás se rehace en cada versión.
  await mkdir(stage, { recursive: true });
  for (const entry of await readdir(stage)) if (entry !== 'runtime') await rm(path.join(stage, entry), { recursive: true, force: true });

  log('Compilando la interfaz');
  await run(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: root });
  await cp(path.join(root, 'dist'), path.join(stage, 'app', 'dist'), { recursive: true });

  log(args.has('--no-minify') ? 'Copiando el servidor' : 'Minificando el servidor');
  await packServer(path.join(stage, 'app'));
  await cp(path.join(root, 'skills'), path.join(stage, 'app', 'skills'), { recursive: true });

  log('Instalando las dependencias del servidor (solo producción)');
  const version = await packDependencies(path.join(stage, 'app'));

  log('Preparando Python y Chromium');
  await packRuntime(path.join(stage, 'runtime'));

  // Node va después: preparar el runtime puede recrear la carpeta.
  log('Preparando Node.js');
  await mkdir(path.join(stage, 'runtime', 'node'), { recursive: true });
  await cp(process.execPath, path.join(stage, 'runtime', 'node', 'node.exe'));

  log('Copiando el framework de automatización');
  console.log(`  ${await packFramework(path.join(stage, 'framework-seed'))} archivos`);

  log('Copiando el lanzador y los textos');
  await cp(path.join(root, 'installer', 'iniciar-hub.cmd'), path.join(stage, 'iniciar-hub.cmd'));
  await cp(path.join(root, 'installer', 'detener-hub.ps1'), path.join(stage, 'detener-hub.ps1'));
  await writeFile(path.join(stage, 'LEEME.txt'), bom + (await readFile(path.join(root, 'installer', 'LEEME.txt'), 'utf8')).replace(/\r?\n/g, '\r\n'));
  await writeFile(path.join(stage, 'version.json'), JSON.stringify({ version, builtAt: new Date().toISOString() }));

  if (args.has('--skip-installer')) {
    console.log(`\n✔ Carpeta lista en ${stage} (${Math.round((Date.now() - started) / 1000)} s)`);
    return;
  }
  const compiler = await findCompiler();
  log('Compilando el instalador');
  await mkdir(output, { recursive: true });
  // Inno lee los textos como ANSI salvo que lleven BOM: se genera una copia del script con BOM.
  const script = path.join(buildDir, 'hub.iss');
  await writeFile(script, bom + await readFile(path.join(root, 'installer', 'hub.iss'), 'utf8'));
  await run(compiler, [`/DAppVersion=${version}`, `/DStageDir=${stage}`, `/DOutputDir=${output}`, `/DInstallerDir=${path.join(root, 'installer')}`, script]);
  const installer = path.join(output, `TSOFT-QA-Agentic-Hub-Setup-${version}.exe`);
  console.log(`\n✔ Instalador: ${installer} (${Math.round((await stat(installer)).size / 1048576)} MB, ${Math.round((Date.now() - started) / 1000)} s)`);
}

main().catch((error) => {
  console.error(`\n✖ ${error.message}`);
  process.exitCode = 1;
});
