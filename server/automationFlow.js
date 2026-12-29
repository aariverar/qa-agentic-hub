import { appNameOf, assertSentence, existingStepPatterns, pageSentence, stepSentence, uniqueSentence } from './gherkinStyle.js';
import { businessSentence, linkCoverage } from '../shared/caseBrief.js';

const workbookPath = 'src\\test\\resources\\data\\excel\\Data.xlsx';
const objectsPath = 'src\\test\\pages\\Objects\\excelObjects.py';
const featurePattern = /\\features\\[^\\]+\.feature$/i;
const maxFileLength = 29000;
const unsafeXml = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const actions = ['click', 'fill', 'select', 'check', 'press', 'assert'];
const withExpected = new Set(['text', 'contains', 'value', 'url']);

const py = (value) => JSON.stringify(value).replace(/[\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16)}`);
const words = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, ' ').trim();

function baseSlug(steps) {
  let host = 'web';
  try {
    host = new URL(steps[0].page).hostname.replace(/^www\./, '');
  } catch {
    // La URL ya fue validada al recibir la grabación; se conserva un nombre genérico.
  }
  const parts = host.split('.').filter(Boolean);
  const readable = /^[\d.]+$/.test(host) || parts.length < 2 ? parts : parts.slice(0, -1);
  const name = words(readable.join(' ')).toLowerCase().replace(/ /g, '_').slice(0, 20) || 'web';
  return `flujo_${name}`;
}

function describe(step) {
  const parts = step.selector.split('>').map((part) => part.trim());
  const [, name] = parts.at(-1).match(/^\w+\[name="([^"]+)"\]$/) ?? [];
  const tail = parts.length === 1 ? (name ?? parts[0]) : `${parts[0].match(/^#[^\s:.[]+/)?.[0] ?? ''} ${parts.at(-1).replace(/:nth-of-type\((\d+)\)/g, ' $1')}`;
  // El nombre que el grabador leyó de la página (etiqueta, texto del botón, placeholder) es mejor que uno deducido del selector.
  const label = words(step.label ?? '').slice(0, 40) || words(tail).slice(0, 40) || 'elemento';
  return {
    label,
    text: {
      click: `hace clic en ${label}`,
      fill: `completa ${label}`,
      select: `selecciona una opcion en ${label}`,
      check: `marca o desmarca ${label}`,
      press: `presiona ${words(step.value) || 'una tecla'} en ${label}`,
    }[step.action],
  };
}

function findConstant(content, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return content.match(new RegExp(`^([A-Za-z_]\\w*)\\s*=\\s*["']${escaped}["']\\s*(?:#.*)?$`, 'm'))?.[1] ?? null;
}

function plan(steps, framework, limit, title = '', context = {}) {
  const existing = new Set((framework.archivos ?? []).map((file) => file.ruta.toLowerCase()));
  const sheets = new Set((framework.excel.hojas ?? []).map((sheet) => sheet.name.toLowerCase()));
  const objects = (framework.archivos ?? []).find((file) => file.ruta.toLowerCase() === objectsPath.toLowerCase());
  const objectsText = objects?.contenido ?? '';
  const base = baseSlug(steps);
  let slug = base;
  let copy = 1;
  for (let n = 2; ; n++) {
    const taken = [`src\\test\\features\\${slug}.feature`, `src\\test\\features\\steps\\steps_${slug}.py`,
      `src\\test\\pages\\page_${slug}.py`].some((file) => existing.has(file))
      || sheets.has(slug) || objectsText.includes(slug);
    if (!taken) break;
    slug = `${base}_${n}`;
    copy = n;
  }

  const first = steps.findIndex((step) => step.tab === 1 && step.action === 'navigate');
  const startUrl = (steps[first] ?? steps[0]).page;
  const interactions = steps.filter((step) => actions.includes(step.action)).slice(0, limit);
  const lastIndex = steps.indexOf(interactions.at(-1));
  const nextIndex = steps.findIndex((step, index) => index > lastIndex && actions.includes(step.action));
  const finalStep = steps.slice(lastIndex + 1, nextIndex < 0 ? undefined : nextIndex)
    .filter((step) => step.action === 'navigate').at(-1) ?? interactions.at(-1);

  // Redacción de negocio: una frase por acción, sin selectores ni numeración, y sin chocar con los steps ya existentes.
  const patterns = existingStepPatterns(framework);
  const appName = appNameOf(startUrl);
  const taken = new Set();
  const sentences = new Map();
  const sentenceFor = (sentence, kind) => {
    if (!sentences.has(sentence)) {
      const text = uniqueSentence(sentence, patterns, taken, appName);
      taken.add(text);
      sentences.set(sentence, { text, key: `paso_${sentences.size + 1}`, numbers: [], kind });
    }
    return sentences.get(sentence);
  };
  const hasAssertions = interactions.some((step) => step.action === 'assert');
  const given = uniqueSentence(`Usuario ingresa a la web de ${appName}${copy > 1 ? ` ${copy}` : ''} "{datos}"`, patterns, taken, appName);
  taken.add(given);
  // Con validaciones grabadas no hace falta la verificación inferida de la página final (más débil).
  const then = hasAssertions ? '' : uniqueSentence(pageSentence(finalStep.page), patterns, taken, appName);
  if (then) taken.add(then);
  const cleanTitle = String(title ?? '').replace(/["{}<>\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const featureTitle = cleanTitle || `Recorrido en ${appName}${copy > 1 ? ` (${copy})` : ''}`;

  const usedColumns = new Set(['ejecutar', 'url']);
  const columns = [];
  const protectedFields = [];
  // Si el caso de prueba está vinculado, las acciones seguidas de un mismo paso del caso forman una sola frase del escenario,
  // escrita con las palabras del caso; el resto sigue teniendo una frase por acción.
  const caseSteps = Array.isArray(context.caseSteps) ? context.caseSteps : [];
  const linkOf = (step) => (Number.isInteger(step.casoPaso) && businessSentence(caseSteps[step.casoPaso - 1]) ? step.casoPaso : 0);
  const groupAt = [];
  interactions.forEach((step, index) => {
    const link = linkOf(step);
    const last = groupAt[index - 1];
    groupAt[index] = link && last && last.link === link ? last : { link, first: index };
  });
  const uses = [];
  const groupMembers = {};
  const items = interactions.map((step, index) => {
    const { label, text } = describe(step);
    const isAssert = step.action === 'assert';
    const machine = isAssert ? assertSentence(step, step.label || label) : stepSentence(step, step.label || label);
    const group = groupAt[index];
    if (group.first === index) {
      const members = interactions.map((_, position) => position).filter((position) => groupAt[position] === group);
      const kind = members.every((position) => interactions[position].action === 'assert') ? 'then' : 'when';
      group.sentence = sentenceFor(group.link ? businessSentence(caseSteps[group.link - 1]) : machine, kind);
      group.sentence.numbers.push(index + 1);
      uses.push({ kind: group.sentence.kind, text: group.sentence.text });
      if (members.length > 1) groupMembers[index + 1] = members.map((position) => position + 1);
    }
    const sentence = group.sentence;
    const item = { action: step.action, tab: step.tab, frame: step.frame, selector: step.selector,
      key: step.action === 'press' ? step.value : '', text, labelText: step.label || label, human: group.link ? machine : sentence.text, stepKey: sentence.key, column: null, number: index + 1,
      assert: isAssert ? step.assertion.type : '', kind: sentence.kind, timeout: step.timeout ?? 10,
      alternatives: (step.locators ?? []).filter((item) => item.unique && item.selector !== step.selector).slice(0, 3).map((item) => item.selector) };
    const needsColumn = ['fill', 'select', 'check'].includes(step.action) || (isAssert && withExpected.has(step.assertion.type));
    if (needsColumn) {
      const stem = isAssert ? `esperado ${label}` : label;
      let name = stem.toLowerCase().replace(/ /g, '_');
      for (let n = 2; usedColumns.has(name); n++) name = `${stem.toLowerCase().replace(/ /g, '_')}_${n}`;
      usedColumns.add(name);
      const raw = isAssert ? step.assertion.expected : step.value;
      const value = raw === '[PROTEGIDO]' ? '[COMPLETAR]' : raw.replace(unsafeXml, '').slice(0, 500);
      if (raw === '[PROTEGIDO]') protectedFields.push(name);
      item.column = { name, value, constant: `col_${slug}_${name}` };
      columns.push(item.column);
    }
    return item;
  });
  return { slug, sheet: slug, startUrl, items, columns, finalStep, protectedFields, objectsText, appName, featureTitle,
    given, then, hasAssertions, sentences: [...sentences.values()], uses, groupMembers, caseTag: caseTagOf(context.brief?.id) };
}

const caseTagOf = (id) => {
  const value = String(id ?? '').replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^[^A-Za-z0-9_]+/, '').slice(0, 60);
  return value ? `@caso_${value}` : '';
};

function render(flow) {
  const { slug, sheet, startUrl, items, columns, finalStep, objectsText, featureTitle, given, then, sentences, uses, groupMembers, caseTag } = flow;
  const className = `page_${slug}`;
  const additions = [];
  const reference = (value, preferred) => {
    const found = findConstant(`${objectsText}\n${additions.join('\n')}`, value);
    if (found) return found;
    additions.push(`${preferred} = ${py(value)}`);
    return preferred;
  };
  const excelName = reference('Data.xlsx', 'nombreExcel');
  const sheetConstant = reference(sheet, `hoja_${slug}`);
  const executeColumn = reference('Ejecutar', `col_${slug}_ejecutar`);
  const urlColumn = reference('url', `col_${slug}_url`);
  for (const column of columns) additions.push(`${column.constant} = ${py(column.name)}`);

  const objectsContent = `${objectsText.replace(/\s*$/, '')}\n\n# Flujo grabado: ${slug}\n${additions.join('\n')}\n`;

  // Los localizadores viven en un archivo de Objects del flujo (como pide la arquitectura del framework): la page solo los importa.
  const locatorLines = items.filter((item) => item.selector).map((item) => {
    const stem = words(item.labelText).toUpperCase().replace(/ /g, '_').slice(0, 30) || 'ELEMENTO';
    item.selectorName = `SEL_${String(item.number).padStart(2, '0')}_${stem}`;
    item.alternativesName = `ALT_${String(item.number).padStart(2, '0')}_${stem}`;
    return `# Paso ${item.number}: ${item.human}\n${item.selectorName} = ${py(item.selector)}\n${item.alternativesName} = ${py(item.alternatives)}`;
  });
  const locatorsContent = `# Localizadores del flujo ${slug}: el principal (SEL_) y los alternativos que el grabador comprobó que apuntan a un solo elemento (ALT_).\n# Si la aplicación cambia un localizador, se corrige aquí y no en la page.\n\n${locatorLines.join('\n\n')}\n`;
  const table = items.map((item) => {
    const column = item.column ? `excelObjects.${item.column.constant}` : 'None';
    return `    {"accion": ${py(item.action)}, "tab": ${item.tab}, "frame": ${py(item.frame)}, "selector": ${item.selectorName ? `objetos.${item.selectorName}` : '""'}, `
      + `"alternativos": ${item.alternativesName ? `objetos.${item.alternativesName}` : '[]'}, "columna": ${column}, "tecla": ${py(item.key)}, "asercion": ${py(item.assert)}, `
      + `"espera": ${item.timeout}, "descripcion": ${py(item.human)}},`;
  }).join('\n');
  const keys = sentences.map((sentence) => `    ${py(sentence.key)}: [${sentence.numbers.join(', ')}],`).join('\n');
  const groups = Object.entries(groupMembers).map(([head, members]) => `    ${head}: [${members.join(', ')}],`).join('\n');
  const finalCheck = then ? `
    def verificar_pagina_final(self):
        pagina = self._pagina(TAB_FINAL)
        expect(pagina).to_have_url(re.compile('^' + re.escape(URL_FINAL)))
        self.evidencia(${py(then)})
` : '';
  const page = `import re
import time
from playwright.sync_api import expect
from src.test.library.excel_reader import data
from src.test.library.util_web import UTIL_WEB
import src.test.library.word_generate as generateWord
import src.test.pages.Objects.excelObjects as excelObjects
import src.test.pages.Objects.objects_${slug} as objetos

URL_FINAL = ${py(finalStep.page)}
TAB_FINAL = ${finalStep.tab}
PASOS = [
${table}
]
# Cada frase del escenario apunta a los pasos grabados que ejecuta (una misma frase puede repetirse en el recorrido).
FRASES = {
${keys}
}
# Cuando una frase del caso agrupa varias acciones grabadas, se ejecutan todas, en orden, al llegar a ella.
GRUPOS = {
${groups}
}


class ${className}:
    def __init__(self, context):
        self.context = context
        self._usadas = {}

    def lecturaexcel(self, datos):
        indice = int(datos)
        if indice < 1:
            raise ValueError('El índice de datos debe comenzar en 1')
        self.fila = data(excelObjects.${excelName}, excelObjects.${sheetConstant})[indice - 1]
        return self.fila[excelObjects.${executeColumn}]

    def inicializarWord(self):
        generateWord.generate_word_from_table(None, None, None, None)

    def evidencia(self, texto):
        generateWord.send_text(texto)
        self.context.nameImg.append(generateWord.add_image_to_word(self.context.page))

    def abrir_URL(self):
        self.context.page.goto(self.fila[excelObjects.${urlColumn}])
        self.evidencia('Se ingresa a la URL')

    def _pagina(self, tab):
        limite = time.time() + 10
        while len(self.context.pw_context.pages) < tab and time.time() < limite:
            self.context.page.wait_for_timeout(250)
        paginas = self.context.pw_context.pages
        pagina = paginas[min(tab, len(paginas)) - 1]
        pagina.bring_to_front()
        pagina.wait_for_load_state('domcontentloaded')
        self.context.page = pagina
        return pagina

    def _destino(self, pagina, frame):
        if not frame:
            return pagina
        limite = time.time() + 10
        while time.time() < limite:
            for marco in pagina.frames:
                if marco.url.split('?')[0].split('#')[0] == frame:
                    return marco
            pagina.wait_for_timeout(250)
        raise AssertionError('No se encontró el marco grabado: ' + frame)

    def _localizar(self, destino, paso):
        # Primero el localizador principal; si no aparece, los alternativos que el grabador comprobó que apuntan a un solo elemento.
        if paso['accion'] == 'assert' and paso['asercion'] == 'hidden':
            return destino.locator(paso['selector'])
        for posicion, selector in enumerate([paso['selector']] + paso['alternativos']):
            elemento = destino.locator(selector).first
            try:
                elemento.wait_for(state='attached', timeout=paso['espera'] * 1000 if posicion == 0 else 2000)
            except Exception:
                continue
            if posicion:
                self.evidencia('Se usó un localizador alternativo en: ' + paso['descripcion'])
            return UTIL_WEB.resaltar(elemento)
        raise AssertionError('No se encontró el elemento: ' + paso['descripcion'])

    def _validar(self, elemento, paso):
        tipo = paso['asercion']
        espera = paso['espera'] * 1000
        esperado = self.fila[paso['columna']] if paso['columna'] else None
        if tipo == 'text':
            expect(elemento).to_have_text(esperado, timeout=espera)
        elif tipo == 'contains':
            expect(elemento).to_contain_text(esperado, timeout=espera)
        elif tipo == 'value':
            expect(elemento).to_have_value(esperado, timeout=espera)
        elif tipo == 'visible':
            expect(elemento).to_be_visible(timeout=espera)
        elif tipo == 'hidden':
            expect(elemento).to_be_hidden(timeout=espera)
        elif tipo == 'enabled':
            expect(elemento).to_be_enabled(timeout=espera)
        elif tipo == 'disabled':
            expect(elemento).to_be_disabled(timeout=espera)
        elif tipo == 'checked':
            expect(elemento).to_be_checked(timeout=espera)
        elif tipo == 'unchecked':
            expect(elemento).not_to_be_checked(timeout=espera)

    def ejecutar_paso(self, numero):
        paso = PASOS[numero - 1]
        pagina = self._pagina(paso['tab'])
        accion = paso['accion']
        if accion == 'assert' and paso['asercion'] == 'url':
            expect(pagina).to_have_url(re.compile(re.escape(self.fila[paso['columna']])), timeout=paso['espera'] * 1000)
            self.evidencia(paso['descripcion'])
            return
        elemento = self._localizar(self._destino(pagina, paso['frame']), paso)
        if accion == 'click':
            elemento.click()
        elif accion == 'fill':
            elemento.fill(self.fila[paso['columna']])
        elif accion == 'select':
            elemento.select_option(value=self.fila[paso['columna']])
        elif accion == 'check':
            if self.fila[paso['columna']].lower() == 'true':
                elemento.check()
            else:
                elemento.uncheck()
        elif accion == 'press':
            elemento.press(paso['tecla'])
        elif accion == 'assert':
            self._validar(elemento, paso)
        self.evidencia(paso['descripcion'])

    def ejecutar_frase(self, frase):
        veces = self._usadas.get(frase, 0)
        self._usadas[frase] = veces + 1
        numero = FRASES[frase][veces]
        for paso in GRUPOS.get(numero, [numero]):
            self.ejecutar_paso(paso)
${finalCheck}`;

  const stepFunctions = sentences.map((sentence) => `@${sentence.kind}(${py(sentence.text)})
def ${sentence.key}(context):
    if context.state == 'NO-EXECUTED':
        return
    context.${className}.ejecutar_frase(${py(sentence.key)})
`).join('\n\n');
  const finalStepFunction = then ? `

@then(${py(then)})
def verificar_pagina_final(context):
    if context.state == 'NO-EXECUTED':
        return
    context.${className}.verificar_pagina_final()
` : '';
  const steps = `from behave import given, when, then
from src.test.pages.page_${slug} import ${className}


@given(${py(given)})
def iniciar_flujo(context, datos):
    context.state = None
    context.${className} = ${className}(context)
    ejecutar = context.${className}.lecturaexcel(datos)
    if ejecutar == 'NO':
        context.state = 'NO-EXECUTED'
        return
    if ejecutar != 'SI':
        raise ValueError('Ejecutar debe ser SI o NO')
    context.${className}.inicializarWord()
    context.${className}.abrir_URL()


${stepFunctions}${finalStepFunction}`;

  // Given → When (acciones) → Then (validaciones); el verbo cambia solo cuando cambia el tipo de paso.
  let previous = 'given';
  const lines = uses.map((use) => {
    const word = use.kind === previous ? 'And' : (use.kind === 'then' ? 'Then' : 'When');
    previous = use.kind;
    return `    ${word} ${use.text}`;
  });
  if (then) lines.push(`    ${previous === 'then' ? 'And' : 'Then'} ${then}`);
  const feature = `Feature: ${featureTitle}

  @hoja_${sheet}${caseTag ? ` ${caseTag}` : ''}
  Scenario Outline: ${featureTitle}
    Given ${given.replace('{datos}', '<datos>')}
${lines.join('\n')}

    Examples:
      | datos |
      | 1     |
`;

  const row = { Ejecutar: 'NO', url: startUrl, ...Object.fromEntries(columns.map((column) => [column.name, column.value])) };
  const paths = {
    feature: `src\\test\\features\\${slug}.feature`,
    steps: `src\\test\\features\\steps\\steps_${slug}.py`,
    page: `src\\test\\pages\\page_${slug}.py`,
    locators: `src\\test\\pages\\Objects\\objects_${slug}.py`,
  };
  const cambios = [
    { tipo: 'excel', ruta: workbookPath, motivo: `Hoja nueva ${sheet} con los datos ficticios del flujo grabado (Ejecutar=NO).`,
      hojas: [{ hoja: sheet, crear: true, columnas: ['Ejecutar', 'url', ...columns.map((column) => column.name)], filas: [row] }] },
    { tipo: 'texto', ruta: objectsPath, motivo: 'Agregar solo las constantes de la hoja y columnas nuevas, sin tocar las existentes.', contenido: objectsContent },
    { tipo: 'texto', ruta: paths.locators, motivo: 'Localizadores del flujo (principal y alternativos) en Objects, para corregirlos sin tocar la page.', contenido: locatorsContent },
    { tipo: 'texto', ruta: paths.page, motivo: 'Page nueva con los pasos grabados; los datos se leen de la fila del Excel y los localizadores de Objects.', contenido: page },
    { tipo: 'texto', ruta: paths.steps, motivo: 'Steps nuevos con textos únicos para evitar definiciones ambiguas.', contenido: steps },
    { tipo: 'texto', ruta: paths.feature, motivo: 'Feature nuevo con un Scenario Outline ejecutable asociado a la hoja nueva.', contenido: feature },
  ];
  return { cambios, lengths: [objectsContent, locatorsContent, page, steps, feature].map((text) => text.length), paths };
}

export function isNewFeature(change, framework) {
  const existing = new Set((framework.archivos ?? []).map((file) => file.ruta.toLowerCase()));
  return change?.tipo === 'texto' && featurePattern.test(change.ruta || '') && !existing.has(change.ruta.toLowerCase());
}

// Genera, sin consultar al modelo, un flujo completo y nuevo a partir de los pasos grabados.
export function buildNewFlow(recordedSteps, framework, reason = '', { title = '', caseSteps = null, brief = null } = {}) {
  if (!Array.isArray(recordedSteps) || !framework?.excel || !Array.isArray(framework.excel.hojas)
    || !recordedSteps.some((step) => actions.includes(step?.action) && typeof step.selector === 'string'
      && typeof step.page === 'string' && typeof step.value === 'string')) return null;
  const steps = recordedSteps.map((step) => ({ ...step, tab: step.tab ?? 1, frame: step.frame ?? '' }));
  const context = { caseSteps, brief };
  const caseTitle = brief?.titulo ? brief.titulo.replace(new RegExp(`^${String(brief.id ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s:.-]*`, 'i'), '') : '';
  const effectiveTitle = title || caseTitle;
  let limit = steps.length;
  let flow = plan(steps, framework, limit, effectiveTitle, context);
  let rendered = render(flow);
  while (limit > 1 && (rendered.lengths.some((length) => length > maxFileLength) || flow.columns.length > 90)) {
    limit = Math.min(limit - 1, Math.floor(limit * 0.8));
    flow = plan(steps, framework, limit, effectiveTitle, context);
    rendered = render(flow);
  }
  if (flow.startUrl.length > 500) return null;
  const total = steps.filter((step) => actions.includes(step.action)).length;
  const coverage = brief ? linkCoverage(brief, steps) : null;
  const resultEntry = coverage?.items.find((item) => item.tipo === 'resultado');
  const notes = [`Se creó un flujo nuevo e independiente (${flow.slug}): ${rendered.paths.feature}, ${rendered.paths.steps}, ${rendered.paths.page}, ${rendered.paths.locators} (localizadores), `
    + `la hoja ${flow.sheet} del Excel y sus constantes nuevas en excelObjects.py. No modifica los features, steps ni pages de otros flujos.`,
  'Cada paso grabado se ejecuta desde una frase del escenario escrita en lenguaje de negocio (sin selectores ni numeración) y todos los datos se leen de la fila del Excel; la fila se creó con Ejecutar="NO".',
  `El título («${flow.featureTitle}») y los nombres de los campos salen de lo grabado: revísalos y ajústalos para que reflejen la intención de negocio.`,
  resultEntry?.estado === 'cubierto' ? 'Las validaciones vinculadas al resultado esperado del caso comprueban lo que el caso pide.'
    : 'Las verificaciones se infieren de lo grabado (URL final de la navegación); no comprueban el resultado de negocio.'];
  if (coverage) {
    notes.push(`Vínculo con el caso ${brief.id}: ${coverage.cubiertos} de ${coverage.total} elementos del caso tienen acciones grabadas; `
      + 'las frases del escenario usan el texto del caso y la etiqueta del feature lo identifica para la trazabilidad.');
  }
  if (flow.items.length < total) notes.push(`Se incluyeron los primeros ${flow.items.length} de ${total} pasos por el límite de tamaño de los archivos.`);
  if (reason) notes.push(reason);
  const pending = [{
    tipo: 'aclarar', paso: 'Activar y revisar la fila de datos',
    motivo: 'La fila del Excel se crea con Ejecutar="NO" y con los valores observados en la grabación.',
    acciones: ['Revisar los datos ficticios de la hoja nueva', 'Cambiar Ejecutar a SI en la fila que se ejecutará'],
    verificacion: resultEntry?.estado === 'cubierto' ? 'Confirmar que el valor esperado de cada validación coincide con el resultado esperado del caso.'
      : 'Confirmar por escrito el resultado esperado del flujo; la verificación actual solo comprueba la URL final.',
  }];
  if (coverage) {
    const missing = coverage.items.filter((item) => item.estado === 'sin_accion');
    if (missing.length) {
      pending.push({
        tipo: 'aclarar', paso: `Completar lo que el caso pide y no se grabó (${missing.map((item) => (item.tipo === 'resultado' ? 'resultado esperado' : `paso ${item.n}`)).join(', ')})`,
        motivo: `El caso ${brief.id} pide: ${missing.map((item) => `«${item.texto}»`).join('; ')}. Ninguna acción grabada quedó vinculada a ello.`.slice(0, 600),
        acciones: ['Graba de nuevo el tramo que falta y vincula cada acción con el paso del caso', 'Para el resultado esperado, usa «Validar» sobre el elemento que lo muestra'],
        verificacion: 'Confirmar por escrito que cada paso del caso y su resultado esperado están cubiertos por la grabación.',
      });
    }
    if (coverage.sinPaso.length) {
      pending.push({
        tipo: 'aclarar', paso: `Acciones grabadas que no pertenecen a ningún paso del caso (${coverage.sinPaso.join(', ')})`,
        motivo: 'Esas acciones se ejecutan como frases propias del escenario, redactadas a partir de lo grabado.',
        acciones: ['Vincúlalas con el paso del caso que corresponda o elimínalas si sobran'],
        verificacion: 'Confirmar que el escenario no hace nada que el caso no pida.',
      });
    }
  }
  if (flow.protectedFields.length) {
    pending.push({
      tipo: 'aclarar', paso: 'Completar valores protegidos',
      motivo: `La grabación no guarda valores sensibles; las columnas ${flow.protectedFields.join(', ')} contienen [COMPLETAR].`,
      acciones: ['Sustituir [COMPLETAR] por un dato de prueba autorizado en el Excel, sin compartir secretos reales'],
      verificacion: 'Comprobar que la fila ya no contiene [COMPLETAR] antes de ejecutar.',
    });
  }
  return {
    respuesta: notes.join('\n\n').slice(0, 20000),
    cambios: rendered.cambios,
    planDatos: `Hoja nueva ${flow.sheet} con columnas Ejecutar, url${flow.columns.map((column) => `, ${column.name}`).join('')} y una fila ficticia con Ejecutar="NO".`,
    siguientesPasos: pending,
  };
}
