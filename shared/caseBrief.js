// Ficha de un caso de prueba para automatizar: qué dice el caso, qué le falta y cómo se enlaza con una grabación.
// Es código puro y lo usan el cliente (guía mientras grabas) y el servidor (valida y genera), así ambos ven lo mismo.

const stripAccents = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normalize = (value) => stripAccents(value).toLowerCase();
const maxSteps = 40;
const maxText = 400;

const columnOf = (caso, pattern) => Object.keys(caso ?? {}).find((key) => !['id', 'titulo'].includes(key) && pattern.test(normalize(key)));
const cellOf = (caso, pattern) => {
  const key = columnOf(caso, pattern);
  return key && typeof caso[key] === 'string' ? caso[key].trim() : '';
};
const clip = (value) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxText);

// Quita la numeración o la viñeta con que el diseñador escribió cada línea («1.», «Paso 2:», «-»).
const stripMarker = (line) => line.replace(/^\s*(?:paso\s*)?\d{1,2}\s*[.):-]\s*/i, '').replace(/^\s*[-•*]\s+/, '').trim();

export function splitLines(text) {
  const value = String(text ?? '').replace(/\r/g, '').trim();
  if (!value) return [];
  let parts;
  if (value.includes('\n')) parts = value.split('\n');
  else if ((value.match(/(?:^|\s)\d{1,2}\s*[.)]\s+\S/g) ?? []).length > 1) parts = value.split(/\s+(?=\d{1,2}\s*[.)]\s+\S)/);
  else if (value.includes(';')) parts = value.split(';');
  else parts = [value];
  return parts.map(stripMarker).map(clip).filter(Boolean).slice(0, maxSteps);
}

const vague = /^(el sistema |la aplicacion |el flujo )?(funciona|se comporta|opera|responde|trabaja)( correctamente| bien| como se espera| adecuadamente)?\.?$|^(ok|correcto|exitoso|funciona)\.?$/;
const hasLiteral = (text) => /["“”'«»].+["“”'»]/.test(text) || /\d/.test(text);
const needsData = /\b(ingres|escrib|complet|digit|llen|introduc|seleccion|elig|marc|registr|busc|carg)/;
const needsAccess = /\b(login|inicia(r)? sesion|iniciar sesion|autentic|credencial|usuario activo|con (el )?perfil|con (el )?rol)\b/;
const concreteData = (text) => /[:=]\s*\S|["“'«][^"”'»]+["”'»]|\S+@\S+|\d{3,}/.test(text);

function questionsFor({ pasos, resultado, datos, acceso, perfil, rawSteps }) {
  const questions = [];
  if (!pasos.length) {
    questions.push({ id: 'pasos', bloqueante: true, pregunta: 'El caso no tiene pasos. Escríbelos, uno por línea, tal como los haría una persona.',
      ayuda: 'Sin pasos no se puede saber qué debe hacer la automatización.' });
  }
  const result = normalize(resultado).trim();
  if (!result || result.length < 12 || vague.test(result)) {
    questions.push({ id: 'resultado', bloqueante: true, pregunta: '¿Qué debe verse exactamente cuando el caso sale bien? Indica el texto, valor o pantalla.',
      ayuda: 'Un resultado como «funciona correctamente» no se puede validar. Ejemplo: Se muestra el mensaje «Registro exitoso».' });
  } else if (!hasLiteral(resultado)) {
    questions.push({ id: 'resultado', bloqueante: false, pregunta: '¿Hay un texto o valor exacto que deba verse? Sin él, la validación será débil.',
      ayuda: 'Cítalo entre comillas: la validación lo comparará literalmente.' });
  }
  const stepsText = normalize(rawSteps);
  if (needsData.test(stepsText) && !concreteData(datos)) {
    questions.push({ id: 'datos', bloqueante: false, pregunta: '¿Qué datos ficticios deben usarse? Uno por línea, como «campo: valor».',
      ayuda: 'No escribas contraseñas ni datos reales; los campos sensibles se completan en el Excel.' });
  }
  if ((perfil || needsAccess.test(stepsText) || needsAccess.test(normalize(datos))) && !acceso) {
    questions.push({ id: 'acceso', bloqueante: false, pregunta: `¿Con qué perfil o usuario de prueba se ejecuta${perfil ? ` («${perfil}»)` : ''} y desde dónde parte la grabación?`,
      ayuda: 'Indica solo el perfil y el punto de partida (por ejemplo, «ya con sesión iniciada»); nunca contraseñas.' });
  }
  return questions;
}

// Ficha del caso. `answers` son las respuestas de la persona a lo que el caso no decía (pasos, resultado, datos, acceso).
export function buildCaseBrief(caso, answers = {}) {
  if (!caso || typeof caso !== 'object') return null;
  const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 2000) : '');
  const rawSteps = text(answers.pasos) || cellOf(caso, /^pasos?$|pasos|procedimiento/);
  const pasos = splitLines(rawSteps);
  const expected = splitLines(text(answers.resultado) || cellOf(caso, /resultado\s*esperado|esperado/));
  const resultado = expected.join('. ').slice(0, 800);
  const datos = text(answers.datos) || cellOf(caso, /datos|precondicion/);
  const acceso = text(answers.acceso);
  const perfil = cellOf(caso, /perfil|^rol$/);
  const all = Object.values(caso).filter((value) => typeof value === 'string').join(' ');
  const urlSugerida = (/https?:\/\/[^\s"'<>)]+/i.exec(all)?.[0] ?? '').replace(/[.,;]+$/, '');
  const preguntas = questionsFor({ pasos, resultado, datos, acceso, perfil, rawSteps });
  return {
    id: String(caso.id ?? ''), titulo: clip(caso.titulo ?? ''), modulo: cellOf(caso, /modulo/), perfil,
    pasos, resultado, datos, acceso, urlSugerida, preguntas,
    listo: !preguntas.some((item) => item.bloqueante),
  };
}

// Lo que se sigue durante la grabación: cada paso del caso y, al final, la verificación del resultado esperado.
export function checklistOf(brief) {
  if (!brief) return [];
  const list = brief.pasos.map((texto, index) => ({ n: index + 1, texto, tipo: 'paso' }));
  if (brief.resultado) list.push({ n: list.length + 1, texto: brief.resultado, tipo: 'resultado' });
  return list;
}

// Estado de cada paso del caso según las acciones grabadas que lo cubren. Una acción sin paso del caso se informa aparte.
export function linkCoverage(brief, recordedSteps) {
  const checklist = checklistOf(brief);
  const steps = Array.isArray(recordedSteps) ? recordedSteps : [];
  const items = checklist.map((entry) => {
    const acciones = steps.map((step, index) => (step.casoPaso === entry.n && !step.skip ? index + 1 : 0)).filter(Boolean);
    return { ...entry, acciones, estado: acciones.length ? 'cubierto' : 'sin_accion' };
  });
  const sinPaso = steps.map((step, index) => (step.action !== 'navigate' && !step.skip
    && !(Number.isInteger(step.casoPaso) && step.casoPaso >= 1 && step.casoPaso <= checklist.length) ? index + 1 : 0)).filter(Boolean);
  const cubiertos = items.filter((item) => item.estado === 'cubierto').length;
  return { items, sinPaso, cubiertos, total: items.length, completo: items.length > 0 && cubiertos === items.length };
}

const verbs = {
  fill: /\b(ingres|escrib|complet|digit|llen|introduc|registr|indic)/,
  click: /\b(clic|click|presion|puls|accede|entra|confirm|envi|guard|continu|cre|acept|abre|abrir|navega|ir a)/,
  select: /\b(seleccion|elig|escog)/,
  check: /\b(marc|acept|habilit)/,
  press: /\b(presion|puls|enter|tecla)/,
  assert: /\b(verific|valid|comprueb|muestra|visualiz|debe|aparece|se ve|confirma que|mensaje)/,
};
const tokensOf = (value) => new Set(normalize(value).split(/[^a-z0-9]+/).filter((token) => token.length > 2));

// Propone a qué paso del caso pertenece cada acción grabada, respetando el orden. Es una sugerencia: la persona la corrige.
export function suggestLinks(brief, recordedSteps) {
  const checklist = checklistOf(brief);
  const steps = Array.isArray(recordedSteps) ? recordedSteps : [];
  if (!checklist.length) return steps.map(() => 0);
  const entryTokens = checklist.map((entry) => ({ tokens: tokensOf(entry.texto), text: normalize(entry.texto), tipo: entry.tipo }));
  let pointer = 1;
  return steps.map((step) => {
    if (step.action === 'navigate') return 0;
    const own = tokensOf(`${step.label ?? ''} ${step.value && step.value !== '[PROTEGIDO]' ? step.value : ''}`);
    const lastCandidate = Math.min(checklist.length, pointer + 2);
    let best = pointer;
    let bestScore = -1;
    for (let n = pointer; n <= lastCandidate; n += 1) {
      const entry = entryTokens[n - 1];
      let score = n === pointer ? 0.6 : 0;
      for (const token of own) if (entry.tokens.has(token)) score += 2;
      if (verbs[step.action]?.test(entry.text)) score += 1;
      if (step.action === 'assert' && entry.tipo === 'resultado') score += 1.5;
      if (step.action !== 'assert' && entry.tipo === 'resultado') score -= 2;
      if (score > bestScore) { bestScore = score; best = n; }
    }
    pointer = best;
    return best;
  });
}

// Texto de un paso del caso convertido en frase de Gherkin: sin numeración ni signos que Behave interpretaría ({}, <>).
export function businessSentence(text) {
  const clean = stripMarker(String(text ?? '')).replace(/[“”«»]/g, '"').replace(/[{}<>`\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[\s.;:,]+$/, '');
  if (clean.length < 4) return '';
  return `${clean.charAt(0).toUpperCase()}${clean.slice(1)}`.slice(0, 140);
}
