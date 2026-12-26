import React from 'react';

// Un cambio propuesto por Automation Engineer: detalle, validación y aprobación individual.
export default function ChangeCard({ change, dependency, busy, onApply }) {
  return (
    <article className="automation-change">
      <strong>{change.operacion.toUpperCase()} · {change.ruta}</strong>
      <p>{change.motivo}</p>
      {change.tipo === 'eliminar' && <p className="analyst-error">Impacto declarado: {change.impacto} Revisa las dependencias antes de eliminar.</p>}
      {change.tipo === 'excel' && <p>Hoja: {change.hojas[0].hoja}
        {change.hojas[0].columnas ? ` · Columnas: ${change.hojas[0].columnas.join(', ')}` : ` · Filas: ${change.hojas[0].filas.length}`}</p>}
      {change.tipo === 'eliminar' ? <p>{change.validacion.message}</p> : <details className={`automation-validation${change.validacion.ok ? '' : ' automation-validation--error'}`} open={!change.validacion.ok}>
        <summary>{change.validacion.ok ? 'Validación correcta' : 'Validación fallida'} · ver detalle</summary>
        <pre role={change.validacion.ok ? undefined : 'alert'}>{change.validacion.message}</pre>
      </details>}
      {change.tipo !== 'excel' ? <details><summary>Ver comparativo completo</summary>
        <pre className="designer-handoff__answer automation-change__diff">{change.diff}</pre>
      </details> : <details><summary>Ver hoja, columnas o filas propuestas</summary>
        {change.hojas.map((sheet) => <div key={sheet.hoja}><strong>Hoja: {sheet.hoja}</strong>
          <pre className="designer-handoff__answer automation-change__diff">{JSON.stringify(sheet, null, 2)}</pre></div>)}
      </details>}
      {dependency && dependency.status !== 'applied' && <p>Primero aprueba: {dependency.operacion} · {dependency.hojas?.[0]?.hoja}.</p>}
      {change.status === 'applied' ? <><p className="automation-change__ok">{change.tipo === 'eliminar' ? 'Eliminado.' : 'Aplicado.'}</p>
        {change.backup && <details><summary>Copia de seguridad</summary><p>{change.backup}</p></details>}</>
        : <button className="analyst-button" type="button" disabled={busy || !change.validacion.ok || Boolean(dependency && dependency.status !== 'applied')} onClick={() => onApply(change)}>
          {change.tipo === 'eliminar' ? 'Aprobar eliminación' : 'Aprobar y aplicar este cambio'}
        </button>}
    </article>
  );
}
