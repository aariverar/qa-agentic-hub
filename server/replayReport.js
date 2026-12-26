const html = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const actionNames = { navigate: 'Navegar', click: 'Clic', fill: 'Ingresar dato', select: 'Seleccionar', check: 'Marcar', press: 'Pulsar tecla', assert: 'Validar' };
const assertNames = {
  text: 'el texto es igual a', contains: 'el texto contiene', visible: 'está visible', hidden: 'no está visible', enabled: 'está habilitado',
  disabled: 'está deshabilitado', value: 'el valor es', checked: 'está marcado', unchecked: 'está desmarcado', url: 'la dirección contiene',
};
const statusNames = { passed: 'Correcto', failed: 'Fallido', skipped: 'Omitido', not_run: 'Sin ejecutar', warning: 'Advertencia' };
const overall = { passed: 'Reproducción correcta', failed: 'Reproducción con fallos', cancelled: 'Reproducción cancelada', running: 'En curso' };

function describe(step) {
  if (step.action === 'assert') {
    const expected = step.assertion?.expected ? ` «${step.assertion.expected}»` : '';
    return `${step.label || step.selector || 'La página'}: ${assertNames[step.assertion?.type] ?? 'se comprueba'}${expected}`;
  }
  if (step.action === 'navigate') return step.page;
  const value = ['fill', 'select', 'check', 'press'].includes(step.action) && step.value ? ` · valor: ${step.value}` : '';
  return `${step.label || step.selector}${value}`;
}

// Informe autocontenido (sin scripts ni recursos externos): resultado, duración, localizador usado, error y captura de cada paso.
export function replayReport(replay, { projectName = '' } = {}) {
  const steps = replay.steps ?? [];
  const results = new Map(replay.results.map((item) => [item.index, item]));
  const count = (status) => replay.results.filter((item) => item.status === status).length;
  const ran = replay.results.filter((item) => ['passed', 'failed', 'warning'].includes(item.status)).length;
  const percent = steps.length ? Math.round(((count('passed') + count('warning')) / steps.length) * 100) : 0;
  const duration = ((replay.finishedAt ?? Date.now()) - replay.startedAt) / 1000;
  const rows = steps.map((step, index) => {
    const result = results.get(index) ?? { status: 'not_run' };
    const screen = replay.screens?.get(index);
    return `<tr class="${html(result.status)}">
      <td>${index + 1}</td><td>${html(actionNames[step.action] ?? step.action)}</td>
      <td>${html(describe(step))}${step.tab > 1 ? `<small> · ventana ${step.tab}</small>` : ''}${step.frame ? '<small> · dentro de un marco</small>' : ''}</td>
      <td><span class="badge ${html(result.status)}">${html(statusNames[result.status] ?? result.status)}</span></td>
      <td>${result.ms != null ? `${(result.ms / 1000).toFixed(1)} s` : '—'}</td>
      <td>${result.used ? `<code>${html(result.used)}</code>${result.healed ? '<br><small>Se usó un localizador alternativo</small>' : ''}` : '—'}</td>
      <td>${result.error ? `<span class="error">${html(result.error)}</span>` : ''}${screen ? `<details><summary>Captura</summary><img alt="Captura del paso ${index + 1}" src="data:image/jpeg;base64,${screen.toString('base64')}"></details>` : ''}</td>
    </tr>`;
  }).join('\n');
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Informe de reproducción</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
  body{font:14px/1.5 system-ui,sans-serif;margin:0;background:#f4f6fa;color:#1c2330}
  main{max-width:1100px;margin:0 auto;padding:28px 20px}
  h1{font-size:22px;margin:0 0 4px}.meta{color:#5b6677;margin:0 0 18px}
  .summary{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:20px}
  .card{background:#fff;border:1px solid #dfe4ec;border-radius:10px;padding:12px 16px;min-width:130px}
  .card b{display:block;font-size:22px}.card span{color:#5b6677;font-size:12px}
  .bar{height:8px;border-radius:99px;background:#dfe4ec;overflow:hidden;margin:6px 0 0}.bar i{display:block;height:100%;background:#22a06b}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #dfe4ec;border-radius:10px;overflow:hidden}
  th,td{padding:9px 11px;text-align:left;vertical-align:top;border-bottom:1px solid #edf0f5;font-size:13px}th{background:#eef1f6;font-size:12px;color:#44506a}
  .badge{display:inline-block;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:600}
  .badge.passed{background:#dcf5e7;color:#13663f}.badge.failed{background:#fde0e0;color:#a12828}.badge.skipped,.badge.not_run{background:#e8ebf1;color:#58637a}.badge.warning{background:#fdf1d3;color:#7a5a07}
  tr.failed td{background:#fff7f7}.error{color:#a12828}code{font-size:12px;word-break:break-all}small{color:#667086}
  img{max-width:100%;margin-top:8px;border:1px solid #dfe4ec;border-radius:6px}summary{cursor:pointer;color:#3b4ec5}
  .note{margin-top:18px;color:#667086;font-size:12px}
</style></head><body><main>
<h1>${html(overall[replay.status] ?? replay.status)}</h1>
<p class="meta">${projectName ? `Proyecto ${html(projectName)} · ` : ''}${html(replay.origin ?? '')} · ${html(new Date(replay.startedAt).toLocaleString('es'))} · ${duration.toFixed(1)} s · ventana limpia (sin cookies ni sesión previa)</p>
<div class="summary">
  <div class="card"><b>${percent}%</b><span>pasos correctos</span><div class="bar"><i style="width:${percent}%"></i></div></div>
  <div class="card"><b>${count('passed')}</b><span>correctos</span></div>
  <div class="card"><b>${count('failed')}</b><span>fallidos</span></div>
  <div class="card"><b>${count('skipped')}</b><span>omitidos</span></div>
  <div class="card"><b>${count('not_run')}</b><span>sin ejecutar</span></div>
</div>
${replay.error ? `<p class="error">${html(replay.error)}</p>` : ''}
<table><thead><tr><th>#</th><th>Acción</th><th>Elemento</th><th>Resultado</th><th>Duración</th><th>Localizador</th><th>Detalle</th></tr></thead><tbody>
${rows}
</tbody></table>
<p class="note">Se ejecutaron ${ran} de ${steps.length} pasos. Los valores de campos protegidos no se guardan en este informe. Es una reproducción de lo grabado: no sustituye la ejecución del escenario con Test Executor.</p>
</main></body></html>`;
}
