import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { venvPython } from './paths.js';

const script = `
import ast, json, sys
from behave.model import ScenarioOutline
from behave.parser import parse_feature
from behave.matchers import ParseMatcher, CFParseMatcher, RegexMatcher

payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))
matchers = {"parse": ParseMatcher, "cfparse": CFParseMatcher, "re": RegexMatcher}
definitions = []
uncertain = []
for file in payload["steps"]:
    try:
        tree = ast.parse(file["contenido"])
    except SyntaxError:
        uncertain.append(file["ruta"] + ": sintaxis inválida")
        continue
    names = {}
    modules = set()
    matcher = "parse"
    page_imports = {}
    for node in tree.body:
        if isinstance(node, ast.ImportFrom) and node.module and node.module.startswith("src.test.pages.") and ".Objects" not in node.module:
            for item in node.names:
                page_imports[item.asname or item.name] = (node.module, item.name)
    page_bindings = {}
    for node in ast.walk(tree):
        if not isinstance(node, (ast.Assign, ast.AnnAssign)) or not isinstance(node.value, ast.Call) or not isinstance(node.value.func, ast.Name):
            continue
        page = page_imports.get(node.value.func.id)
        if not page:
            continue
        targets = node.targets if isinstance(node, ast.Assign) else [node.target]
        for target in targets:
            if isinstance(target, ast.Name):
                page_bindings[target.id] = page
            elif isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name) and target.value.id == "context":
                page_bindings["context." + target.attr] = page
    for node in tree.body:
        if isinstance(node, ast.ImportFrom) and node.module == "behave":
            for item in node.names:
                if item.name == "*":
                    names.update({name: name for name in ("given", "when", "then", "step", "use_step_matcher")})
                else:
                    names[item.asname or item.name] = item.name
        elif isinstance(node, ast.Import):
            modules.update(item.asname or item.name for item in node.names if item.name == "behave")
        elif isinstance(node, ast.Expr) and isinstance(node.value, ast.Call):
            call = node.value
            name = names.get(call.func.id) if isinstance(call.func, ast.Name) else (
                call.func.attr if isinstance(call.func, ast.Attribute) and isinstance(call.func.value, ast.Name)
                and call.func.value.id in modules else None)
            if name == "use_step_matcher":
                matcher = call.args[0].value if len(call.args) == 1 and isinstance(call.args[0], ast.Constant) and isinstance(call.args[0].value, str) else None
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for decorator in node.decorator_list:
                if not isinstance(decorator, ast.Call):
                    continue
                func = decorator.func
                name = names.get(func.id) if isinstance(func, ast.Name) else (
                    func.attr if isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name)
                    and func.value.id in modules else None)
                if name not in ("given", "when", "then", "step"):
                    continue
                if matcher not in matchers or len(decorator.args) != 1 or not isinstance(decorator.args[0], ast.Constant) or not isinstance(decorator.args[0].value, str):
                    uncertain.append(file["ruta"] + ": decorador o matcher dinámico")
                    continue
                try:
                    match = matchers[matcher](None, decorator.args[0].value)
                    body = node.body
                    if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
                        body = body[1:]
                    placeholder = bool(body and isinstance(body[0], ast.Raise) and (
                        isinstance(body[0].exc, ast.Name) and body[0].exc.id == "NotImplementedError" or
                        isinstance(body[0].exc, ast.Call) and isinstance(body[0].exc.func, ast.Name) and body[0].exc.func.id == "NotImplementedError"))
                    definitions.append((name, match, file["ruta"], placeholder, node, page_bindings))
                except Exception:
                    uncertain.append(file["ruta"] + ": patrón o tipo personalizado no comprobable")
        elif isinstance(node, (ast.If, ast.Try, ast.For, ast.While, ast.With)):
            if any(isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)) and item.decorator_list for item in ast.walk(node)):
                uncertain.append(file["ruta"] + ": definiciones condicionales")

issues = []
count = 0
seen = set()
page_files = {file["ruta"].replace("\\\\", ".")[:-3].lower(): file for file in payload["pages"]}
objects_file = next((file for file in payload["objects"] if file["ruta"].lower().endswith("\\\\objects\\\\excelobjects.py")), None)
constants = {}
if objects_file:
    try:
        for node in ast.parse(objects_file["contenido"]).body:
            if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
                for target in node.targets:
                    if isinstance(target, ast.Name):
                        constants[target.id] = node.value.value
    except SyntaxError:
        uncertain.append(objects_file["ruta"] + ": sintaxis inválida")

def add_issue(file, kind, step, message):
    key = (file, kind, step, message)
    if key not in seen:
        seen.add(key)
        issues.append({"archivo": file, "tipo": kind, "paso": step, "problema": message})

def page_calls(node, bindings):
    found = []
    for item in ast.walk(node):
        if not isinstance(item, ast.Call) or not isinstance(item.func, ast.Attribute):
            continue
        receiver = item.func.value
        name = receiver.id if isinstance(receiver, ast.Name) else (
            "context." + receiver.attr if isinstance(receiver, ast.Attribute)
            and isinstance(receiver.value, ast.Name) and receiver.value.id == "context" else None)
        if name in bindings:
            found.append((*bindings[name], item.func.attr))
    return found

def inspect_page(module, class_name, method_name, declared_sheet, feature_file, step_name):
    page = page_files.get(module.lower())
    if not page:
        add_issue(feature_file, "page", step_name, "no se encontró el módulo de page " + module)
        return False
    try:
        tree = ast.parse(page["contenido"])
    except SyntaxError:
        add_issue(page["ruta"], "page", step_name, "la page tiene sintaxis inválida")
        return False
    cls = next((node for node in tree.body if isinstance(node, ast.ClassDef) and node.name == class_name), None)
    if not cls:
        add_issue(page["ruta"], "page", step_name, "no se encontró la clase " + class_name)
        return False
    methods = {node.name: node for node in cls.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))}
    if method_name not in methods:
        add_issue(page["ruta"], "page", step_name, "no se encontró el método " + class_name + "." + method_name)
        return False
    aliases = set()
    direct = {}
    readers = set()
    reader_modules = set()
    for node in tree.body:
        if isinstance(node, ast.Import):
            for item in node.names:
                if item.name == "src.test.pages.Objects.excelObjects" and item.asname:
                    aliases.add(item.asname)
                if item.name == "src.test.library.excel_reader" and item.asname:
                    reader_modules.add(item.asname)
        elif isinstance(node, ast.ImportFrom):
            if node.module == "src.test.pages.Objects":
                aliases.update(item.asname or item.name for item in node.names if item.name == "excelObjects")
            elif node.module == "src.test.pages.Objects.excelObjects":
                direct.update({item.asname or item.name: item.name for item in node.names})
            elif node.module == "src.test.library.excel_reader":
                readers.update(item.asname or item.name for item in node.names if item.name == "data")
    def constant(node):
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id in aliases:
            return (constants.get(node.attr), node.attr)
        if isinstance(node, ast.Name) and node.id in direct:
            return (constants.get(direct[node.id]), direct[node.id])
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return (node.value, None)
        return (None, None)
    pending = [method_name]
    visited = set()
    columns = []
    data_calls = []
    while pending:
        method = pending.pop()
        if method in visited or method not in methods:
            continue
        visited.add(method)
        for node in ast.walk(methods[method]):
            if isinstance(node, ast.Call):
                func = node.func
                if isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name) and func.value.id == "self" and func.attr in methods:
                    pending.append(func.attr)
                is_reader = isinstance(func, ast.Name) and func.id in readers or (
                    isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name)
                    and func.value.id in reader_modules and func.attr == "data")
                if is_reader:
                    data_calls.append(node)
            elif isinstance(node, ast.Subscript):
                value, name = constant(node.slice)
                if name:
                    columns.append((value, name))
            elif isinstance(node, ast.Compare):
                operands = [node.left, *node.comparators]
                read = [constant(item.slice)[0] for item in operands if isinstance(item, ast.Subscript) and constant(item.slice)[1]]
                literals = [item.value for item in operands if isinstance(item, ast.Constant) and isinstance(item.value, str)]
                if any(column != "Ejecutar" for column in read) and literals:
                    add_issue(page["ruta"], "datos", step_name, "la page compara un dato del Excel con el literal '" + literals[0][:40] + "'; los datos deben leerse del Excel y no validarse contra lo grabado")
    for value, name in columns:
        if value is None:
            add_issue(page["ruta"], "objects", step_name, "falta la constante excelObjects." + name)
        elif declared_sheet in payload["headers"] and value not in payload["headers"][declared_sheet]:
            add_issue(page["ruta"], "objects", step_name, "la columna " + value + " no existe ni está propuesta en " + declared_sheet)
    for position, row in enumerate(payload["rows"].get(declared_sheet, []), 1):
        for value, name in columns:
            if value and value != "Ejecutar" and value in payload["headers"].get(declared_sheet, []) and not str(row.get(value, "") or "").strip():
                add_issue(page["ruta"], "datos", step_name, "la fila propuesta " + str(position) + " de " + declared_sheet + " no tiene valor para la columna " + value + " que la page lee")
    for call in data_calls:
        if len(call.args) < 2:
            uncertain.append(page["ruta"] + ": argumentos Excel no comprobables")
            continue
        workbook, workbook_name = constant(call.args[0])
        sheet, sheet_name = constant(call.args[1])
        if not workbook_name or not sheet_name:
            add_issue(page["ruta"], "objects", step_name, "la lectura Excel no usa constantes verificables de excelObjects")
        for value, name in ((workbook, workbook_name), (sheet, sheet_name)):
            if name and value is None:
                add_issue(page["ruta"], "objects", step_name, "falta la constante excelObjects." + name)
        if workbook and workbook != "Data.xlsx":
            add_issue(page["ruta"], "excel", step_name, "la page referencia otro archivo Excel: " + workbook)
        if sheet and declared_sheet and sheet != declared_sheet:
            add_issue(page["ruta"], "excel", step_name, "la page usa la hoja " + sheet + " y el escenario declara " + declared_sheet)
        if sheet and sheet not in payload["headers"]:
            add_issue(page["ruta"], "excel", step_name, "la hoja " + sheet + " no existe ni está propuesta")
        if not workbook or not sheet:
            uncertain.append(page["ruta"] + ": nombre de Excel u hoja no comprobable")
    return bool(data_calls)

inspected_links = set()
scenario_data = {}
for file in payload["features"]:
    try:
        feature = parse_feature(file["contenido"], filename=file["ruta"])
        if not feature:
            raise ValueError("feature vacío")
        for scenario in feature.scenarios:
            scenarios = list(scenario) if isinstance(scenario, ScenarioOutline) else [scenario]
            if not scenarios:
                uncertain.append(file["ruta"] + ": escenario sin ejemplos")
            for case in scenarios:
                declared = [str(tag)[5:] for tag in case.effective_tags if str(tag).startswith("hoja_")]
                declared_sheet = declared[0] if len(declared) == 1 else None
                scenario_key = (file["ruta"], scenario.name, declared_sheet)
                if declared_sheet:
                    scenario_data.setdefault(scenario_key, False)
                if payload["check_data"] and isinstance(scenario, ScenarioOutline):
                    sheets = [str(tag)[5:] for tag in case.effective_tags if str(tag).startswith("hoja_")]
                    data_issue = None
                    if len(sheets) != 1:
                        data_issue = "declara exactamente una etiqueta @hoja_NombreHoja"
                    elif sheets[0] not in payload["sheets"]:
                        data_issue = "la hoja declarada no existe ni está propuesta: " + sheets[0]
                    else:
                        try:
                            value = case._row["datos"]
                            if not value.isascii() or not value.isdigit() or int(value) < 1:
                                raise ValueError()
                            if int(value) > payload["sheets"][sheets[0]]:
                                data_issue = "el índice " + value + " no existe ni está propuesto en " + sheets[0]
                        except (AttributeError, KeyError, TypeError, ValueError):
                            data_issue = "Examples debe contener un índice positivo en la columna datos"
                    if data_issue:
                        key = (file["ruta"], scenario.name, "datos", data_issue)
                        if key not in seen:
                            seen.add(key)
                            issues.append({"archivo": file["ruta"], "tipo": "datos", "paso": scenario.name, "problema": data_issue})
                steps = (feature.background.steps if feature.background else []) + case.steps
                for step in steps:
                    count += 1
                    matched = []
                    for kind, matcher, source, placeholder, node, bindings in definitions:
                        if kind in (step.step_type, "step"):
                            try:
                                if matcher.match(step.name):
                                    matched.append((source, placeholder, node, bindings))
                            except Exception:
                                uncertain.append(source + ": coincidencia no comprobable")
                    issue = None
                    if not matched:
                        issue = "sin coincidencia estática"
                    elif len(matched) > 1:
                        issue = "posibles definiciones ambiguas"
                    elif matched[0][1]:
                        issue = "definición pendiente (NotImplementedError)"
                    if issue:
                        add_issue(file["ruta"], step.step_type, step.name, issue)
                    if len(matched) == 1 and not matched[0][1]:
                        calls = page_calls(matched[0][2], matched[0][3])
                        if not calls:
                            add_issue(matched[0][0], "page", step.name, "no se detectó una llamada a page; revisa la delegación")
                        for module, cls, method in calls:
                            link = (*scenario_key, module, cls, method)
                            if link in inspected_links:
                                continue
                            inspected_links.add(link)
                            if inspect_page(module, cls, method, declared_sheet, file["ruta"], step.name) and declared_sheet:
                                scenario_data[scenario_key] = True
    except Exception as error:
        uncertain.append(file["ruta"] + ": no se pudo analizar (" + type(error).__name__ + ")")
for (file, scenario, sheet), found in scenario_data.items():
    if not found:
        add_issue(file, "excel", scenario, "no se encontró lectura de la hoja " + sheet + " en las pages llamadas; revisa la conexión")

references = {}
for file in payload["coverage_features"]:
    try:
        feature = parse_feature(file["contenido"], filename=file["ruta"])
        if not feature:
            raise ValueError("feature vacío")
        for scenario in feature.scenarios:
            cases = list(scenario) if isinstance(scenario, ScenarioOutline) else [scenario]
            for case in cases:
                steps = (feature.background.steps if feature.background else []) + case.steps
                for step in steps:
                    for kind, matcher, source, placeholder, node, bindings in definitions:
                        if source not in payload["target_steps"] or kind not in (step.step_type, "step"):
                            continue
                        try:
                            if matcher.match(step.name):
                                key = (source, id(matcher))
                                reference = {"archivo": file["ruta"], "escenario": scenario.name,
                                    "estado": "propuesto" if file["ruta"] in payload["proposed_features"] else "existente"}
                                found = references.setdefault(key, [])
                                if reference not in found:
                                    found.append(reference)
                        except Exception:
                            uncertain.append(source + ": referencia Gherkin no comprobable")
    except Exception as error:
        uncertain.append(file["ruta"] + ": referencias Gherkin no comprobables (" + type(error).__name__ + ")")
gherkin = []
for kind, matcher, source, placeholder, node, bindings in definitions:
    if source not in payload["target_steps"]:
        continue
    found = references.get((source, id(matcher)), [])
    pattern = matcher.pattern
    gherkin.append({"archivoSteps": source, "paso": pattern, "referencias": found[:20]})
    if not found:
        add_issue(source, "feature", pattern,
            "ningún escenario Gherkin existente o propuesto coincide con este step; propón crear o modificar un .feature, o explica el contexto faltante")
sys.stdout.buffer.write(json.dumps({"comprobados": count, "problemas": issues[:50], "omitidos": max(0, len(issues)-50), "limitaciones": sorted(set(uncertain))[:20], "gherkin": gherkin[:50], "gherkinOmitidos": max(0, len(gherkin)-50)}, ensure_ascii=True).encode("ascii"))
`;

export async function inspectBehaveAlignment(root, context, changes) {
  const files = new Map(context.files.map((file) => [file.ruta.toLowerCase(), file]));
  for (const change of changes) {
    if (change.tipo === 'texto') files.set(change.ruta.toLowerCase(), change);
    if (change.tipo === 'eliminar') files.delete(change.ruta.toLowerCase());
  }
  const all = [...files.values()];
  const proposedFeatures = changes.filter((change) => change.tipo === 'texto' && /\\features\\[^\\]+\.feature$/i.test(change.ruta));
  const coverageFeatures = all.filter((file) => /\\features\\[^\\]+\.feature$/i.test(file.ruta));
  const features = proposedFeatures.length ? proposedFeatures : coverageFeatures;
  const steps = all.filter((file) => /\\features\\steps\\[^\\]+\.py$/i.test(file.ruta));
  const proposedSteps = changes.filter((change) => change.tipo === 'texto' && /\\features\\steps\\[^\\]+\.py$/i.test(change.ruta));
  const targetSteps = (proposedSteps.length ? proposedSteps : steps).map((file) => file.ruta);
  const pages = all.filter((file) => /\\pages\\[^\\]+\.py$/i.test(file.ruta));
  const objects = all.filter((file) => /\\pages\\Objects\\[^\\]+\.py$/i.test(file.ruta));
  const sheets = Object.assign(Object.create(null),
    Object.fromEntries((context.workbook?.sheets || []).map((sheet) => [sheet.name, sheet.nextIndex - 1])));
  const headers = Object.assign(Object.create(null),
    Object.fromEntries((context.workbook?.sheets || []).map((sheet) => [sheet.name, [...sheet.headers || []]])));
  const rows = Object.assign(Object.create(null), {});
  for (const change of changes) {
    if (change.tipo !== 'excel') continue;
    for (const sheet of change.hojas || []) {
      if (sheet.crear === true) {
        sheets[sheet.hoja] = 0;
        headers[sheet.hoja] = [];
      }
      if (Array.isArray(sheet.columnas) && Object.hasOwn(headers, sheet.hoja)) headers[sheet.hoja].push(...sheet.columnas);
      if (Array.isArray(sheet.filas) && Object.hasOwn(sheets, sheet.hoja)) {
        sheets[sheet.hoja] += sheet.filas.length;
        rows[sheet.hoja] = [...(rows[sheet.hoja] || []), ...sheet.filas.filter((row) => row && typeof row === 'object')];
      }
    }
  }
  if (!features.length && !steps.length) return { estado: 'no_comprobado', mensaje: 'No hay features ni steps para comparar.' };
  const python = venvPython(root);
  return new Promise((resolve) => {
    const child = spawn(python, ['-I', '-B', '-c', script], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let finished = false;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ estado: 'no_comprobado', mensaje: 'La comparación de steps excedió el tiempo permitido.' });
    }, 15000);
    const out = new StringDecoder('utf8');
    const err = new StringDecoder('utf8');
    child.stdout.on('data', (data) => { stdout += out.write(data); });
    child.stdout.on('end', () => { stdout += out.end(); });
    child.stderr.on('data', (data) => { stderr = (stderr + err.write(data)).slice(-2000); });
    child.stderr.on('end', () => { stderr = (stderr + err.end()).slice(-2000); });
    child.stdin.on('error', () => {});
    child.once('error', (error) => finish({ estado: 'no_comprobado', mensaje: `No se pudo comparar con Behave: ${error.message}` }));
    child.once('close', (code) => {
      if (code !== 0) return finish({ estado: 'no_comprobado', mensaje: `No se pudo comparar con Behave: ${stderr.trim() || `código ${code}`}` });
      try {
        finish({ estado: 'analizado', alcance: proposedFeatures.length ? 'features propuestos' : 'features existentes', ...JSON.parse(stdout) });
      } catch {
        finish({ estado: 'no_comprobado', mensaje: 'Behave devolvió una comparación inválida.' });
      }
    });
    child.stdin.end(JSON.stringify({
      features, steps, pages, objects, sheets, headers, rows, check_data: proposedFeatures.length > 0,
      coverage_features: coverageFeatures, target_steps: targetSteps, proposed_features: proposedFeatures.map((file) => file.ruta),
    }), 'utf8');
  });
}
