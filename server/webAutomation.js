import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { venvPython } from './paths.js';
import { appendWorkbookColumn, appendWorkbookRows, createWorkbookSheet, deleteWorkbookSheet, inspectWorkbook } from './webWorkbook.js';

const workbookPath = 'src\\test\\resources\\data\\excel\\Data.xlsx';
const textPath = /^src\\test\\(?:features\\[A-Za-z0-9_-]{1,80}\.feature|features\\steps\\[A-Za-z0-9_-]{1,80}\.py|pages\\(?:Objects\\)?[A-Za-z0-9_-]{1,80}\.py)$/;
// En revisión solo se pueden modificar features, steps y pages/Objects; library y environment.py son de consulta.
const reviewTextPath = /^src\\test\\(?:features\\(?:[A-Za-z0-9_-]{1,80}\\)*[A-Za-z0-9_-]{1,80}\.feature|features\\steps\\(?:[A-Za-z0-9_-]{1,80}\\)*[A-Za-z0-9_-]{1,80}\.py|pages\\(?:[A-Za-z0-9_-]{1,80}\\)*[A-Za-z0-9_-]{1,80}\.py)$/;
const protectedPath = /(?:^|\\)(?:environment\.py|library\\.*)$/i;
const deletePath = /^src\\test\\(?:features\\(?:[A-Za-z0-9_-]{1,80}\\)*[A-Za-z0-9_-]{1,80}\.feature|features\\steps\\(?:[A-Za-z0-9_-]{1,80}\\)*[A-Za-z0-9_-]{1,80}\.py|pages\\(?:[A-Za-z0-9_-]{1,80}\\)*[A-Za-z0-9_-]{1,80}\.py)$/i;
const contextFolders = [
  ['src\\test\\features', '.feature'],
  ['src\\test\\features\\steps', '.py'],
  ['src\\test\\pages', '.py'],
  ['src\\test\\pages\\Objects', '.py'],
];
const supportFiles = [
  'src\\test\\features\\environment.py',
  'src\\test\\library\\excel_reader.py',
  'src\\test\\library\\util_web.py',
  'src\\test\\library\\word_generate.py',
];
const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
const conflict = (message) => Object.assign(new Error(message), { status: 409 });
const validXmlText = (value) => [...value].every((character) => {
  const code = character.codePointAt(0);
  return code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xd7ff)
    || (code >= 0xe000 && code <= 0xfffd) || (code >= 0x10000 && code <= 0x10ffff);
});

async function safeTarget(root, relative) {
  const web = path.join(await realpath(root), 'WEB');
  const segments = relative.split('\\');
  let current = web;
  for (const segment of ['', ...segments.slice(0, -1)]) {
    if (segment) current = path.join(current, segment);
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) throw conflict('Una carpeta del framework no es segura.');
  }
  const target = path.join(web, ...segments);
  try {
    const info = await lstat(target);
    if (!info.isFile() || info.isSymbolicLink()) throw conflict('El destino no es un archivo regular.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return target;
}

async function readOptional(file) {
  try {
    const info = await stat(file);
    if (info.size > 10 * 1024 * 1024) throw new Error('Un archivo del framework supera 10 MB.');
    return await readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function decodeText(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch {
    throw new Error('Un archivo del framework no está codificado en UTF-8.');
  }
}

export async function readWebContext(root) {
  const files = [];
  for (const [folder, extension] of contextFolders) {
    const directory = await safeTarget(root, `${folder}\\placeholder`);
    const entries = await readdir(path.dirname(directory), { withFileTypes: true });
    if (entries.some((item) => item.isSymbolicLink() && item.name.endsWith(extension))) {
      throw new Error(`La carpeta ${folder} contiene archivos enlazados que no pueden analizarse de forma segura.`);
    }
    for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith(extension))) {
      const relative = `${folder}\\${entry.name}`;
      const buffer = await readOptional(await safeTarget(root, relative));
      if (buffer.length > 30000) throw new Error(`El archivo ${relative} supera 30000 bytes.`);
      files.push({ ruta: relative, contenido: decodeText(buffer), hash: hash(buffer) });
    }
  }
  for (const relative of supportFiles) {
    const buffer = await readOptional(await safeTarget(root, relative));
    if (!buffer) throw new Error(`Falta el archivo de referencia ${relative}.`);
    if (buffer.length > 30000) throw new Error(`El archivo ${relative} supera 30000 bytes.`);
    files.push({ ruta: relative, contenido: decodeText(buffer), hash: hash(buffer) });
  }
  if (files.length > 100 || files.reduce((total, item) => total + item.contenido.length, 0) > 250000) {
    throw new Error('El contexto WEB supera el tamaño permitido; reduce los archivos antes de analizar.');
  }
  const buffer = await readOptional(await safeTarget(root, workbookPath));
  const workbook = buffer ? await inspectWorkbook(buffer) : null;
  return {
    files,
    workbook: workbook ? {
      hash: hash(buffer),
      sheets: workbook.sheets.map(({ name, headers, nextIndex, supported }) => ({ name, headers, nextIndex, supported })),
    } : null,
  };
}

export async function readWebReviewContext(root) {
  const files = [];
  async function add(relative) {
    const buffer = await readOptional(await safeTarget(root, relative));
    if (!buffer) throw new Error(`El archivo ${relative} dejó de estar disponible durante la revisión.`);
    if (buffer.length > 30000) throw new Error(`El archivo ${relative} supera 30000 bytes.`);
    files.push({ ruta: relative, contenido: decodeText(buffer), hash: hash(buffer) });
    if (files.length > 100 || files.reduce((total, item) => total + item.contenido.length, 0) > 250000) {
      throw new Error('El código WEB supera el tamaño permitido para la revisión.');
    }
  }
  async function visit(relative) {
    const directory = path.dirname(await safeTarget(root, `${relative}\\placeholder`));
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '__pycache__') continue;
      const child = `${relative}\\${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`El elemento ${child} es un enlace y no puede analizarse.`);
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile() && /\.(?:py|feature)$/i.test(entry.name)) await add(child);
    }
  }
  for (const folder of ['src\\test\\features', 'src\\test\\pages', 'src\\test\\library']) await visit(folder);
  for (const relative of ['requirements.txt', 'behave.ini']) {
    if (await readOptional(await safeTarget(root, relative))) await add(relative);
  }
  const buffer = await readOptional(await safeTarget(root, workbookPath));
  const workbook = buffer ? await inspectWorkbook(buffer) : null;
  return {
    files,
    workbook: workbook ? {
      hash: hash(buffer),
      sheets: workbook.sheets.map(({ name, headers, nextIndex, supported }) => ({ name, headers, nextIndex, supported })),
    } : null,
  };
}

export async function validateText(root, change) {
  const python = venvPython(root);
  const prefix = 'import sys; sys.stdout.reconfigure(encoding="utf-8"); sys.stderr.reconfigure(encoding="utf-8"); text=sys.stdin.buffer.read().decode("utf-8"); ';
  const source = prefix + (change.ruta.endsWith('.py')
    ? 'import ast; ast.parse(text)'
    : 'from behave.parser import parse_feature; f=parse_feature(text); assert f.scenarios, "Feature sin escenarios"');
  return new Promise((resolve) => {
    const child = spawn(python, ['-I', '-B', '-c', source], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let finished = false;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, message: 'La validación de sintaxis excedió el tiempo permitido.' });
    }, 15000);
    for (const stream of [child.stdout, child.stderr]) {
      const decoder = new StringDecoder('utf8');
      stream.on('data', (data) => { output = (output + decoder.write(data)).slice(-2000); });
      stream.on('end', () => { output = (output + decoder.end()).slice(-2000); });
    }
    child.stdin.on('error', () => {});
    child.once('error', (error) => finish({ ok: false, message: error.code === 'ENOENT'
      ? 'Prepara WEB\\.venv y genera otra propuesta para validar la sintaxis.' : `No se pudo validar: ${error.message}` }));
    child.once('close', (code) => finish(code === 0
      ? { ok: true, message: 'Sintaxis validada; no se han ejecutado pruebas.' }
      : { ok: false, message: `Error de sintaxis: ${output.trim() || `código ${code}`}` }));
    child.stdin.end(change.contenido, 'utf8');
  });
}

function prepareExcelChanges(change, context) {
  if (!context.workbook || change.ruta !== workbookPath || !Array.isArray(change.hojas)
    || !change.hojas.length || change.hojas.length > 10) throw new Error('La propuesta Excel no tiene una estructura válida.');
  const names = new Set();
  const operations = [];
  let previous = null;
  const add = (operation, addition) => {
    const item = {
      id: randomUUID(), ruta: change.ruta, motivo: change.motivo, tipo: 'excel', status: 'pending',
      expectedHash: context.workbook.hash, operacion: operation, hojas: [addition],
      validacion: { ok: true, message: 'Estructura verificada; revisa los nombres y los datos ficticios.' },
      ...(previous && { dependeDe: previous }),
    };
    operations.push(item);
    previous = item.id;
  };
  for (const addition of change.hojas) {
    const name = addition?.hoja;
    if (typeof name !== 'string' || !name.trim() || name !== name.trim() || name.length > 31
      || /[\\/:?*\[\]]/.test(name) || /^'|'$/.test(name) || !validXmlText(name)
      || name.toLowerCase() === 'history' || names.has(name.toLowerCase())
      || (addition.crear !== undefined && typeof addition.crear !== 'boolean')) {
      throw new Error('El nombre o la operación de una hoja no son válidos.');
    }
    names.add(name.toLowerCase());
    const current = context.workbook.sheets.find((item) => item.name.toLowerCase() === name.toLowerCase());
    const creating = addition.crear === true;
    if ((creating && current) || (!creating && (!current || current.name !== name || !current.supported))) {
      throw new Error('La hoja ya existe o no es compatible con la operación propuesta.');
    }
    const columns = addition.columnas ?? [];
    const rows = addition.filas ?? [];
    if (!Array.isArray(columns) || columns.length > 100 || !Array.isArray(rows) || rows.length > 20
      || (!creating && !columns.length && !rows.length)) {
      throw new Error('Las columnas o filas propuestas no son compatibles.');
    }
    if (creating && (columns[0] !== 'Ejecutar')) {
      throw new Error('Una hoja nueva debe comenzar con la columna Ejecutar.');
    }
    const headers = creating ? [] : [...current.headers];
    for (const column of columns) {
      if (typeof column !== 'string' || !column.trim() || column !== column.trim() || column.length > 100
        || !validXmlText(column) || headers.some((item) => item.toLowerCase() === column.toLowerCase())) {
        throw new Error('Las columnas deben tener nombres válidos y no repetidos.');
      }
      headers.push(column);
    }
    if (headers.length > 100) throw new Error('La hoja excede el máximo de 100 columnas.');
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || !Object.keys(row).length
        || Object.entries(row).some(([key, value]) => !headers.includes(key)
          || typeof value !== 'string' || value.length > 500 || !validXmlText(value))
        || (headers.includes('Ejecutar') && row.Ejecutar !== 'NO')) {
        throw new Error('Las filas deben usar columnas propuestas, texto y Ejecutar=NO.');
      }
    }
    if (creating) add('crear hoja', { hoja: name, crear: true, columnas: ['Ejecutar'] });
    for (const column of creating ? columns.slice(1) : columns) {
      add('agregar columna', { hoja: name, columnas: [column] });
    }
    if (rows.length) add('anexar filas', { hoja: name, filas: rows });
  }
  if (operations.length > 100) throw new Error('La propuesta Excel supera el máximo de 100 aprobaciones.');
  return operations;
}

function applyExcelOperation(workbook, item) {
  if (item.operacion === 'crear hoja') return createWorkbookSheet(workbook, item.hojas[0].hoja);
  if (item.operacion === 'agregar columna') return appendWorkbookColumn(workbook, item.hojas[0].hoja, item.hojas[0].columnas[0]);
  if (item.operacion === 'anexar filas') return appendWorkbookRows(workbook, item.hojas);
  if (item.operacion === 'eliminar hoja') return deleteWorkbookSheet(workbook, item.hojas[0].hoja);
  throw new Error('Operación Excel no soportada.');
}

export async function prepareWebProposal(root, context, proposal, validate = validateText, { review = false } = {}) {
  if (!proposal || typeof proposal.respuesta !== 'string' || !proposal.respuesta.trim()
    || !Array.isArray(proposal.cambios) || proposal.cambios.length > 10) throw new Error('La propuesta del agente es inválida.');
  const changes = [];
  const seen = new Set();
  for (const change of proposal.cambios) {
    if (!change || typeof change.ruta !== 'string' || typeof change.motivo !== 'string'
      || !change.motivo.trim() || change.motivo.length > 2000 || seen.has(change.ruta.toLowerCase())) {
      throw new Error('La propuesta contiene rutas o motivos inválidos.');
    }
    seen.add(change.ruta.toLowerCase());
    if (protectedPath.test(change.ruta)) {
      throw new Error('Automation Engineer no puede modificar ni eliminar environment.py ni la biblioteca; solo features, steps, pages, Objects y Excel.');
    }
    const item = { id: randomUUID(), ruta: change.ruta, motivo: change.motivo, tipo: change.tipo, status: 'pending' };
    if (change.tipo === 'texto') {
      if (!(textPath.test(change.ruta) || (review && reviewTextPath.test(change.ruta))) || typeof change.contenido !== 'string' || !change.contenido.trim()
        || change.contenido.length > 50000 || change.contenido.includes('\u0000')) throw new Error('Un archivo propuesto no es válido.');
      const original = context.files.find((file) => file.ruta.toLowerCase() === change.ruta.toLowerCase());
      if (review && original && original.ruta !== change.ruta) throw new Error('Usa la ruta exacta del archivo revisado.');
      if (review && !textPath.test(change.ruta) && !original) throw new Error('Solo se pueden modificar archivos existentes de features, steps y pages.');
      const current = await readOptional(await safeTarget(root, change.ruta));
      if ((!original && current) || (original && (!current || hash(current) !== original.hash))) {
        throw conflict(`El archivo ${change.ruta} cambió durante el análisis. Genera otra propuesta.`);
      }
      item.expectedHash = original?.hash ?? null;
      item.contenido = change.contenido;
      item.operacion = original ? 'modificar' : 'crear';
      item.diff = createTwoFilesPatch(change.ruta, change.ruta, original?.contenido ?? '', change.contenido, 'actual', 'propuesto');
      item.validacion = await validate(root, change);
    } else if (change.tipo === 'eliminar' && review) {
      if (!deletePath.test(change.ruta) || /\\environment\.py$/i.test(change.ruta) || typeof change.impacto !== 'string'
        || !change.impacto.trim() || change.impacto.length > 2000) {
        throw new Error('La eliminación propuesta no tiene una ruta o impacto válidos.');
      }
      const original = context.files.find((file) => file.ruta === change.ruta);
      const current = await readOptional(await safeTarget(root, change.ruta));
      if (!original || !current || hash(current) !== original.hash) {
        throw conflict('El archivo que se propone eliminar cambió o no fue revisado.');
      }
      item.expectedHash = original.hash;
      item.operacion = 'eliminar';
      item.impacto = change.impacto;
      item.diff = createTwoFilesPatch(change.ruta, change.ruta, original.contenido, '', 'actual', 'eliminado');
      item.validacion = { ok: true, message: 'Revisa el impacto y las dependencias; eliminar no valida el framework.' };
    } else if (change.tipo === 'excel') {
      if (review) throw new Error('La revisión no propone modificar ni eliminar el Excel.');
      const excelChanges = prepareExcelChanges(change, context);
      const current = await readOptional(await safeTarget(root, change.ruta));
      if (!current || hash(current) !== context.workbook.hash) throw conflict('El Excel cambió durante el análisis. Genera otra propuesta.');
      let simulated = current;
      for (const excelChange of excelChanges) {
        simulated = applyExcelOperation(await inspectWorkbook(simulated), excelChange);
      }
      await inspectWorkbook(simulated);
      changes.push(...excelChanges);
      continue;
    } else {
      throw new Error('Tipo de cambio propuesto no permitido.');
    }
    changes.push(item);
  }
  return changes;
}

export function publicWebChange(item) {
  const { expectedHash, appliedHash, ...visible } = item;
  return visible;
}

export async function applyWebChange(root, proposalId, item, validate = validateText) {
  if (item.status !== 'pending') throw conflict('Este cambio ya no está pendiente.');
  if (protectedPath.test(item.ruta)) throw conflict('environment.py y la biblioteca no pueden modificarse desde Automation Engineer.');
  if (!item.validacion.ok) throw conflict('Corrige la validación antes de aplicar este cambio.');
  const target = await safeTarget(root, item.ruta);
  const original = await readOptional(target);
  if ((original ? hash(original) : null) !== item.expectedHash) throw conflict('El archivo cambió desde la revisión. Genera otra propuesta.');
  let output;
  if (item.tipo === 'eliminar') {
    if (!deletePath.test(item.ruta) || /\\environment\.py$/i.test(item.ruta) || !original) throw conflict('No se puede eliminar este archivo.');
  } else if (item.tipo === 'texto') {
    const check = await validate(root, item);
    if (!check.ok) throw conflict(check.message);
    output = Buffer.from(item.contenido, 'utf8');
  } else {
    const workbook = await inspectWorkbook(original);
    output = applyExcelOperation(workbook, item);
  }
  let backup = null;
  if (original) {
    const web = path.join(await realpath(root), 'WEB');
    const parent = path.join(web, 'propuestas');
    await mkdir(parent, { recursive: true });
    const info = await lstat(parent);
    if (!info.isDirectory() || info.isSymbolicLink()) throw conflict('La carpeta de copias de seguridad no es segura.');
    const directory = path.join(parent, proposalId);
    await mkdir(directory, { recursive: true });
    const directoryInfo = await lstat(directory);
    if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) throw conflict('La carpeta de copias de seguridad no es segura.');
    backup = path.join(directory, `${item.id}.backup`);
    await writeFile(backup, original, { flag: 'wx' });
  }
  try {
    if (item.tipo === 'eliminar') {
      const latest = await readOptional(await safeTarget(root, item.ruta));
      if (!latest || hash(latest) !== item.expectedHash) throw conflict('El archivo cambió durante la aplicación.');
      await unlink(target);
    } else if (!original) {
      try { await writeFile(target, output, { flag: 'wx' }); } catch (error) {
        if (error.code === 'EEXIST') throw conflict('El archivo ya existe. Genera otra propuesta.');
        throw error;
      }
    } else {
      const temporary = `${target}.${randomUUID()}.tmp`;
      await writeFile(temporary, output, { flag: 'wx', mode: (await stat(target)).mode });
      try {
        const latest = await readOptional(await safeTarget(root, item.ruta));
        if (!latest || hash(latest) !== item.expectedHash) throw conflict('El archivo cambió durante la aplicación.');
        await rename(temporary, target);
      } catch (error) {
        await unlink(temporary);
        throw error;
      }
    }
  } catch (error) {
    if (backup) {
      try { await unlink(backup); } catch (cleanupError) {
        throw new Error(`No se aplicó el cambio: ${error.message}. No se pudo retirar la copia ${backup}: ${cleanupError.message}`);
      }
    }
    throw error;
  }
  item.status = 'applied';
  item.backup = backup;
  item.appliedHash = output ? hash(output) : null;
  return publicWebChange(item);
}
