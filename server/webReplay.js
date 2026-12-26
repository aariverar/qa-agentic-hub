import { randomUUID } from 'node:crypto';
import { loadChromium, validateRecordedSteps } from './webRecorder.js';

const norm = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const firstLine = (error) => String(error?.message ?? error).split('\n')[0].slice(0, 300);

// Reproducción de un flujo grabado en una ventana limpia (contexto nuevo de Playwright: sin cookies, sin sesión y sin caché),
// con resultado por paso, captura, localizadores alternativos y la posibilidad de omitir pasos o cambiar su espera.
export async function startWebReplay(root, rawSteps, options = {}) {
  const steps = validateRecordedSteps(rawSteps);
  const chromium = options.chromium ?? await loadChromium(root);
  const secrets = options.secrets ?? {};
  const replay = { id: randomUUID(), status: 'running', startedAt: Date.now(), finishedAt: null, total: steps.length, results: [], screens: new Map(),
    cancelled: false, browser: null };
  replay.stop = async () => {
    replay.cancelled = true;
    if (replay.browser) await replay.browser.close().catch(() => {});
  };
  replay.done = (async () => {
    try {
      replay.browser = await chromium.launch({ headless: options.headless ?? false });
      const context = await replay.browser.newContext({ viewport: { width: 1366, height: 800 } });
      context.on('page', (page) => page.on('dialog', (dialog) => dialog.accept().catch(() => {})));
      let stopped = false;
      for (const [index, step] of steps.entries()) {
        if (replay.cancelled) break;
        if (stopped) { replay.results.push({ index, status: 'not_run' }); continue; }
        if (step.skip) { replay.results.push({ index, status: 'skipped' }); continue; }
        const started = Date.now();
        const result = { index, status: 'passed', ms: 0 };
        let page = null;
        try {
          page = await run(context, step, secrets[index], result);
        } catch (error) {
          if (replay.cancelled) break;
          result.status = 'failed';
          result.error = firstLine(error);
          stopped = true;
        }
        result.ms = Date.now() - started;
        const shotPage = page ?? context.pages().at(-1);
        if (shotPage && !replay.cancelled) {
          try {
            replay.screens.set(index, await shotPage.screenshot({ type: 'jpeg', quality: 55, timeout: 5000 }));
            result.hasShot = true;
          } catch { /* sin captura para este paso */ }
        }
        replay.results.push(result);
      }
      replay.status = replay.cancelled ? 'cancelled' : replay.results.some((item) => item.status === 'failed') ? 'failed' : 'passed';
    } catch (error) {
      replay.status = replay.cancelled ? 'cancelled' : 'failed';
      replay.error = /executable doesn't exist/i.test(error.message) ? 'Instala Chromium de Playwright en WEB\\.venv según el README del framework.' : firstLine(error);
    } finally {
      replay.finishedAt = Date.now();
      if (replay.browser) await replay.browser.close().catch(() => {});
      options.onFinish?.(publicReplay(replay));
    }
  })();
  return replay;
}

async function pageFor(context, tab) {
  const limit = Date.now() + 10000;
  while (context.pages().length < tab && Date.now() < limit) await new Promise((resolve) => setTimeout(resolve, 200));
  const pages = context.pages();
  const page = pages[Math.min(tab, pages.length) - 1];
  if (!page) throw new Error('No se abrió la ventana del flujo.');
  await page.bringToFront();
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  return page;
}

async function targetFor(page, frameUrl) {
  if (!frameUrl) return page;
  const limit = Date.now() + 10000;
  while (Date.now() < limit) {
    const frame = page.frames().find((item) => item.url().split('?')[0].split('#')[0] === frameUrl);
    if (frame) return frame;
    await page.waitForTimeout(250);
  }
  throw new Error(`No se encontró el marco grabado: ${frameUrl}`);
}

// Localizador principal y, si no aparece, los alternativos que el grabador comprobó que apuntaban a un solo elemento.
async function locate(target, step, result) {
  const alternatives = (step.locators ?? []).filter((item) => item.unique && item.selector !== step.selector).slice(0, 3).map((item) => item.selector);
  const wait = (step.timeout ?? 10) * 1000;
  for (const [position, selector] of [step.selector, ...alternatives].entries()) {
    const locator = target.locator(selector).first();
    try {
      await locator.waitFor({ state: 'attached', timeout: position === 0 ? wait : 2000 });
    } catch {
      continue;
    }
    result.used = selector;
    if (position) result.healed = true;
    return locator;
  }
  throw new Error(`No se encontró el elemento «${step.label || step.selector}» con ningún localizador.`);
}

async function until(read, check, timeout, describe) {
  const limit = Date.now() + timeout;
  let seen;
  while (true) {
    try { seen = await read(); if (check(seen)) return; } catch (error) { seen = `(${firstLine(error)})`; }
    if (Date.now() >= limit) throw new Error(describe(seen));
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function assertStep(locator, page, step) {
  const { type, expected } = step.assertion;
  const timeout = (step.timeout ?? 10) * 1000;
  const name = step.label || 'el elemento';
  switch (type) {
    case 'text': return until(() => locator.innerText(), (text) => norm(text) === norm(expected), timeout, (seen) => `Se esperaba el texto «${expected}» en «${name}» y se encontró «${norm(seen).slice(0, 120)}»`);
    case 'contains': return until(() => locator.innerText(), (text) => norm(text).includes(norm(expected)), timeout, (seen) => `«${name}» no contiene «${expected}» (texto: «${norm(seen).slice(0, 120)}»)`);
    case 'value': return until(() => locator.inputValue(), (value) => value === expected, timeout, (seen) => `Se esperaba el valor «${expected}» en «${name}» y se encontró «${String(seen).slice(0, 120)}»`);
    case 'visible': return until(() => locator.isVisible(), Boolean, timeout, () => `«${name}» no está visible`);
    case 'hidden': return until(() => locator.isVisible(), (value) => !value, timeout, () => `«${name}» sigue visible`);
    case 'enabled': return until(() => locator.isEnabled(), Boolean, timeout, () => `«${name}» no está habilitado`);
    case 'disabled': return until(() => locator.isDisabled(), Boolean, timeout, () => `«${name}» no está deshabilitado`);
    case 'checked': return until(() => locator.isChecked(), Boolean, timeout, () => `«${name}» no está marcado`);
    case 'unchecked': return until(() => locator.isChecked(), (value) => !value, timeout, () => `«${name}» sigue marcado`);
    case 'url': return until(() => page.url(), (url) => url.includes(expected), timeout, (seen) => `La dirección no contiene «${expected}» (es ${seen})`);
    default: throw new Error('Tipo de validación desconocido.');
  }
}

async function run(context, step, secret, result) {
  const timeout = (step.timeout ?? 10) * 1000;
  if (step.action === 'navigate') {
    if (!context.pages().length) {
      const page = await context.newPage();
      await page.goto(step.page, { waitUntil: 'domcontentloaded', timeout: Math.max(timeout, 15000) });
      return page;
    }
    const page = await pageFor(context, step.tab);
    try {
      await page.waitForURL((url) => `${url.origin}${url.pathname}` === step.page, { timeout: 5000 });
    } catch {
      result.status = 'warning';
      result.error = `No se llegó a ${step.page}; la ventana está en ${page.url().split('?')[0]}.`;
    }
    return page;
  }
  const page = await pageFor(context, step.tab);
  if (step.action === 'assert' && step.assertion.type === 'url') { await assertStep(null, page, step); return page; }
  const target = await targetFor(page, step.frame);
  const locator = step.action === 'assert' && step.assertion.type === 'hidden' ? target.locator(step.selector).first() : await locate(target, step, result);
  switch (step.action) {
    case 'click': await locator.click({ timeout }); break;
    case 'fill': {
      const value = step.value === '[PROTEGIDO]' ? secret : step.value;
      if (typeof value !== 'string' || value === '[COMPLETAR]') throw new Error('Falta el valor del campo protegido: indícalo antes de reproducir (no se guarda).');
      await locator.fill(value, { timeout });
      break;
    }
    case 'select': await locator.selectOption(step.value, { timeout }); break;
    case 'check': if (step.value === 'true') await locator.check({ timeout }); else await locator.uncheck({ timeout }); break;
    case 'press': await locator.press(step.value || 'Enter', { timeout }); break;
    case 'assert': await assertStep(locator, page, step); break;
    default: throw new Error('Acción desconocida.');
  }
  return page;
}

export function publicReplay(replay) {
  return {
    id: replay.id, status: replay.status, total: replay.total, done: replay.results.length, error: replay.error ?? null,
    startedAt: new Date(replay.startedAt).toISOString(), finishedAt: replay.finishedAt ? new Date(replay.finishedAt).toISOString() : null,
    results: replay.results.map((item) => ({ ...item })),
  };
}
