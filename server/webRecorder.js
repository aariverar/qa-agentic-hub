import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { playwrightDriver } from './paths.js';
import { installRecorder } from './recorderPage.js';

const maxSteps = 200;
const sensitive = /password|passwd|contrase|clave|secret|token|otp|cvc|cvv|credit.?card|tarjeta|cc-number|cc-exp|one-time-code/i;
const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

function safeUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    return `${url.origin}${url.pathname}`;
  } catch {
    return '';
  }
}

export function validateRecordingUrl(value) {
  if (typeof value !== 'string' || value.length > 2000 || !safeUrl(value)) {
    throw badRequest('Introduce una URL HTTP o HTTPS válida, sin usuario ni contraseña.');
  }
  return value;
}

export const assertionTypes = new Set(['text', 'contains', 'visible', 'hidden', 'enabled', 'disabled', 'value', 'checked', 'unchecked', 'url']);
const expectsValue = new Set(['text', 'contains', 'value', 'url']);

// Una validación: qué se comprueba y, cuando aplica, el valor esperado (que luego vive en el Excel, no en el código).
export function cleanAssertion(value, selector = '') {
  if (!value || typeof value !== 'object' || !assertionTypes.has(value.type)
    || typeof value.expected !== 'string' || value.expected.length > 500) throw badRequest('Una validación no es válida.');
  if (expectsValue.has(value.type) && !value.expected.trim()) throw badRequest('Indica el valor que se espera en la validación.');
  if (!expectsValue.has(value.type) && value.expected) throw badRequest('Esta validación no lleva un valor esperado.');
  if (value.type === 'url' && selector) throw badRequest('La validación de la dirección no usa un elemento.');
  if (value.type !== 'url' && !selector) throw badRequest('Una validación necesita un elemento.');
  if (['text', 'contains', 'value'].includes(value.type) && sensitive.test(selector) && value.expected) {
    throw badRequest('No se validan valores de campos sensibles; usa solo «está visible».');
  }
  return { type: value.type, expected: value.type === 'url' ? value.expected.trim() : value.expected };
}

export function validateRecordedSteps(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps) {
    throw badRequest('Revisa entre 1 y 200 pasos grabados antes de generar la propuesta.');
  }
  return steps.map((step) => {
    const assertion = step?.action === 'assert';
    if (!step || !['navigate', 'click', 'fill', 'select', 'check', 'press', 'assert'].includes(step.action)
      || typeof step.page !== 'string' || step.page.length > 2000 || !safeUrl(step.page) || safeUrl(step.page) !== step.page
      || (step.frame !== undefined && (typeof step.frame !== 'string'
        || step.frame.length > 2000 || (step.frame && safeUrl(step.frame) !== step.frame)))
      || (step.tab !== undefined && (!Number.isInteger(step.tab) || step.tab < 1 || step.tab > 100))
      || typeof step.selector !== 'string' || step.selector.length > 500
      || typeof step.value !== 'string' || step.value.length > 1000
      || (step.action !== 'navigate' && !assertion && !step.selector)
      || (step.action === 'navigate' && (step.selector || step.value))
      || (assertion && step.value)
      || (sensitive.test(step.selector) && step.value && step.value !== '[PROTEGIDO]')) {
      throw badRequest('Hay pasos inválidos o con valores en campos sensibles. Revísalos antes de continuar.');
    }
    const cleaned = { action: step.action, page: step.page, frame: step.frame || '', tab: step.tab || 1,
      selector: step.selector, value: step.value };
    if (assertion) cleaned.assertion = cleanAssertion(step.assertion, step.selector);
    const label = typeof step.label === 'string' ? step.label.trim().slice(0, 80) : '';
    if (label) cleaned.label = label;
    const locators = cleanLocators(step.locators);
    if (locators.length) cleaned.locators = locators;
    if (step.skip === true) cleaned.skip = true;
    if (step.casoPaso !== undefined && step.casoPaso !== null) {
      if (!Number.isInteger(step.casoPaso) || step.casoPaso < 1 || step.casoPaso > 41) throw badRequest('El paso del caso vinculado no es válido.');
      cleaned.casoPaso = step.casoPaso;
    }
    if (step.timeout !== undefined) {
      if (!Number.isInteger(step.timeout) || step.timeout < 1 || step.timeout > 120) throw badRequest('La espera de un paso debe estar entre 1 y 120 segundos.');
      cleaned.timeout = step.timeout;
    }
    return cleaned;
  });
}

const kinds = new Set(['testid', 'id', 'role', 'name', 'placeholder', 'text', 'css']);

// Localizadores alternativos que propone el grabador (el principal va en `selector`).
export function cleanLocators(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 8).filter((item) => item && kinds.has(item.kind) && typeof item.selector === 'string'
    && item.selector && item.selector.length <= 500 && Number.isInteger(item.count)).map((item) => ({
    kind: item.kind, selector: item.selector, count: Math.min(Math.max(item.count, 0), 9999), unique: item.count === 1,
  }));
}

export async function loadChromium(root) {
  const driver = playwrightDriver(root);
  try {
    await access(driver);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw Object.assign(new Error('Prepara WEB\\.venv e instala Playwright según el README del framework.'), { status: 409 });
  }
  return (await import(pathToFileURL(driver).href)).chromium;
}

export async function startWebRecording(root, requestedUrl, options = {}) {
  const url = validateRecordingUrl(requestedUrl);
  const chromium = options.chromium ?? await loadChromium(root);
  const recording = { id: randomUUID(), status: 'recording', steps: [], truncated: false, fieldTruncated: false, browser: null, page: null };
  let timer;
  try {
    recording.browser = await chromium.launch({ headless: options.headless ?? false });
    const context = await recording.browser.newContext();
    const pages = new WeakMap();
    let pageCount = 0;
    const times = new WeakMap();
    const add = (step) => {
      if (recording.status !== 'recording') return;
      const previous = recording.steps.at(-1);
      const now = Date.now();
      // Ruido: la misma navegación repetida (recargas, hash) y el mismo clic dos veces en menos de 400 ms (doble disparo).
      if (previous && step.action === 'navigate' && previous.action === 'navigate' && previous.tab === step.tab && previous.page === step.page) return;
      if (previous && step.action === 'click' && previous.action === 'click' && previous.tab === step.tab && previous.page === step.page
        && previous.frame === step.frame && previous.selector === step.selector && now - (times.get(previous) ?? 0) < 400) return;
      if (step.action === 'fill' && previous?.action === 'fill'
        && previous.tab === step.tab && previous.page === step.page && previous.frame === step.frame
        && previous.selector === step.selector) {
        previous.value = step.value;
        times.set(previous, now);
      } else if (recording.steps.length < maxSteps) {
        recording.steps.push(step);
        times.set(step, now);
      } else {
        recording.truncated = true;
      }
    };
    await context.exposeBinding('__qaRecorderAction', ({ page, frame }, event) => {
      if (!event || !['click', 'fill', 'select', 'check', 'press', 'assert'].includes(event.action)
        || typeof event.selector !== 'string' || !event.selector || event.selector.length > 500
        || typeof event.value !== 'string' || event.value.length > 1000) return;
      const pageUrl = safeUrl(page.url());
      const frameUrl = frame === page.mainFrame() ? '' : safeUrl(frame.url());
      if (!pageUrl || (frame !== page.mainFrame() && !frameUrl)) return;
      if (event.fieldTruncated === true) recording.fieldTruncated = true;
      const label = typeof event.label === 'string' ? event.label.trim().slice(0, 80) : '';
      const locators = cleanLocators(event.locators);
      let assertion;
      if (event.action === 'assert') {
        // En un campo sensible solo se valida que existe: el valor o el texto podrían ser un secreto.
        const candidate = sensitive.test(event.selector) && ['text', 'contains', 'value'].includes(event.assertion?.type)
          ? { type: 'visible', expected: '' } : event.assertion;
        try { assertion = cleanAssertion(candidate, event.selector); } catch { return; }
      }
      const masked = !['click', 'assert'].includes(event.action) && sensitive.test(`${event.selector} ${label}`);
      add({ action: event.action, page: pageUrl, frame: frameUrl, tab: pages.get(page), selector: event.selector,
        value: masked ? '[PROTEGIDO]' : event.value, ...(label && { label }), ...(locators.length && { locators }), ...(assertion && { assertion }) });
    });
    await context.addInitScript(installRecorder);
    context.on('page', (page) => {
      const pageId = ++pageCount;
      pages.set(page, pageId);
      page.on('framenavigated', (frame) => {
        if (frame !== page.mainFrame()) return;
        const pageUrl = safeUrl(frame.url());
        if (pageUrl) add({ action: 'navigate', page: pageUrl, frame: '', tab: pageId, selector: '', value: '' });
      });
      page.on('close', () => {
        if (!context.pages().length && recording.status === 'recording') {
          recording.stop().catch((error) => console.error('No se pudo cerrar el grabador:', error.message));
        }
      });
    });
    recording.stop = async () => {
      if (recording.status !== 'recording') return;
      recording.status = 'stopped';
      clearTimeout(timer);
      await recording.browser.close();
    };
    recording.browser.on('disconnected', () => {
      recording.status = 'stopped';
      clearTimeout(timer);
    });
    recording.page = await context.newPage();
    await recording.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    timer = setTimeout(() => {
      recording.stop().catch((error) => console.error('No se pudo cerrar el grabador:', error.message));
    }, 15 * 60 * 1000);
    timer.unref();
    return recording;
  } catch (error) {
    clearTimeout(timer);
    if (recording.browser) await recording.browser.close();
    if (/executable doesn't exist/i.test(error.message)) {
      throw Object.assign(new Error('Instala Chromium de Playwright en WEB\\.venv según el README del framework.'), { status: 409 });
    }
    throw Object.assign(new Error('No se pudo abrir la página para grabar. Comprueba la URL, el navegador y la conectividad.'), { status: 502 });
  }
}

export function publicRecording(recording) {
  return {
    id: recording.id, status: recording.status, truncated: recording.truncated, fieldTruncated: Boolean(recording.fieldTruncated),
    steps: recording.steps.map((step) => ({ ...step })),
  };
}
