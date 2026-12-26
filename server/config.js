import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defaultDataDirectory } from './paths.js';

// Lector mínimo de archivos .env (CLAVE=valor, comentarios con #, comillas opcionales).
export function parseEnv(text) {
  const values = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    values[match[1]] = value;
  }
  return values;
}

// Carga el .env sin pisar variables que ya vengan del entorno.
export function loadEnvFile(file, env = process.env) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  const values = parseEnv(text);
  for (const [key, value] of Object.entries(values)) {
    if (env[key] === undefined && value !== '') env[key] = value;
  }
  return values;
}

export function resolveConfig(env = process.env, cwd = process.cwd()) {
  const port = Number(env.QA_HUB_PORT || 4310);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`QA_HUB_PORT no es válido: ${env.QA_HUB_PORT}`);
  return {
    port,
    dataDirectory: defaultDataDirectory(env),
    frameworkDirectory: path.resolve(cwd, env.QA_HUB_FRAMEWORK_DIR || 'framework-automation-als-main'),
    accessToken: env.QA_HUB_ACCESS_CODE || env.OFFICE_ACCESS_TOKEN || '',
    githubClientId: env.QA_HUB_GITHUB_CLIENT_ID || '',
  };
}
