import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Versión instalable: el instalador deja el hub en QA_HUB_HOME con su propio Node, Python, Chromium y una copia inicial del framework.
export const isPackaged = (env = process.env) => Boolean(env.QA_HUB_HOME);

// Rutas que dependen de dónde se instaló. No pisa lo que la persona haya definido en config.env o en el entorno.
export function packagedEnvironment(home, env = process.env) {
  const python = path.join(home, 'runtime', 'python');
  const defaults = {
    QA_HUB_PYTHON: path.join(python, 'python.exe'),
    QA_HUB_PLAYWRIGHT_DRIVER: path.join(python, 'Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs'),
    PLAYWRIGHT_BROWSERS_PATH: path.join(home, 'runtime', 'browsers'),
    // El Python incluido no debe usar las librerías que la persona tenga instaladas en su usuario.
    PYTHONNOUSERSITE: '1',
  };
  for (const [key, value] of Object.entries(defaults)) if (!env[key]) env[key] = value;
  return {
    staticDirectory: path.join(home, 'app', 'dist'),
    frameworkSeed: path.join(home, 'framework-seed'),
  };
}

// El código de acceso se conserva entre arranques para que la persona no tenga que copiar uno nuevo cada vez.
export async function persistentAccessCode(directory) {
  const file = path.join(directory, 'access-code.txt');
  try {
    const saved = (await readFile(file, 'utf8')).trim();
    if (saved.length >= 24) return saved;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const code = randomBytes(24).toString('base64url');
  await mkdir(directory, { recursive: true });
  await writeFile(file, `${code}\n`, { mode: 0o600 });
  return code;
}

async function listFiles(directory, base = directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(full, base));
    else if (entry.isFile()) files.push(path.relative(base, full));
  }
  return files;
}

// Copia el framework inicial a la carpeta de datos sin pisar nada de la persona: lo que ya existe se respeta y lo que borró no
// vuelve. `seed.json` recuerda qué archivos ya se entregaron en versiones anteriores; en una actualización solo llegan los nuevos.
export async function seedFramework(seedDirectory, targetDirectory) {
  try {
    if (!(await stat(seedDirectory)).isDirectory()) return { copied: 0, skipped: 0 };
  } catch (error) {
    if (error.code === 'ENOENT') return { copied: 0, skipped: 0 };
    throw error;
  }
  await mkdir(targetDirectory, { recursive: true });
  const manifestFile = path.join(targetDirectory, 'seed.json');
  let delivered = new Set();
  try {
    delivered = new Set(JSON.parse(await readFile(manifestFile, 'utf8')).files ?? []);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let copied = 0;
  let skipped = 0;
  for (const relative of await listFiles(seedDirectory)) {
    const key = relative.replaceAll('\\', '/');
    if (delivered.has(key)) { skipped += 1; continue; }
    const target = path.join(targetDirectory, relative);
    delivered.add(key);
    try {
      await stat(target);
      skipped += 1;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(seedDirectory, relative), target);
      copied += 1;
    }
  }
  await writeFile(manifestFile, JSON.stringify({ files: [...delivered].sort() }));
  return { copied, skipped };
}

export function openBrowser(url) {
  if (process.platform !== 'win32') return;
  spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
}
