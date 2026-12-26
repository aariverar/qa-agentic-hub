import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { readWebReviewContext, validateText } from './webAutomation.js';
import { listWebCases, resolveWebCases } from './webFramework.js';
import { deleteWorkbookSheet, inspectWorkbook } from './webWorkbook.js';

const workbookPath = 'src\\test\\resources\\data\\excel\\Data.xlsx';
const objectsPath = 'src\\test\\pages\\Objects\\excelObjects.py';
const featureFile = /^src\\test\\features\\(?:[^\\]+\\)*[^\\]+\.feature$/i;
const stepsFile = /^src\\test\\features\\steps\\(?:[^\\]+\\)*[^\\]+\.py$/i;
const pageFile = /^src\\test\\pages\\(?:[^\\]+\\)*[^\\]+\.py$/i;
const objectsFile = /^src\\test\\pages\\Objects\\[^\\]+\.py$/i;
const scenarioHeader = /^\s*(?:Scenario Outline|Scenario Template|Scenario)\s*:/;
const stepLine = /^\s*(?:Given|When|Then|And|But|\*)\s+(.+?)\s*$/;
const conflict = (message) => Object.assign(new Error(message), { status: 409 });
const hash = (value) => createHash('sha256').update(value).digest('hex');
const moduleOf = (ruta) => ruta.replace(/\.py$/i, '').replaceAll('\\', '.');
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Bloques de escenario: las etiquetas contiguas pertenecen al escenario que las sigue.
function scenarioBlocks(lines) {
  const headers = lines.map((line, index) => (scenarioHeader.test(line) ? index : -1)).filter((index) => index >= 0);
  return headers.map((header, position) => {
    let start = header;
    while (start > 0 && /^\s*(?:@|#)/.test(lines[start - 1])) start--;
    const nextHeader = headers[position + 1];
    let end = lines.length;
    if (nextHeader !== undefined) {
      end = nextHeader;
      while (end > header + 1 && /^\s*(?:@|#)/.test(lines[end - 1])) end--;
    }
    return { header, start, end, name: lines[header].replace(scenarioHeader, '').trim() };
  });
}

function stepsOf(lines) {
  return lines.map((line) => stepLine.exec(line)?.[1]).filter(Boolean);
}

// Convierte el patrón de un step (formato `parse`) en una expresión que acepta cualquier valor en cada parámetro.
function definitionsOf(content) {
  if (/use_step_matcher|\bregistry\b|\bstep_matcher\b/.test(content)) return { uncertain: true, patterns: [] };
  const patterns = [];
  const decorators = [...content.matchAll(/^\s*@\s*(?:given|when|then|step)\s*\(/gim)];
  for (const match of content.matchAll(/^\s*@\s*(?:given|when|then|step)\s*\(\s*[uU]?(['"])((?:\\.|(?!\1).)*)\1\s*\)/gim)) {
    const body = match[2].split(/\{[^}]*\}/).map(escapeRegex).join('.+?');
    patterns.push(new RegExp(`^${body}$`, 'i'));
  }
  return { uncertain: patterns.length !== decorators.length, patterns };
}

function importsModule(text, module) {
  const parent = module.split('.').slice(0, -1).join('.');
  const last = module.split('.').at(-1);
  return text.split(/\r?\n/).some((line) => {
    if (!/^\s*(?:from|import)\s/.test(line)) return false;
    if (new RegExp(`(?:^|[\\s,])${escapeRegex(module)}(?:\\s|\\.|,|$)`).test(line)) return true;
    return new RegExp(`^\\s*from\\s+${escapeRegex(parent)}\\s+import\\b.*\\b${escapeRegex(last)}\\b`).test(line);
  });
}

function constantsUsed(text) {
  const used = new Set();
  const aliases = new Set();
  let everything = false;
  for (const match of text.matchAll(/^\s*import\s+src\.test\.pages\.Objects\.excelObjects(?:\s+as\s+(\w+))?\s*$/gm)) {
    aliases.add(match[1] ?? 'src.test.pages.Objects.excelObjects');
  }
  for (const match of text.matchAll(/^\s*from\s+src\.test\.pages\.Objects\s+import\s+(.+)$/gm)) {
    for (const part of match[1].split(',')) {
      const [name, alias] = part.trim().split(/\s+as\s+/);
      if (name === 'excelObjects') aliases.add(alias ?? name);
    }
  }
  for (const match of text.matchAll(/^\s*from\s+src\.test\.pages\.Objects\.excelObjects\s+import\s+(.+)$/gm)) {
    if (match[1].trim().startsWith('*')) everything = true;
    for (const part of match[1].replace(/[()]/g, '').split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0];
      if (name) used.add(name);
    }
  }
  for (const alias of aliases) {
    for (const match of text.matchAll(new RegExp(`(?<![\\w.])${escapeRegex(alias)}\\.(\\w+)`, 'g'))) used.add(match[1]);
  }
  return { used, everything };
}

async function textChange(root, validate, file, content, reason) {
  const change = {
    id: randomUUID(), ruta: file.ruta, motivo: reason, tipo: 'texto', operacion: 'modificar', status: 'pending',
    expectedHash: file.hash, contenido: content,
    diff: createTwoFilesPatch(file.ruta, file.ruta, file.contenido, content, 'actual', 'propuesto'),
  };
  change.validacion = await validate(root, change);
  return change;
}

function deleteChange(file, reason, impact) {
  return {
    id: randomUUID(), ruta: file.ruta, motivo: reason, tipo: 'eliminar', operacion: 'eliminar', status: 'pending',
    expectedHash: file.hash, impacto: impact,
    diff: createTwoFilesPatch(file.ruta, file.ruta, file.contenido, '', 'actual', 'eliminado'),
    validacion: { ok: true, message: 'Se guardará una copia antes de eliminar; revisa que ningún otro flujo lo use.' },
  };
}

/**
 * Analiza qué componentes pertenecen solo a los escenarios elegidos y propone eliminarlos.
 * Lo que otro escenario, page o archivo siga usando se conserva y se informa.
 */
export async function planWebDepuration(root, selections, { listCases = listWebCases, validate = validateText } = {}) {
  const chosen = await resolveWebCases(root, selections, listCases);
  for (const { scenario, cases } of chosen) {
    if (cases.length !== scenario.cases.length) {
      throw conflict(`Para depurar «${scenario.name}» selecciona todos los casos de su hoja: si solo se quitan algunos, cambiarían los índices de datos de las filas restantes.`);
    }
  }
  const context = await readWebReviewContext(root);
  const files = context.files;
  const byPath = new Map(files.map((file) => [file.ruta.toLowerCase(), file]));
  const features = files.filter((file) => featureFile.test(file.ruta));
  const python = files.filter((file) => file.ruta.endsWith('.py'));
  const kept = [];
  const warnings = [];
  const changes = [];

  // 1. Features: se retiran solo los escenarios elegidos.
  const removedText = [];
  const remainingText = [];
  const deletedFeatures = new Set();
  for (const feature of features) {
    const name = feature.ruta.replace(/^src\\test\\features\\/, '');
    const targets = chosen.filter(({ scenario }) => scenario.file.replaceAll('/', '\\') === name);
    const lines = feature.contenido.split(/\r?\n/);
    if (!targets.length) {
      remainingText.push(feature.contenido);
      continue;
    }
    if (/^\s*#\s*language\s*:\s*(?!en\b)/im.test(feature.contenido)) {
      throw conflict(`El feature ${name} no está en inglés; elimina su escenario manualmente.`);
    }
    const blocks = scenarioBlocks(lines);
    const toRemove = new Set();
    for (const { scenario } of targets) {
      const block = blocks.find((item) => item.header === scenario.line - 1 && item.name === scenario.name);
      if (!block) throw conflict('El feature cambió; actualiza la lista.');
      toRemove.add(block);
    }
    const kept_ = blocks.filter((block) => !toRemove.has(block));
    for (const block of toRemove) removedText.push(lines.slice(block.start, block.end).join('\n'));
    if (!kept_.length) {
      deletedFeatures.add(feature);
      changes.push(deleteChange(feature, `Eliminar el feature: sus escenarios fueron seleccionados (${[...toRemove].map((block) => block.name).join(', ')}).`,
        'Los escenarios de este archivo dejarán de existir.'));
      continue;
    }
    const output = [];
    let cursor = 0;
    for (const block of [...toRemove].sort((a, b) => a.start - b.start)) {
      output.push(...lines.slice(cursor, block.start));
      cursor = block.end;
    }
    output.push(...lines.slice(cursor));
    const newline = feature.contenido.includes('\r\n') ? '\r\n' : '\n';
    const content = `${output.join(newline).replace(/(?:\r?\n)+$/, '')}${newline}`;
    remainingText.push(content);
    changes.push(await textChange(root, validate, feature, content, `Quitar ${toRemove.size === 1 ? 'el escenario' : 'los escenarios'} ${[...toRemove].map((block) => `«${block.name}»`).join(', ')}; el resto del feature se conserva.`));
  }
  const deletedSteps = stepsOf(removedText.join('\n').split(/\r?\n/));
  const remainingSteps = stepsOf(remainingText.join('\n').split(/\r?\n/));
  const remainingFeatureText = remainingText.join('\n');

  // 2. Steps: se eliminan si solo los escenarios retirados los usan.
  const removed = new Set(deletedFeatures);
  const stepFiles = python.filter((file) => stepsFile.test(file.ruta));
  const eliminated = [];
  for (const file of stepFiles) {
    const { uncertain, patterns } = definitionsOf(file.contenido);
    const usedByRemoved = patterns.some((pattern) => deletedSteps.some((step) => pattern.test(step)));
    if (!usedByRemoved) continue;
    if (uncertain) {
      kept.push({ ruta: file.ruta, motivo: 'Sus definiciones no se pueden analizar de forma segura (patrones dinámicos).' });
      continue;
    }
    const sharedBy = patterns.some((pattern) => remainingSteps.some((step) => pattern.test(step)));
    if (sharedBy) {
      kept.push({ ruta: file.ruta, motivo: 'Otro escenario sigue usando alguno de sus steps.' });
      continue;
    }
    eliminated.push(file);
    removed.add(file);
  }
  const remainingPython = () => python.filter((file) => !removed.has(file));

  // 3. Pages y Objects (distintos de excelObjects): se eliminan si nadie más los importa; se repite hasta estabilizar.
  const candidates = python.filter((file) => (pageFile.test(file.ruta) && file.ruta.toLowerCase() !== objectsPath.toLowerCase()));
  let grew = true;
  while (grew) {
    grew = false;
    for (const file of candidates) {
      if (removed.has(file)) continue;
      const module = moduleOf(file.ruta);
      const importedByRemoved = [...removed].some((other) => other.ruta.endsWith('.py') && importsModule(other.contenido, module));
      if (!importedByRemoved) continue;
      const user = remainingPython().find((other) => other !== file && importsModule(other.contenido, module));
      if (user) {
        if (!kept.some((item) => item.ruta === file.ruta)) kept.push({ ruta: file.ruta, motivo: `También lo usa ${user.ruta}.` });
        continue;
      }
      const index = kept.findIndex((item) => item.ruta === file.ruta);
      if (index >= 0) kept.splice(index, 1);
      removed.add(file);
      eliminated.push(file);
      grew = true;
    }
  }
  for (const file of eliminated) {
    const type = stepsFile.test(file.ruta) ? 'steps' : objectsFile.test(file.ruta) ? 'Object' : 'page';
    changes.push(deleteChange(file, `Eliminar ${type}: solo lo usan los escenarios seleccionados.`, 'Ningún otro archivo del framework lo importa ni define steps usados por otro escenario.'));
  }

  // 4. Constantes de excelObjects.py que ya nadie usa.
  const objects = byPath.get(objectsPath.toLowerCase());
  let sheetConstants = new Set();
  if (objects) {
    const usedByRemoved = new Set();
    for (const file of removed) {
      const { used } = constantsUsed(file.contenido);
      used.forEach((name) => usedByRemoved.add(name));
    }
    const usedByOthers = new Set();
    let wildcard = false;
    for (const file of remainingPython()) {
      if (file === objects) continue;
      const { used, everything } = constantsUsed(file.contenido);
      used.forEach((name) => usedByOthers.add(name));
      wildcard ||= everything;
    }
    const lines = objects.contenido.split(/\r?\n/);
    const dropped = [];
    const output = lines.filter((line) => {
      const match = /^(\w+)\s*=\s*(?:"[^"\n]*"|'[^'\n]*')\s*(?:#.*)?$/.exec(line);
      if (!match || !usedByRemoved.has(match[1]) || usedByOthers.has(match[1]) || wildcard) return true;
      dropped.push(match[1]);
      return false;
    });
    sheetConstants = new Set(lines.filter((line) => /^(\w+)\s*=/.test(line)).map((line) => /^(\w+)\s*=/.exec(line)[1]).filter((name) => !dropped.includes(name) && usedByOthers.has(name)));
    if (dropped.length) {
      const newline = objects.contenido.includes('\r\n') ? '\r\n' : '\n';
      changes.push(await textChange(root, validate, objects, output.join(newline), `Quitar las constantes que solo usaban los componentes eliminados: ${dropped.join(', ')}.`));
    }
  }

  // 5. Excel: se elimina la hoja declarada si ningún otro escenario ni archivo la usa.
  const workbookBuffer = await readFile(path.join(root, 'WEB', workbookPath));
  const workbookHash = hash(workbookBuffer);
  const sheets = [...new Set(chosen.map(({ scenario }) => scenario.sheet).filter(Boolean))];
  let workbookState = workbookBuffer;
  let workbook = await inspectWorkbook(workbookBuffer);
  for (const sheet of sheets) {
    const tagged = new RegExp(`@hoja_${escapeRegex(sheet)}(?![\\w])`).test(remainingFeatureText);
    const literal = remainingPython().some((file) => file !== objects && new RegExp(`["']${escapeRegex(sheet)}["']`).test(file.contenido));
    const constantInUse = objects && [...objects.contenido.matchAll(new RegExp(`^(\\w+)\\s*=\\s*["']${escapeRegex(sheet)}["']`, 'gm'))]
      .some((match) => sheetConstants.has(match[1]));
    if (tagged || literal || constantInUse) {
      kept.push({ ruta: `Excel · hoja ${sheet}`, motivo: 'Otro escenario o archivo sigue usando esta hoja.' });
      continue;
    }
    try {
      const nextBuffer = deleteWorkbookSheet(workbook, sheet);
      const next = await inspectWorkbook(nextBuffer);
      if (next.sheets.some((item) => item.name === sheet)) throw new Error('La hoja sigue presente.');
      workbookState = nextBuffer;
      workbook = next;
    } catch (error) {
      warnings.push(`No se puede eliminar la hoja ${sheet} de forma segura: ${error.message}`);
      workbook = await inspectWorkbook(workbookState);
      continue;
    }
    changes.push({
      id: randomUUID(), ruta: workbookPath, motivo: `Eliminar la hoja «${sheet}»: solo la usan los escenarios seleccionados.`, tipo: 'excel',
      operacion: 'eliminar hoja', status: 'pending', expectedHash: workbookHash, hojas: [{ hoja: sheet }],
      validacion: { ok: true, message: 'Se guardará una copia del Excel completo antes de eliminar la hoja.' },
    });
  }
  if (!changes.length) throw conflict('No hay componentes exclusivos de la selección para eliminar: todo lo que usa se comparte con otros escenarios.');

  const order = (change) => (featureFile.test(change.ruta) ? 0 : stepsFile.test(change.ruta) ? 1 : change.ruta.toLowerCase() === objectsPath.toLowerCase() ? 4
    : objectsFile.test(change.ruta) ? 3 : pageFile.test(change.ruta) ? 2 : 5);
  changes.sort((a, b) => order(a) - order(b));
  // Las hojas se eliminan una tras otra: cada operación parte del Excel resultante de la anterior.
  return {
    changes, kept, warnings,
    scenarios: chosen.map(({ scenario }) => ({ name: scenario.name, file: scenario.file, sheet: scenario.sheet })),
    snapshot: Object.fromEntries(files.map((file) => [file.ruta, file.hash])),
    workbookHash: context.workbook?.hash ?? null,
  };
}
