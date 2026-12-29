import { readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Rutas del entorno virtual de Python del framework (WEB\.venv) según el sistema operativo.
export function venvDirectory(root) {
  return path.join(root, 'WEB', '.venv');
}

export function venvPython(root, platform = process.platform, env = process.env) {
  // La versión instalable trae su propio Python (QA_HUB_PYTHON) y no depende de un entorno virtual en el framework.
  if (env.QA_HUB_PYTHON) return env.QA_HUB_PYTHON;
  return platform === 'win32'
    ? path.join(venvDirectory(root), 'Scripts', 'python.exe')
    : path.join(venvDirectory(root), 'bin', 'python');
}

// En Windows el paquete vive en Lib\site-packages; en Linux y macOS en lib/python3.X/site-packages.
export function playwrightDriver(root, platform = process.platform, env = process.env) {
  if (env.QA_HUB_PLAYWRIGHT_DRIVER) return env.QA_HUB_PLAYWRIGHT_DRIVER;
  const venv = venvDirectory(root);
  const tail = ['playwright', 'driver', 'package', 'index.mjs'];
  if (platform === 'win32') return path.join(venv, 'Lib', 'site-packages', ...tail);
  const lib = path.join(venv, 'lib');
  let version = 'python3';
  try {
    version = readdirSync(lib).filter((name) => /^python3\.\d+$/.test(name)).sort()[0] || version;
  } catch { /* sin entorno virtual: la ruta resultante no existirá y se informa al usuario */ }
  return path.join(lib, version, 'site-packages', ...tail);
}

export function defaultDataDirectory(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.QA_HUB_DATA_DIR) return path.resolve(env.QA_HUB_DATA_DIR);
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Oficina3D');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Oficina3D');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'Oficina3D');
}
