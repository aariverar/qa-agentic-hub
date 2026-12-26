import bootstrapCss from 'bootstrap/dist/css/bootstrap.min.css?raw';
import bootstrapJs from 'bootstrap/dist/js/bootstrap.bundle.min.js?raw';
import jqueryJs from 'jquery/dist/jquery.min.js?raw';
import chartJs from '../node_modules/chart.js/dist/chart.umd.js?raw';
import fontAwesomeCss from '@fortawesome/fontawesome-free/css/all.min.css?raw';
import solidFont from '@fortawesome/fontawesome-free/webfonts/fa-solid-900.woff2?inline';
import { request } from './api.js';

function isolatedReport(expectedOrigin) {
  let pages;
  let assets;
  let initialized = false;
  const nonce = document.querySelector('script[nonce]').nonce;
  const addScript = (text) => {
    const script = document.createElement('script');
    script.nonce = nonce;
    script.textContent = text;
    document.head.append(script);
  };
  const render = (name) => {
    if (window.Chart) {
      document.querySelectorAll('canvas').forEach((canvas) => window.Chart.getChart(canvas)?.destroy());
    }
    const parsed = new DOMParser().parseFromString(pages[name], 'text/html');
    parsed.querySelectorAll('script, meta, base, iframe, object, embed, form, svg, math, video, audio, source').forEach((element) => element.remove());
    parsed.querySelectorAll('*').forEach((element) => {
      for (const attribute of [...element.attributes]) {
        const key = attribute.name.toLowerCase();
        if (key.startsWith('on') || ['srcset', 'action', 'formaction', 'poster', 'background', 'xlink:href'].includes(key)) {
          element.removeAttribute(attribute.name);
        } else if (key === 'src') {
          const resource = assets[attribute.value];
          if (element.tagName === 'IMG' && resource) element.setAttribute('src', resource);
          else element.removeAttribute(attribute.name);
        } else if (key === 'href') {
          const value = attribute.value;
          if (element.tagName === 'LINK' && assets[value] && ['style.css', 'icon.ico'].includes(value)) {
            element.setAttribute('href', assets[value]);
          } else if (element.tagName === 'A' && Object.hasOwn(pages, value)) {
            element.setAttribute('href', '#');
            element.setAttribute('data-report-page', value);
          } else if (!value.startsWith('#')) {
            element.removeAttribute(attribute.name);
          }
        }
      }
    });
    parsed.querySelectorAll('link:not([href])').forEach((element) => element.remove());
    document.querySelectorAll('[data-report-head]').forEach((element) => element.remove());
    for (const element of [...parsed.head.children]) {
      if (['STYLE', 'LINK', 'TITLE'].includes(element.tagName)) {
        element.setAttribute('data-report-head', '');
        document.head.append(element);
      }
    }
    document.body.replaceChildren(...parsed.body.childNodes);
    document.title = parsed.title || 'Informe de ejecución';
    document.dispatchEvent(new Event('DOMContentLoaded'));
  };
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-report-page]');
    if (link) {
      event.preventDefault();
      render(link.dataset.reportPage);
      window.scrollTo(0, 0);
    }
    const control = event.target.closest('.collapsable-control');
    const icon = control?.querySelector('i');
    if (icon) {
      icon.classList.toggle('fa-chevron-right');
      icon.classList.toggle('fa-chevron-down');
    }
  });
  window.addEventListener('message', (event) => {
    if (initialized || event.origin !== expectedOrigin || event.data?.type !== 'qa-report-init'
      || event.data.nonce !== nonce) return;
    initialized = true;
    try {
      ({ pages, assets } = event.data);
      const style = document.createElement('style');
      style.textContent = event.data.css;
      document.head.append(style);
      for (const script of event.data.scripts) addScript(script);
      render('overview-features.html');
      parent.postMessage({ type: 'qa-report-loaded' }, '*');
    } catch {
      parent.postMessage({ type: 'qa-report-error' }, '*');
    }
  });
  parent.postMessage({ type: 'qa-report-ready' }, '*');
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('No se pudo leer un recurso del informe.'));
    reader.readAsDataURL(blob);
  });
}

export async function openReport(reportWindow, executionId, token) {
  const base = `/api/executor/web/runs/${executionId}/report-assets`;
  const manifest = await (await request(base, token)).json();
  const pages = {};
  const assets = {};
  let main = '';
  for (let offset = 0; offset < manifest.length; offset += 8) {
    await Promise.all(manifest.slice(offset, offset + 8).map(async (file) => {
      const response = await request(`${base}/${file.id}`, token);
      if (file.name.endsWith('.html')) pages[file.name] = await response.text();
      else if (file.name === 'main.js') main = await response.text();
      else assets[file.name] = await dataUrl(await response.blob());
    }));
  }
  if (!pages['overview-features.html']) throw new Error('El informe no contiene la página principal.');
  if (!main) throw new Error('El informe no contiene main.js.');

  const icons = fontAwesomeCss.replace(/@font-face\s*\{[^}]*\}/g, '');
  const css = `${bootstrapCss}\n${icons}\n@font-face{font-family:"Font Awesome 5 Free";font-style:normal;font-weight:900;src:url("${solidFont}") format("woff2")}`;
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const policy = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`;
  const frame = reportWindow.document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('title', 'Informe de ejecución');
  frame.style.cssText = 'border:0;width:100%;height:100vh;display:block';
  reportWindow.document.title = 'Informe de ejecución';
  reportWindow.document.body.style.margin = '0';
  reportWindow.document.body.replaceChildren(frame);
  if (assets['icon.ico']) {
    const icon = reportWindow.document.createElement('link');
    icon.rel = 'icon';
    icon.href = assets['icon.ico'];
    reportWindow.document.head.append(icon);
  }
  await new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timeout);
      reportWindow.removeEventListener('message', receive);
      if (error) reject(error);
      else resolve();
    };
    const receive = (event) => {
      if (event.source !== frame.contentWindow) return;
      if (event.data?.type === 'qa-report-ready') {
        try {
          frame.contentWindow.postMessage({ type: 'qa-report-init', nonce, pages, assets, css, scripts: [jqueryJs, bootstrapJs, chartJs, main] }, '*');
        } catch {
          finish(new Error('No se pudieron enviar los recursos al informe HTML.'));
        }
      } else if (event.data?.type === 'qa-report-loaded') {
        finish();
      } else if (event.data?.type === 'qa-report-error') {
        finish(new Error('No se pudo mostrar el informe HTML.'));
      }
    };
    const timeout = setTimeout(() => finish(new Error('El informe HTML no respondió al iniciar.')), 15000);
    reportWindow.addEventListener('message', receive);
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body><script nonce="${nonce}">(${isolatedReport.toString()})(${JSON.stringify(window.location.origin)});<\/script></body></html>`;
  });
}
