// Script que se inyecta en cada página y marco que se graba. Se serializa con toString(), así que debe ser autocontenido
// (no puede usar nada del módulo). Observa acciones reales del usuario, propone varios localizadores por elemento, comprueba
// en la propia página cuántos elementos encuentra cada uno y elige como principal uno que apunte a uno solo.
export function installRecorder() {
  const norm = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
  const attr = (element, name) => element.getAttribute(name) || '';
  const sensitiveField = (element) => {
    const attributes = ['type', 'name', 'id', 'autocomplete', 'aria-label', 'placeholder'];
    const text = attributes.map((name) => element.getAttribute(name) || '').join(' ');
    return /password|passwd|contrase|clave|secret|token|otp|cvc|cvv|credit.?card|tarjeta|cc-number|cc-exp|one-time-code/i.test(text);
  };

  const implicitRole = (element) => {
    const tag = element.localName;
    const type = (element.getAttribute('type') || 'text').toLowerCase();
    if (tag === 'button') return 'button';
    if (tag === 'a' && element.hasAttribute('href')) return 'link';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'img') return 'img';
    if (tag === 'input') {
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (type === 'search') return 'searchbox';
      if (['hidden', 'file', 'color', 'date', 'time', 'datetime-local', 'month', 'week'].includes(type)) return '';
      return 'textbox';
    }
    return '';
  };
  const roleOf = (element) => attr(element, 'role').split(' ')[0] || implicitRole(element);
  const labelledBy = (element) => {
    const ids = attr(element, 'aria-labelledby');
    return ids ? norm(ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')) : '';
  };
  const nameOf = (element) => {
    const role = roleOf(element);
    const fromLabel = element.labels && element.labels.length ? norm([...element.labels].map((label) => label.textContent).join(' ')) : '';
    const ownText = ['button', 'link', 'heading', 'tab', 'menuitem', 'option', 'checkbox', 'radio'].includes(role) && element.localName !== 'input'
      ? norm(element.textContent) : '';
    const buttonValue = element.localName === 'input' && ['button', 'submit', 'reset'].includes(element.type) ? norm(element.value) : '';
    return norm(attr(element, 'aria-label')) || labelledBy(element) || fromLabel || norm(element.alt) || buttonValue || ownText
      || norm(attr(element, 'title')) || norm(attr(element, 'placeholder'));
  };

  const cssCount = (selector) => {
    try { return document.querySelectorAll(selector).length; } catch { return 0; }
  };
  const roleCount = (role, name) => {
    const lower = name.toLowerCase();
    let count = 0;
    for (const element of document.querySelectorAll('*')) {
      if (roleOf(element) === role && nameOf(element).toLowerCase().includes(lower)) count += 1;
      if (count > 9) break;
    }
    return count;
  };
  const textCount = (text) => {
    let count = 0;
    for (const element of document.querySelectorAll('body *')) {
      if (norm(element.textContent) !== text) continue;
      if ([...element.children].some((child) => norm(child.textContent) === text)) continue;
      count += 1;
      if (count > 9) break;
    }
    return count;
  };
  const unstableId = (id) => /\d{4,}|[0-9a-f]{8,}|^(:r|ember|react|ng-|mui-|radix|headlessui)/i.test(id);
  const pathFor = (element) => {
    const parts = [];
    for (let node = element; node && node.nodeType === 1 && parts.length < 8; node = node.parentElement) {
      let part = node.localName;
      const siblings = node.parentElement ? [...node.parentElement.children].filter((sibling) => sibling.localName === node.localName) : [];
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(node) + 1})`;
      parts.unshift(part);
      if (node.id && !unstableId(node.id)) {
        parts[0] = `#${CSS.escape(node.id)}`;
        break;
      }
    }
    return parts.join(' > ');
  };

  // Orden de preferencia: atributos pensados para pruebas, id estable, rol + nombre accesible, name, placeholder, texto y, al final, ruta CSS.
  const locatorsFor = (element) => {
    const found = [];
    const push = (kind, selector, count) => found.push({ kind, selector: selector.slice(0, 500), count, unique: count === 1, long: selector.length > 500 });
    for (const name of ['data-testid', 'data-test-id', 'data-test', 'data-qa', 'data-cy']) {
      const value = attr(element, name);
      if (value) { const selector = `[${name}=${JSON.stringify(value)}]`; push('testid', selector, cssCount(selector)); break; }
    }
    if (element.id && !unstableId(element.id)) { const selector = `#${CSS.escape(element.id)}`; push('id', selector, cssCount(selector)); }
    const role = roleOf(element);
    const name = nameOf(element);
    if (role && name && name.length <= 60) push('role', `role=${role}[name=${JSON.stringify(name)}]`, roleCount(role, name));
    if (attr(element, 'name')) { const selector = `${element.localName}[name=${JSON.stringify(attr(element, 'name'))}]`; push('name', selector, cssCount(selector)); }
    if (attr(element, 'placeholder')) { const selector = `${element.localName}[placeholder=${JSON.stringify(attr(element, 'placeholder'))}]`; push('placeholder', selector, cssCount(selector)); }
    if (['button', 'link', 'menuitem', 'tab'].includes(role) && name && name.length <= 40 && norm(element.textContent) === name) {
      push('text', `text=${JSON.stringify(name)}`, textCount(name));
    }
    const path = pathFor(element);
    push('css', path, cssCount(path));
    const primary = found.find((item) => item.unique) ?? found.at(-1);
    return {
      selector: primary.selector, long: primary.long, label: (name || attr(element, 'name') || element.id || '').slice(0, 80),
      locators: found.slice(0, 8).map(({ kind, selector, count, unique }) => ({ kind, selector, count, unique })),
    };
  };

  const emit = (action, element, value = '', extra = {}) => {
    if (!element || !element.localName) return;
    const text = sensitiveField(element) ? '[PROTEGIDO]' : String(value);
    const described = locatorsFor(element);
    window.__qaRecorderAction({
      action, selector: described.selector, label: described.label, locators: described.locators, value: text.slice(0, 1000),
      fieldTruncated: described.long || text.length > 1000, ...extra,
    });
  };
  let picking = false;
  const ignored = (event) => picking || event.composedPath().some((node) => node && node.id === '__qa-recorder-bar');

  document.addEventListener('click', (event) => {
    if (!event.isTrusted || !(event.target instanceof Element) || ignored(event)) return;
    const element = event.target.closest('button, a, [role="button"], [role="link"], [onclick], input, select, textarea');
    if (!element || ['select', 'textarea'].includes(element.localName)) return;
    if (element instanceof HTMLInputElement && !['submit', 'button', 'reset', 'image'].includes(element.type)) return;
    emit('click', element);
  }, true);
  document.addEventListener('input', (event) => {
    if (!event.isTrusted || !(event.target instanceof Element) || ignored(event)) return;
    const element = event.target;
    if (element instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(element.type)) return;
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) emit('fill', element, element.value);
    else if (element instanceof HTMLElement && element.isContentEditable) emit('fill', element, element.textContent);
  }, true);
  document.addEventListener('change', (event) => {
    if (!event.isTrusted || !(event.target instanceof Element) || ignored(event)) return;
    const element = event.target;
    if (element instanceof HTMLSelectElement) emit('select', element, element.value);
    if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type)) {
      emit('check', element, String(element.checked));
    }
  }, true);
  document.addEventListener('keydown', (event) => {
    if (!event.isTrusted || event.key !== 'Enter' || !(event.target instanceof Element) || ignored(event)) return;
    if (event.target instanceof HTMLInputElement && !sensitiveField(event.target)) emit('press', event.target, 'Enter');
  }, true);

  // Barra de validaciones (solo en la página principal): «Validar» permite elegir un elemento y qué comprobar de él.
  if (window === window.top) {
    const mount = () => {
      if (document.getElementById('__qa-recorder-bar')) return;
      const host = document.createElement('div');
      host.id = '__qa-recorder-bar';
      host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;font:12px system-ui,sans-serif;';
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = `<style>
        .bar{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:10px;background:#14181f;color:#e6ebf1;box-shadow:0 4px 18px rgba(0,0,0,.35)}
        .dot{width:8px;height:8px;border-radius:50%;background:#e5484d;animation:p 1.4s infinite}@keyframes p{50%{opacity:.35}}
        button{font:inherit;border:1px solid #4b5563;background:#1f2937;color:#e6ebf1;border-radius:6px;padding:3px 9px;cursor:pointer}
        button:hover{background:#374151}.on{background:#4f46e5;border-color:#6366f1}
        .menu{position:absolute;right:0;bottom:44px;min-width:220px;max-width:320px;display:grid;gap:4px;padding:8px;border-radius:10px;background:#14181f;box-shadow:0 4px 18px rgba(0,0,0,.35)}
        .menu b{color:#9ca3af;font-weight:600;padding:0 2px 2px}.menu button{text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .box{position:fixed;pointer-events:none;border:2px solid #6366f1;background:rgba(99,102,241,.12);border-radius:3px}
        .overlay{position:fixed;inset:0;cursor:crosshair;background:rgba(99,102,241,.03)}
        .bar{position:relative;z-index:2}.menu{z-index:2}
        .msg{color:#86efac}[hidden]{display:none}
      </style><div class="overlay" id="overlay" hidden></div><div class="bar"><span class="dot"></span><b>Grabando</b><button id="pick" type="button">Validar</button><span class="msg" id="msg"></span></div>
      <div class="menu" id="menu" hidden></div><div class="box" id="box" hidden></div>`;
      document.documentElement.appendChild(host);
      const pick = shadow.getElementById('pick');
      const menu = shadow.getElementById('menu');
      const box = shadow.getElementById('box');
      const msg = shadow.getElementById('msg');
      const overlay = shadow.getElementById('overlay');
      const stop = () => { picking = false; pick.classList.remove('on'); pick.textContent = 'Validar'; box.hidden = true; menu.hidden = true; overlay.hidden = true; };
      const inBar = (event) => event.composedPath().includes(host);
      const say = (text) => { msg.textContent = text; setTimeout(() => { if (msg.textContent === text) msg.textContent = ''; }, 2500); };

      const emitAssert = (element, option) => {
        const described = locatorsFor(element);
        window.__qaRecorderAction({
          action: 'assert', selector: described.selector, label: described.label, locators: described.locators, value: '',
          fieldTruncated: described.long, assertion: { type: option.type, expected: option.expected },
        });
        say('Validación agregada');
      };
      const choose = (element) => {
        const secret = sensitiveField(element);
        const options = [];
        const text = norm(element.innerText || element.textContent).slice(0, 200);
        if (!secret && text) options.push({ label: `Texto: «${text.slice(0, 40)}${text.length > 40 ? '…' : ''}»`, type: 'text', expected: text });
        options.push({ label: 'Está visible', type: 'visible', expected: '' });
        const isCheck = element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type);
        if (isCheck) options.push(element.checked ? { label: 'Está marcado', type: 'checked', expected: '' } : { label: 'Está desmarcado', type: 'unchecked', expected: '' });
        else if (!secret && ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) && element.value) {
          options.push({ label: `Valor: «${element.value.slice(0, 40)}»`, type: 'value', expected: element.value.slice(0, 500) });
        }
        if (typeof element.disabled === 'boolean') options.push(element.disabled ? { label: 'Está deshabilitado', type: 'disabled', expected: '' } : { label: 'Está habilitado', type: 'enabled', expected: '' });
        menu.replaceChildren();
        const title = document.createElement('b');
        title.textContent = secret ? 'Campo sensible: solo se valida que existe' : '¿Qué quieres validar?';
        menu.append(title);
        for (const option of options) {
          const item = document.createElement('button');
          item.type = 'button';
          item.textContent = option.label;
          item.addEventListener('click', () => { emitAssert(element, option); stop(); });
          menu.append(item);
        }
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = 'Cancelar';
        cancel.addEventListener('click', stop);
        menu.append(cancel);
        menu.hidden = false;
      };

      pick.addEventListener('click', () => {
        if (picking) { stop(); return; }
        picking = true;
        pick.classList.add('on');
        pick.textContent = 'Elige un elemento…';
        overlay.hidden = false;
      });
      // La capa transparente recibe los eventos mientras se elige: así la página no reacciona y también se pueden elegir
      // elementos deshabilitados, que el navegador no deja clicar.
      const targetAt = (event) => {
        overlay.style.pointerEvents = 'none';
        const element = document.elementFromPoint(event.clientX, event.clientY);
        overlay.style.pointerEvents = 'auto';
        return element && element !== host && element !== document.documentElement ? element : null;
      };
      overlay.addEventListener('mousemove', (event) => {
        const element = targetAt(event);
        if (!element || !menu.hidden) return;
        const rect = element.getBoundingClientRect();
        Object.assign(box.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
        box.hidden = false;
      });
      overlay.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const element = targetAt(event);
        if (element) choose(element);
      });
      document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && picking) stop(); }, true);
    };
    if (document.documentElement) mount();
    else document.addEventListener('readystatechange', mount, { once: true });
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  }
}
