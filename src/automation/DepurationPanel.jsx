import React from 'react';

const operationNames = { eliminar: 'Eliminar', modificar: 'Modificar', 'eliminar hoja': 'Eliminar hoja' };

// Depurar lo seleccionado: elimina un escenario y los componentes que solo él usa, con revisión previa y copia de respaldo.
export default function DepurationPanel({
  projectId, busy, loading, completeSelection, fullSelection, selectionKey, depuration, consent, onConsentChange, onPlan, onRun, onHide,
}) {
  const allApplied = depuration?.changes.every((change) => change.status === 'applied');
  return (
    <div className="automation-section" aria-label="Depurar escenarios">
      <strong>Depurar lo seleccionado</strong>
      <p>Elimina un escenario y los componentes que solo él usa: feature, steps, pages, Objects y la hoja del Excel. Lo que otro escenario siga usando se conserva. Debes seleccionar todos los casos de cada escenario.</p>
      <button className="analyst-button analyst-button--secondary" type="button" disabled={!projectId || busy || loading || !completeSelection || !fullSelection} onClick={onPlan}>
        Analizar componentes a eliminar
      </button>
      {completeSelection && !fullSelection && <p role="status">Selecciona todos los casos de cada escenario para poder depurarlo.</p>}
      {depuration && (depuration.selectionKey === selectionKey || allApplied) && <div className="automation-change">
        <strong>Escenarios: {depuration.scenarios.map((item) => item.name).join(', ')}</strong>
        {depuration.changes.map((change) => <article key={change.id}>
          <strong>{operationNames[change.operacion]} · {change.ruta}{change.tipo === 'excel' ? ` · ${change.hojas[0].hoja}` : ''}</strong>
          <p>{change.motivo}</p>
          {change.status === 'applied'
            ? <p className="automation-change__ok">Aplicado{change.backup ? ` · copia en ${change.backup}` : ''}</p>
            : change.diff && <details><summary>Ver detalle</summary><pre className="designer-handoff__answer automation-change__diff">{change.diff}</pre></details>}
        </article>)}
        {allApplied && <p className="automation-change__ok">Depuración completada. La lista de escenarios se actualizó.</p>}
        {depuration.kept.length > 0 && <details open><summary>Se conservan porque se comparten ({depuration.kept.length})</summary>
          <ul>{depuration.kept.map((item) => <li key={item.ruta}>{item.ruta}: {item.motivo}</li>)}</ul></details>}
        {depuration.warnings.map((warning) => <p key={warning} className="analyst-error" role="alert">{warning}</p>)}
        <label className="analyst-consent">
          <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => onConsentChange(event.target.checked)} />
          <span>Entiendo que esto elimina archivos y la hoja del Excel de forma permanente (se guarda una copia en WEB\propuestas) y que revisé lo que se conserva.</span>
        </label>
        {!allApplied
          ? <button className="analyst-button" type="button" disabled={busy || !consent} onClick={onRun}>Eliminar los componentes listados</button>
          : <button className="analyst-link" type="button" onClick={onHide}>Ocultar resumen</button>}
      </div>}
    </div>
  );
}
