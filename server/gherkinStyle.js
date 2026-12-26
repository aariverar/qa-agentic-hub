// Estilo de Gherkin legible por personas de negocio: reglas para el agente, redacción de los flujos generados sin modelo y un
// revisor automático que detecta el «estilo máquina» (selectores, «paso 3 del flujo», nombres técnicos).

export const gherkinStyleRules = `
ESTILO GHERKIN DE NEGOCIO (obligatorio en todo .feature que crees o modifiques). El feature lo deben poder leer y validar
personas de negocio y QA funcional sin conocer la interfaz ni el código:
- Describe la INTENCIÓN y el RESULTADO de negocio, no la mecánica de la pantalla. Prohibido en un paso: selectores, ids, CSS/XPath,
  rutas de archivos, nombres de métodos o de columnas, «paso N», «flujo grabado» o identificadores técnicos (como flujo_xxx).
- Un paso = una acción con sentido para el negocio. Agrupa interacciones técnicas consecutivas (completar varios campos de un
  formulario = «Usuario completa los datos del registro»), en vez de un paso por clic.
- Given = estado o precondición; When = lo que hace la persona; Then = resultado observable que le importa al negocio (mensaje,
  pantalla o dato que debe verse). Usa And/But solo para continuar. Mantén el orden Given → When → Then.
- Pasos cortos (idealmente menos de 12 palabras), en presente y con el vocabulario de los features existentes: si un paso
  existente dice lo mismo, reutilízalo palabra por palabra. Sin muletillas, sin repetir el sujeto en cada paso, sin tecnicismos.
- Título del Feature = la capacidad de negocio («Registro de usuarios»). Título del Scenario = la situación y su resultado
  («Un usuario nuevo se registra correctamente»). Nada de «Test», «automatización», numeraciones ni nombres de archivo.
- Los datos no van en el texto del paso: se leen del Excel; el "<datos>" del framework solo acompaña al primer Given.
- El Then debe verificar algo de negocio que el escenario realmente comprueba; no escribas verificaciones que el código no hace.`;

const noise = new Set(['btn', 'button', 'input', 'txt', 'text', 'field', 'id', 'ctrl', 'form', 'control', 'wrapper', 'container',
  'span', 'div', 'a', 'li', 'ul', 'nth', 'of', 'type', 'group', 'item', 'link', 'menu']);
const dictionary = {
  search: 'búsqueda', email: 'correo electrónico', mail: 'correo electrónico', password: 'contraseña', pass: 'contraseña', pwd: 'contraseña',
  clave: 'clave', username: 'usuario', user: 'usuario', name: 'nombre', firstname: 'nombre', lastname: 'apellido', phone: 'teléfono',
  telephone: 'teléfono', address: 'dirección', city: 'ciudad', country: 'país', cart: 'carrito', continue: 'continuar', register: 'registro',
  submit: 'enviar', send: 'enviar', save: 'guardar', cancel: 'cancelar', next: 'siguiente', back: 'volver', confirm: 'confirmar',
  accept: 'aceptar', logout: 'salir', account: 'cuenta', product: 'producto', quantity: 'cantidad', price: 'precio',
  agree: 'acepto los términos', newsletter: 'boletín', subscribe: 'suscripción', company: 'empresa', date: 'fecha', comment: 'comentario',
};

const words = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, ' ').trim();

// «search button» → { text: 'Búsqueda', kind: 'button' }
export function displayLabel(label) {
  const joined = String(label).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
    .replace(/\b(first|given)[\s_-]*name\b/g, 'nombre').replace(/\b(last|family)[\s_-]*name\b|\bsurname\b/g, 'apellido')
    .replace(/\buser[\s_-]*name\b/g, 'usuario').replace(/\be[\s_-]*mail\b/g, 'email');
  const tokens = joined.split(/[\s_-]+/).filter(Boolean).filter((token) => !/^\d+$/.test(token));
  const kind = tokens.some((token) => ['btn', 'button', 'submit'].includes(token)) ? 'button'
    : tokens.some((token) => ['link', 'menu', 'nav'].includes(token)) ? 'link' : 'element';
  let kept = tokens.filter((token) => !noise.has(token));
  if (!kept.length) kept = tokens.filter((token) => !['nth', 'of', 'type'].includes(token));
  const translated = [...new Set(kept.slice(0, 4).map((token) => dictionary[token] ?? token))];
  const text = translated.join(' ') || 'elemento';
  return { text: text.charAt(0).toUpperCase() + text.slice(1), kind };
}

export function stepSentence(step, label) {
  const named = displayLabel(label);
  const role = /^role=(\w+)/.exec((step.locators ?? []).find((item) => item.kind === 'role')?.selector ?? step.selector ?? '')?.[1];
  const kind = role === 'button' ? 'button' : role === 'link' ? 'link' : named.kind;
  const target = `"${named.text}"`;
  switch (step.action) {
    case 'click': return `Usuario hace clic en ${kind === 'button' ? 'el botón' : kind === 'link' ? 'el enlace' : 'la opción'} ${target}`;
    case 'fill': return `Usuario completa el campo ${target}`;
    case 'select': return `Usuario elige una opción en el campo ${target}`;
    case 'check': return `Usuario marca o desmarca la opción ${target}`;
    case 'press': return `Usuario presiona la tecla ${words(step.value) || 'indicada'} en el campo ${target}`;
    default: return `Usuario interactúa con ${target}`;
  }
}

export function assertSentence(step, label) {
  const { text } = displayLabel(label);
  const target = `"${text}"`;
  switch (step.assertion?.type) {
    case 'text':
    case 'contains': return `Se muestra el texto esperado en ${target}`;
    case 'visible': return `Se muestra ${target}`;
    case 'hidden': return `No se muestra ${target}`;
    case 'enabled': return `El elemento ${target} está habilitado`;
    case 'disabled': return `El elemento ${target} está deshabilitado`;
    case 'value': return `El campo ${target} contiene el valor esperado`;
    case 'checked': return `La opción ${target} está marcada`;
    case 'unchecked': return `La opción ${target} está desmarcada`;
    case 'url': return pageSentence(`${new URL(step.page).origin}/${String(step.assertion.expected).replace(/^https?:\/\/[^/]+/i, '').replace(/^\//, '')}`);
    default: return `Se comprueba ${target}`;
  }
}

// Nombre de la aplicación a partir del host: tienda.test → Tienda, www.opencart.com → Opencart.
export function appNameOf(url) {
  let host = 'la aplicación';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* la URL ya se validó al recibir la grabación */ }
  // Una dirección IP no dice nada del negocio: se habla de «la aplicación».
  if (/^[\d.]+$/.test(host) || host.includes(':')) return 'la aplicación';
  const parts = host.split('.').filter(Boolean);
  const readable = parts.length < 2 ? parts : parts.slice(0, -1);
  const name = words(readable.join(' ')) || 'la aplicación';
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function pageSentence(url) {
  let path = '';
  let query = null;
  try { const parsed = new URL(url); path = parsed.pathname; query = parsed.searchParams; } catch { /* sin ruta legible */ }
  const lastOf = (value) => words(String(value).replace(/\.(html?|php|aspx?)$/i, '').split('/').filter(Boolean).at(-1) ?? '').toLowerCase();
  let readable = lastOf(path);
  // «index.php?route=cuenta/registro»: en muchas aplicaciones la página real viaja en el parámetro.
  if (['index', 'default', 'main', 'home'].includes(readable)) {
    const routed = ['route', 'page', 'p', 'view', 'action'].map((name) => query?.get(name)).find(Boolean);
    readable = routed ? lastOf(routed) : '';
  }
  if (!readable) return 'Se muestra la página de inicio';
  return `Se muestra la página "${readable.charAt(0).toUpperCase()}${readable.slice(1)}"`;
}

// Patrones de los steps que ya existen en el framework, para no crear un texto que Behave considere ambiguo.
export function existingStepPatterns(framework) {
  const patterns = [];
  for (const file of framework?.archivos ?? []) {
    if (!/\\features\\steps\\[^\\]+\.py$/i.test(file.ruta ?? '')) continue;
    for (const match of String(file.contenido ?? '').matchAll(/@(?:given|when|then|step)\(\s*(["'])((?:\\.|(?!\1).)*)\1/gi)) patterns.push(match[2].replace(/\\(["'\\])/g, '$1'));
  }
  return patterns;
}

const toRegex = (pattern) => new RegExp(`^${pattern.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]*\}/g, '.+')}$`);
export const collides = (text, patterns) => patterns.some((pattern) => pattern === text || toRegex(pattern).test(text));

// Devuelve el texto tal cual si es libre; si ya existe uno igual o ambiguo, lo desambigua: primero con el nombre de la aplicación al final
// y, si un step genérico existente lo seguiría abarcando, cambiando el arranque de la frase («En Tienda, usuario…»).
export function uniqueSentence(text, patterns, taken, appName) {
  const free = (candidate) => !collides(candidate, patterns) && !taken.has(candidate);
  if (free(text)) return text;
  const lower = `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  const forms = [`${text} en ${appName}`, `En ${appName}, ${lower}`];
  for (const form of forms) if (free(form)) return form;
  for (let n = 2; n < 100; n += 1) {
    for (const form of forms) if (free(`${form} (${n})`)) return `${form} (${n})`;
  }
  return `En ${appName}, ${lower} (${taken.size + 1})`;
}

// Revisor del «estilo máquina»: devuelve problemas concretos por línea (no juzga la corrección funcional).
export function lintGherkin(content) {
  const problems = [];
  const lines = String(content ?? '').split(/\r?\n/);
  let stepsInScenario = 0;
  let scenarioLine = 0;
  const closeScenario = () => {
    if (stepsInScenario > 12) problems.push({ linea: scenarioLine, problema: `El escenario tiene ${stepsInScenario} pasos: es una lista de acciones de pantalla, no un caso de negocio`, sugerencia: 'Agrupa los pasos de interfaz en acciones de negocio (por ejemplo «completa los datos del registro»).' });
  };
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (/^Scenario( Outline)?:/i.test(line)) { closeScenario(); stepsInScenario = 0; scenarioLine = index + 1; }
    const title = /^(Feature|Scenario( Outline)?):\s*(.*)$/i.exec(line);
    if (title && /flujo grabado|flujo_[a-z0-9_]+|\btest\b|automatizaci[oó]n/i.test(title[3])) {
      problems.push({ linea: index + 1, problema: `El título «${title[3]}» suena técnico o generado`, sugerencia: 'Usa la capacidad de negocio o la situación y su resultado («Un usuario nuevo se registra correctamente»).' });
    }
    const step = /^(Given|When|Then|And|But)\s+(.*)$/i.exec(line);
    if (!step) return;
    stepsInScenario += 1;
    const text = step[2];
    if (/(^|[\s"'(])#[A-Za-z][\w-]*|\[[a-z-]+=|\/\/[a-z*]|\bxpath\b|\bcss\b|\bselector\b|>\s*[a-z]+\s*>|:nth-/i.test(text)) {
      problems.push({ linea: index + 1, problema: `El paso «${text}» expone un selector o detalle de la interfaz`, sugerencia: 'Describe lo que la persona quiere lograr, no cómo se localiza el elemento.' });
    }
    if (/\bpaso\s+\d+\b|del flujo\b|flujo_[a-z0-9_]+/i.test(text)) {
      problems.push({ linea: index + 1, problema: `El paso «${text}» lleva numeración o el nombre técnico del flujo`, sugerencia: 'Quita el número y el identificador; cada paso debe leerse solo.' });
    }
    if (text.replace(/"[^"]*"|<[^>]*>/g, '').trim().split(/\s+/).length > 18) {
      problems.push({ linea: index + 1, problema: `El paso «${text.slice(0, 60)}…» es demasiado largo`, sugerencia: 'Divídelo o resúmelo en una sola acción de negocio.' });
    }
  });
  closeScenario();
  return problems;
}
