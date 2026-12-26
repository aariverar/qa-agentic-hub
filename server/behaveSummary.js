import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const statuses = ['passed', 'failed', 'skipped', 'undefined', 'untested'];

// La consola no muestra por qué falló un paso: Behave escribe ese detalle en json.pretty.output.
export async function readRunFailures(root, startedAt) {
  const file = path.join(root, 'WEB', 'json.pretty.output');
  try {
    const info = await stat(file);
    if (info.size > 5 * 1024 * 1024 || info.mtimeMs < startedAt - 2000) return [];
    const features = JSON.parse(await readFile(file, 'utf8'));
    const failures = [];
    for (const feature of Array.isArray(features) ? features : []) {
      for (const element of feature.elements || []) {
        const step = (element.steps || []).find((item) => ['failed', 'undefined'].includes(item.result?.status));
        if (!step) continue;
        const lines = String(step.result.error_message || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        failures.push({
          scenario: String(element.name || '').trim().slice(0, 200),
          step: `${step.keyword || ''} ${step.name || ''}`.trim().slice(0, 300),
          error: (lines.at(-1) || (step.result.status === 'undefined' ? 'Paso sin definición.' : 'Sin detalle.')).slice(0, 400),
        });
        if (failures.length >= 10) return failures;
      }
    }
    return failures;
  } catch {
    return [];
  }
}

function lastSummary(output, noun) {
  const lines = [...output.matchAll(new RegExp(`^[ \\t]*\\d+ ${noun} passed.*$`, 'gm'))];
  const line = lines.at(-1)?.[0];
  if (!line) return null;
  return Object.fromEntries(statuses.map((status) => [status, Number(
    new RegExp(status === 'passed' ? '^\\s*(\\d+) [a-z]+ passed' : `(\\d+) ${status}`).exec(line)?.[1] ?? 0)]));
}

export function summarizeBehaveOutput(output) {
  if (typeof output !== 'string') return null;
  const scenarios = lastSummary(output, 'scenarios?');
  const steps = lastSummary(output, 'steps?');
  return scenarios && steps ? { scenarios, steps } : null;
}

// Un código de salida 0 por sí solo no demuestra que se ejecutaron los casos esperados.
export function verifyBehaveRun({ output, exitCode, signal }, expectedScenarios) {
  const summary = summarizeBehaveOutput(output);
  if (!summary) return { status: 'sin_resumen', expectedScenarios, summary: null };
  const { scenarios, steps } = summary;
  const noFailures = scenarios.failed === 0 && steps.failed === 0;
  const complete = scenarios.skipped === 0 && scenarios.untested === 0 && steps.undefined === 0
    && steps.skipped === 0 && steps.untested === 0;
  if (exitCode === 0 && !signal && noFailures && complete && scenarios.passed === expectedScenarios) {
    return { status: 'aprobado', expectedScenarios, summary };
  }
  const failed = !noFailures || exitCode !== 0 || Boolean(signal) || steps.undefined > 0;
  return { status: failed ? 'fallido' : 'incompleto', expectedScenarios, summary };
}
