import { fileURLToPath } from 'node:url';
import { loadEnvFile, resolveConfig } from '../server/config.js';
import { collectChecks, formatChecks } from '../server/doctor.js';

const root = fileURLToPath(new URL('..', import.meta.url));
loadEnvFile(`${root}.env`);
const checks = await collectChecks({ root, config: resolveConfig(process.env, root) });
console.log(formatChecks(checks));
const failed = checks.filter((check) => check.status === 'fail').length;
const warned = checks.filter((check) => check.status === 'warn').length;
console.log(`\n${failed ? `${failed} problema(s) bloqueante(s).` : 'Sin problemas bloqueantes.'}${warned ? ` ${warned} aviso(s).` : ''}`);
process.exitCode = failed ? 1 : 0;
