import { lstat, mkdir, readdir, readFile, realpath, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import readExcelFile from 'read-excel-file/node';
import { venvPython } from './paths.js';

const tagPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/;
const scenarioIdPattern = /^[a-f0-9]{64}$/;
const webCaseSheets = new Map([
  ['Usuario ingresa nuevamente a la web de OpenCart "<datos>"', 'Login'],
  ['Usuario ingresa a la web de OpenCart2 "<datos>"', 'Registro'],
]);

const parseScenariosScript = `
import json, sys
from behave.model import ScenarioOutline
from behave.parser import parse_feature

files = json.loads(sys.stdin.buffer.read().decode("utf-8"))
result = []

def gherkin_text(outline):
    lines = []
    if outline.tags:
        lines.append(" ".join("@" + str(tag) for tag in outline.tags))
    lines.append("Scenario Outline: " + outline.name)
    for step in outline.steps:
        lines.append("  " + step.keyword + " " + step.name)
    for examples in outline.examples:
        lines.append("")
        lines.append("  Examples:")
        for cells in [examples.table.headings] + [row.cells for row in examples.table.rows]:
            lines.append("    | " + " | ".join(str(cell) for cell in cells) + " |")
    return "\\n".join(lines)

for file in files:
    try:
        feature = parse_feature(file["content"], filename=file["name"])
        if feature is None:
            raise ValueError("Feature vacio")
        for outline in feature.scenarios:
            if not isinstance(outline, ScenarioOutline):
                continue
            rows = list(outline)
            special = any(
                tag in ("setup", "teardown")
                for row in rows for tag in row.effective_tags
            )
            result.append({
                "file": file["name"], "name": outline.name,
                "line": outline.line, "rows": [row.line for row in rows],
                "special": special,
                "firstStep": outline.steps[0].name if outline.steps else "",
                "gherkin": gherkin_text(outline),
                "declaredSheets": sorted({
                    str(tag)[5:] for row in rows for tag in row.effective_tags
                    if str(tag).startswith("hoja_")
                }),
                "examples": [
                    {"line": row.line, "values": dict(zip(row._row.headings, row._row.cells))}
                    for row in rows
                ],
            })
    except Exception as error:
        sys.stderr.write("{}: {} (linea {})".format(
            file["name"], type(error).__name__, getattr(error, "line", "?")))
        sys.exit(1)
sys.stdout.buffer.write(json.dumps(result, ensure_ascii=True).encode("ascii"))
`;

const runSelectedCasesScript = `
import json, runpy, sys
from behave.runner import ModelRunner
import src.test.library.excel_reader as reader

config = json.loads(sys.argv[1])
selected = config["selected"]
guarded = set(config["guarded"])
original_data = reader.data
original_hook = ModelRunner.run_hook
active = None

def fail_scenario(runner, scenario, message):
    scenario.hook_failed = True
    runner.hook_failures += 1
    scenario.error_message = (scenario.error_message or "") + "\\n" + message
    print("ERROR DE DATOS: " + message)

def run_hook(runner, name, context, *args):
    global active
    if name == "before_scenario":
        scenario = args[0]
        sheets = {str(tag)[5:] for tag in scenario.effective_tags if str(tag).startswith("hoja_")}
        active = None
        if sheets:
            if len(sheets) != 1:
                fail_scenario(runner, scenario, "El escenario declara varias hojas Excel.")
                return
            sheet = next(iter(sheets))
            try:
                index = int(scenario._row["datos"])
            except (AttributeError, KeyError, TypeError, ValueError):
                fail_scenario(runner, scenario, "El escenario no tiene un índice de datos compatible.")
                return
            if sheet not in selected or index not in selected[sheet]:
                fail_scenario(runner, scenario, "La hoja o fila declarada no coincide con la selección.")
                return
            active = {"sheet": sheet, "index": index, "read": False, "error": ""}
    if name == "after_scenario" and active is not None:
        if active["error"] or not active["read"]:
            fail_scenario(runner, args[0], active["error"] or
                "El escenario no leyó la hoja declarada mediante excel_reader.data.")
    original_hook(runner, name, context, *args)
    if name == "after_scenario":
        active = None

class SelectedRows(list):
    def __getitem__(self, index):
        if not isinstance(index, int) or isinstance(index, bool) or index != active["index"] - 1:
            active["error"] = "El escenario intentó leer una fila distinta de la seleccionada."
            raise ValueError(active["error"])
        active["read"] = True
        return super().__getitem__(index)

    def __iter__(self):
        active["error"] = "El escenario debe acceder a la fila seleccionada por su índice."
        raise ValueError(active["error"])

def selected_data(filename, sheet):
    if active is not None:
        if filename != "Data.xlsx" or sheet != active["sheet"]:
            active["error"] = "El escenario intentó leer un Excel u hoja diferente de la declarada."
            raise ValueError(active["error"])
        rows = original_data(filename, sheet)
        index = active["index"]
        if index < 1 or index > len(rows) or "Ejecutar" not in rows[index - 1]:
            raise ValueError("La fila seleccionada ya no existe o no tiene columna Ejecutar")
        rows[index - 1]["Ejecutar"] = "SI"
        return SelectedRows(rows)
    if filename == "Data.xlsx" and sheet in guarded:
        raise ValueError("La hoja declarada solo puede leerse dentro de su escenario.")
    rows = original_data(filename, sheet)
    if filename == "Data.xlsx" and sheet in selected:
        for index in selected[sheet]:
            if index < 1 or index > len(rows) or "Ejecutar" not in rows[index - 1]:
                raise ValueError("La fila seleccionada ya no existe o no tiene columna Ejecutar")
            rows[index - 1]["Ejecutar"] = "SI"
    return rows

reader.data = selected_data
ModelRunner.run_hook = run_hook
sys.argv = ["behave"] + sys.argv[2:]
runpy.run_module("behave", run_name="__main__")
`;

async function webPython(root) {
  const python = venvPython(root);
  try {
    if (!(await stat(python)).isFile()) throw new Error('El intérprete WEB no es un archivo.');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw Object.assign(new Error('Prepara el entorno virtual WEB según el README del framework antes de ejecutar.'), { status: 409 });
    }
    throw error;
  }
  return python;
}

async function readScenarioFiles(root) {
  const base = path.join(root, 'WEB', 'src', 'test', 'features');
  const files = [];
  async function visit(directory, relative = '') {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const name = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`El elemento ${name} es un enlace y no puede analizarse.`);
      } else if (entry.isDirectory()) {
        await visit(path.join(directory, entry.name), name);
      } else if (entry.isFile() && entry.name.endsWith('.feature')) {
        const content = await readFile(path.join(directory, entry.name));
        if (content.length > 30000) throw new Error(`El feature ${name} supera el límite permitido.`);
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(content); } catch {
          throw new Error(`El feature ${name} no está codificado en UTF-8.`);
        }
        files.push({ name, content: text, hash: createHash('sha256').update(content).digest('hex') });
        if (files.length > 50) throw new Error('Hay demasiados archivos feature para analizarlos.');
      }
    }
  }
  await visit(base);
  return files;
}

async function parseWebScenarios(python, files) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ['-I', '-B', '-c', parseScenariosScript], {
      shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], timeout: 15000,
    });
    let output = '';
    let errors = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { errors = (errors + chunk.toString('utf8')).slice(-2000); });
    child.stdin.on('error', (error) => { if (error.code !== 'EPIPE') reject(error); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) return reject(new Error(`No se pudieron analizar los escenarios WEB: ${errors.trim() || 'falló el intérprete.'}`));
      try { resolve(JSON.parse(output)); } catch { reject(new Error('El parser WEB devolvió una respuesta inválida.')); }
    });
    child.stdin.end(JSON.stringify(files.map(({ name, content }) => ({ name, content }))), 'utf8');
  });
}

export async function listWebScenarios(root, parse = parseWebScenarios) {
  const files = await readScenarioFiles(root);
  if (!files.length) return [];
  const python = await webPython(root);
  const parsed = await parse(python, files);
  if (!Array.isArray(parsed)) throw new Error('El parser WEB devolvió una respuesta inválida.');
  const names = new Map();
  for (const item of parsed) {
    if (!item || typeof item.name !== 'string' || !item.name.trim() || typeof item.file !== 'string'
      || !Number.isInteger(item.line) || item.line < 1 || !Array.isArray(item.rows)
      || item.rows.some((line) => !Number.isInteger(line) || line < 1) || typeof item.special !== 'boolean'
      || !files.some((file) => file.name === item.file)) {
      throw new Error('El parser WEB devolvió escenarios inválidos.');
    }
    const key = item.name.normalize('NFC').toLocaleLowerCase();
    names.set(key, (names.get(key) || 0) + 1);
  }
  return parsed.map((item) => {
    const file = files.find((entry) => entry.name === item.file);
    const id = createHash('sha256').update(`${file.name}\0${file.hash}\0${item.line}`).digest('hex');
    let blockedReason = '';
    if (!item.rows.length) blockedReason = 'El Scenario Outline no tiene filas de ejemplos.';
    else if (item.special) blockedReason = 'Las etiquetas setup y teardown no se admiten para ejecución individual.';
    else if (names.get(item.name.normalize('NFC').toLocaleLowerCase()) > 1) blockedReason = 'Hay varios Scenario Outline con el mismo nombre.';
    return { id, name: item.name, file: item.file, line: item.line, rows: item.rows, blockedReason,
      firstStep: item.firstStep, examples: item.examples, declaredSheets: item.declaredSheets || [],
      gherkin: typeof item.gherkin === 'string' ? item.gherkin.slice(0, 4000) : '' };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export async function listWebCases(root) {
  const scenarios = await listWebScenarios(root);
  const workbookPath = path.join(root, 'WEB', 'src', 'test', 'resources', 'data', 'excel', 'Data.xlsx');
  const buffer = await readFile(workbookPath);
  if (buffer.length > 10 * 1024 * 1024) throw new Error('El Excel supera el límite de 10 MB.');
  const workbookHash = createHash('sha256').update(buffer).digest('hex');
  const sheets = await readExcelFile(buffer);
  return scenarios.map((scenario) => {
    const declared = scenario.declaredSheets;
    if (!Array.isArray(declared) || declared.length > 1 || declared.some((name) => typeof name !== 'string' || !/^[A-Za-z0-9_]{1,31}$/.test(name))) {
      return { ...scenario, workbookHash, blockedReason: 'Declara una sola hoja válida con la etiqueta @hoja_Nombre.', cases: [] };
    }
    const knownSheet = webCaseSheets.get(scenario.firstStep);
    if (knownSheet && declared.length && declared[0] !== knownSheet) {
      return { ...scenario, workbookHash, blockedReason: 'La hoja declarada no coincide con la hoja conocida de este paso.', cases: [] };
    }
    const sheetName = declared[0] || knownSheet;
    if (!sheetName) return { ...scenario, workbookHash, blockedReason: scenario.blockedReason
      || 'Hoja no declarada. Solicita a Automation Engineer la etiqueta @hoja_NombreHoja y los steps que lean esa hoja.', cases: [] };
    const sheet = sheets.find((item) => item.sheet === sheetName);
    const header = sheet?.data[0];
    if (!header || !header.includes('Ejecutar')) return { ...scenario, workbookHash,
      blockedReason: `La hoja ${sheetName} no existe o no tiene la columna Ejecutar.`, cases: [] };
    const executionColumn = header.indexOf('Ejecutar');
    const titleColumn = header.indexOf('Escenario');
    const exampleRows = new Map();
    for (const example of scenario.examples || []) {
      const entries = Object.entries(example.values);
      if (entries.length !== 1 || entries[0][0] !== 'datos' || !/^[1-9][0-9]*$/.test(entries[0][1])) {
        return { ...scenario, workbookHash, blockedReason: 'Este escenario no tiene ejemplos compatibles con la selección por Excel.', cases: [] };
      }
      const index = Number(entries[0][1]);
      if (!Number.isSafeInteger(index) || exampleRows.has(index)) {
        return { ...scenario, workbookHash, blockedReason: 'El escenario contiene índices de datos duplicados o inválidos.', cases: [] };
      }
      exampleRows.set(index, example.line);
    }
    const cases = sheet.data.slice(1).map((row, offset) => {
      const index = offset + 1;
      const title = titleColumn < 0 ? '' : row[titleColumn];
      return {
        id: createHash('sha256').update(`${scenario.id}\0${workbookHash}\0${sheetName}\0${index}`).digest('hex'),
        index, line: exampleRows.get(index) || null,
        name: typeof title === 'string' && title.trim() ? title.trim() : `Caso ${index}`,
        execution: String(row[executionColumn] || '').trim(),
      };
    });
    return { ...scenario, sheet: sheetName, sheetDeclared: declared.length > 0, workbookHash, cases };
  });
}

export async function listWebTags(root) {
  const directory = path.join(root, 'WEB', 'src', 'test', 'features');
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.feature'));
  const tags = new Map();
  for (const entry of files) {
    const text = await readFile(path.join(directory, entry.name), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      if (!/^\s*@/.test(line)) continue;
      for (const part of line.trim().split(/\s+/)) {
        const tag = part.startsWith('@') ? part.slice(1) : '';
        if (tagPattern.test(tag)) {
          if (!tags.has(tag)) tags.set(tag, []);
          if (!tags.get(tag).includes(entry.name)) tags.get(tag).push(entry.name);
        }
      }
    }
  }
  return [...tags].map(([tag, filesForTag]) => ({ tag, files: filesForTag })).sort((a, b) => a.tag.localeCompare(b.tag));
}

export async function readWebFeatures(root) {
  const directory = path.join(root, 'WEB', 'src', 'test', 'features');
  const entries = await readdir(directory, { withFileTypes: true });
  const features = [];
  for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith('.feature'))) {
    const content = await readFile(path.join(directory, entry.name), 'utf8');
    if (content.length > 30000) throw new Error('Un archivo feature supera el límite permitido para análisis.');
    features.push({ name: entry.name, content });
  }
  if (features.length > 50) throw new Error('Hay demasiados archivos feature para analizarlos en una consulta.');
  return features;
}

export async function runWebTag(root, tag) {
  if (typeof tag !== 'string' || !tagPattern.test(tag)) {
    throw Object.assign(new Error('Etiqueta de prueba inválida.'), { status: 400 });
  }

  const tags = await listWebTags(root);
  if (!tags.some((item) => item.tag === tag)) {
    throw Object.assign(new Error('La etiqueta ya no existe en el framework WEB.'), { status: 400 });
  }
  const result = await runWebProcess(root, [`--tags=${tag}`]);
  return { ...result, tag };
}

export async function runWebScenario(root, scenarioId, { listScenarios = listWebScenarios, runProcess = runWebProcess } = {}) {
  if (typeof scenarioId !== 'string' || !scenarioIdPattern.test(scenarioId)) {
    throw Object.assign(new Error('Identificador de caso inválido.'), { status: 400 });
  }
  const scenarios = await listScenarios(root);
  const scenario = scenarios.find((item) => item.id === scenarioId);
  if (!scenario) throw Object.assign(new Error('El caso cambió o ya no existe; actualiza la lista.'), { status: 409 });
  if (scenario.blockedReason) throw Object.assign(new Error(scenario.blockedReason), { status: 409 });
  const feature = path.join('src', 'test', 'features', scenario.file);
  const locations = scenario.rows.map((line) => `${feature}:${line}`);
  if (locations.reduce((size, location) => size + location.length + 3, 0) > 28000) {
    throw Object.assign(new Error('El caso tiene demasiadas filas de ejemplos para ejecutarlo individualmente.'), { status: 409 });
  }
  const result = await runProcess(root, ['--format=json.pretty', '--tags=~setup', '--tags=~teardown', ...locations]);
  return { ...result, scenario: { name: scenario.name, file: scenario.file, line: scenario.line } };
}

export async function resolveWebCases(root, selections, listCases) {
  if (!Array.isArray(selections) || !selections.length || selections.length > 50
    || selections.some((item) => !item || typeof item.scenarioId !== 'string' || !scenarioIdPattern.test(item.scenarioId)
      || !Array.isArray(item.caseIds) || !item.caseIds.length || item.caseIds.length > 500
      || item.caseIds.some((id) => typeof id !== 'string' || !scenarioIdPattern.test(id))
      || new Set(item.caseIds).size !== item.caseIds.length)
    || new Set(selections.map((item) => item.scenarioId)).size !== selections.length) {
    throw Object.assign(new Error('Selecciona escenarios y casos válidos, sin repetir.'), { status: 400 });
  }
  const scenarios = await listCases(root);
  const chosen = [];
  for (const selection of selections) {
    const scenario = scenarios.find((item) => item.id === selection.scenarioId);
    if (!scenario || scenario.blockedReason) throw Object.assign(new Error(scenario?.blockedReason || 'El escenario cambió; actualiza la lista.'), { status: 409 });
    const selectedCases = selection.caseIds.map((id) => scenario.cases.find((item) => item.id === id));
    if (selectedCases.some((item) => !item)) throw Object.assign(new Error('El Excel cambió; actualiza la lista.'), { status: 409 });
    if (selectedCases.some((item) => !['SI', 'NO'].includes(item.execution))) {
      throw Object.assign(new Error('La columna Ejecutar debe contener SI o NO en los casos seleccionados.'), { status: 409 });
    }
    chosen.push({ scenario, cases: selectedCases });
  }
  return chosen;
}

export async function proposeWebCases(root, selections, { listCases = listWebCases } = {}) {
  const chosen = await resolveWebCases(root, selections, listCases);
  const files = new Map();
  for (const { scenario, cases } of chosen) {
    const missing = cases.filter((item) => !item.line);
    if (!missing.length) continue;
    if (!/^[A-Za-z0-9_-]{1,80}\.feature$/.test(scenario.file) || !scenario.rows.length) {
      throw Object.assign(new Error('No se puede proponer automáticamente este feature; solicita el cambio a Automation Engineer.'), { status: 409 });
    }
    if (!files.has(scenario.file)) files.set(scenario.file, []);
    files.get(scenario.file).push({ id: scenario.id, scenarioLine: scenario.line, line: Math.max(...scenario.rows), indices: missing.map((item) => item.index) });
  }
  if (!files.size) throw Object.assign(new Error('Los casos seleccionados ya están incluidos en los features.'), { status: 409 });
  const changes = [];
  for (const [file, additions] of files) {
    const bytes = await readFile(path.join(root, 'WEB', 'src', 'test', 'features', file));
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (additions.some((item) => createHash('sha256').update(`${file}\0${hash}\0${item.scenarioLine}`).digest('hex') !== item.id)) {
      throw Object.assign(new Error('El feature cambió; actualiza la lista.'), { status: 409 });
    }
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    for (const addition of additions.sort((a, b) => b.line - a.line)) {
      const match = /^(\s*)\|\s*[1-9][0-9]*\s*\|\s*(?:#.*)?$/.exec(lines[addition.line - 1] || '');
      if (!match) throw Object.assign(new Error('El feature cambió o sus ejemplos requieren revisión manual.'), { status: 409 });
      lines.splice(addition.line, 0, ...addition.indices.map((index) => `${match[1]}| ${index} |`));
    }
    changes.push({ tipo: 'texto', ruta: `src\\test\\features\\${file}`, motivo: 'Agregar los casos seleccionados a Examples.', contenido: lines.join(newline) });
  }
  return { respuesta: 'Agrega las referencias a las filas seleccionadas; revisa y aprueba cada archivo.',
    workbookHash: chosen[0].scenario.workbookHash, cambios: changes };
}

export async function runWebCases(root, selections, { listCases = listWebCases, runProcess = runWebProcess, onOutput } = {}) {
  const selectionsWithCases = await resolveWebCases(root, selections, listCases);
  const locations = [];
  const sheets = {};
  const guardedSheets = new Set();
  const chosen = [];
  for (const { scenario, cases: selectedCases } of selectionsWithCases) {
    if (selectedCases.some((item) => !item.line)) throw Object.assign(new Error('Hay casos pendientes de aprobación en el feature.'), { status: 409 });
    const feature = path.join('src', 'test', 'features', scenario.file);
    for (const item of selectedCases) locations.push(`${feature}:${item.line}`);
    sheets[scenario.sheet] ||= [];
    if (scenario.sheetDeclared) guardedSheets.add(scenario.sheet);
    for (const item of selectedCases) if (!sheets[scenario.sheet].includes(item.index)) sheets[scenario.sheet].push(item.index);
    chosen.push({ name: scenario.name, file: scenario.file, cases: selectedCases.map(({ index, name }) => ({ index, name })) });
  }
  if (locations.reduce((size, location) => size + location.length + 3, 0) > 28000) {
    throw Object.assign(new Error('La selección supera el límite de ejecución.'), { status: 409 });
  }
  const args = ['--format=json.pretty', '--tags=~setup', '--tags=~teardown', ...locations];
  if (onOutput) args.unshift('--no-capture');
  const result = guardedSheets.size ? await runProcess(root, args, sheets, onOutput, [...guardedSheets])
    : onOutput ? await runProcess(root, args, sheets, onOutput) : await runProcess(root, args, sheets);
  return { ...result, scenarios: chosen };
}

async function runWebProcess(root, args, selectedCases, onOutput, guardedSheets = []) {
  const web = path.join(root, 'WEB');
  const python = await webPython(root);
  const command = selectedCases ? ['-u', '-c', runSelectedCasesScript,
    JSON.stringify({ selected: selectedCases, guarded: guardedSheets })] : ['-u', '-m', 'behave'];
  const launch = (processArgs) => new Promise((resolve, reject) => {
    const child = spawn(python, [...command, ...processArgs], {
      cwd: web, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    let output = '';
    const capture = (text) => {
      if (!text) return;
      output = (output + text).slice(-30000);
      if (onOutput) onOutput(text);
    };
    for (const stream of [child.stdout, child.stderr]) {
      const decoder = new StringDecoder('utf8');
      stream.on('data', (chunk) => capture(decoder.write(chunk)));
      stream.on('end', () => capture(decoder.end()));
    }
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ exitCode: code, signal, output }));
  });
  if (guardedSheets.length) {
    if (onOutput) onOutput('Comprobando las definiciones de los pasos antes de ejecutar...\n');
    const preflight = await launch(['--dry-run', '--format=plain', ...args.filter((arg) => !arg.startsWith('--format='))]);
    if (preflight.exitCode !== 0 || preflight.signal) {
      const message = 'No se inició la ejecución: faltan definiciones de pasos o falló la comprobación previa.\n';
      if (onOutput) onOutput(message);
      return { ...preflight, output: `${message}${preflight.output}`.slice(-30000) };
    }
  }
  return launch([...args, '--outfile', 'json.pretty.output']);
}

export async function saveWebDraft(root, files) {
  const resolvedRoot = await realpath(root);
  const web = await realpath(path.join(root, 'WEB'));
  const relative = path.relative(resolvedRoot, web);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('El directorio WEB está fuera del framework configurado.');
  }
  const parent = path.join(web, 'propuestas');
  await mkdir(parent, { recursive: true });
  const info = await lstat(parent);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('La carpeta de propuestas no es un directorio seguro.');
  const folder = path.join(parent, randomUUID());
  await mkdir(folder);
  const created = [];
  try {
    for (const file of files) {
      const target = path.join(folder, file.nombre);
      await writeFile(target, file.contenido, { encoding: 'utf8', flag: 'wx' });
      created.push(target);
    }
  } catch (error) {
    try {
      for (const target of created) await unlink(target);
      await rmdir(folder);
    } catch (cleanupError) {
      throw new Error(`No se guardó la propuesta y falló la limpieza de ${folder}: ${cleanupError.message}`);
    }
    throw error;
  }
  return folder;
}
