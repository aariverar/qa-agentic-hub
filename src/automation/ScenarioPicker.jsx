import React from 'react';

// Lista de escenarios y casos del framework, con el Gherkin acotado y la aprobación de casos nuevos.
export default function ScenarioPicker({
  scenarios, selectedScenarios, selectedCases, loading, busy, error, projectId, completeSelection, pendingCases, disabledCases,
  caseProposal, designs, designId, onToggleScenario, onToggleCase, onRefresh, onPrepareProposal, onApplyCaseChange, onDesignChange,
}) {
  return (
    <>
      <strong>Escenarios y casos de prueba existentes</strong>
      <p>Selecciona uno o varios escenarios y los casos del Excel para cada uno.</p>
      {scenarios.map((scenario) => <div className="automation-change" key={scenario.id}>
        <label className="analyst-consent">
          <input type="checkbox" checked={selectedScenarios.includes(scenario.id)} disabled={busy || loading || Boolean(scenario.blockedReason)}
            onChange={(event) => onToggleScenario(scenario, event.target.checked)} />
          <span>{scenario.name}</span>
        </label>
        {scenario.blockedReason && <p>{scenario.blockedReason}</p>}
        {scenario.gherkin && <details className="automation-gherkin">
          <summary>Ver Gherkin</summary>
          <pre className="designer-handoff__answer automation-change__diff">{scenario.gherkin}</pre>
        </details>}
        {selectedScenarios.includes(scenario.id) && <div>
          <p>Selecciona los casos:</p>
          {scenario.cases.map((item) => <label className="analyst-consent" key={item.id}>
            <input type="checkbox" checked={(selectedCases[scenario.id] || []).includes(item.id)}
              disabled={busy || loading || !['SI', 'NO'].includes(item.execution)}
              onChange={(event) => onToggleCase(scenario, item, event.target.checked)} />
            <span>{item.name} · fila {item.index + 1} · Ejecutar={item.execution || 'vacío'}{!item.inFeature ? ' · requiere aprobación' : ''}</span>
          </label>)}
          {scenario.cases.length === 0 && <p>La hoja no contiene casos de prueba.</p>}
        </div>}
      </div>)}
      <button className="analyst-link" type="button" disabled={busy || loading} onClick={onRefresh}>
        {loading ? 'Cargando casos…' : 'Actualizar casos del framework'}
      </button>
      {!loading && !error && scenarios.length === 0 && <p>No se encontraron Scenario Outline en los archivos feature WEB.</p>}
      {pendingCases && <><p>Algunos casos no están en Examples. Debes revisar y aprobar los cambios antes de ejecutar.</p>
        <button className="analyst-button analyst-button--secondary" type="button" disabled={busy || !projectId || !completeSelection} onClick={onPrepareProposal}>Preparar cambios para aprobación</button></>}
      {caseProposal && <div className="automation-change">
        <strong>Propuesta de actualización del feature</strong><p>{caseProposal.answer}</p>
        {caseProposal.changes.map((change) => <article key={change.id}>
          <strong>{change.ruta}</strong><p>{change.validacion.message}</p>
          <details><summary>Ver comparativo completo</summary><pre className="designer-handoff__answer automation-change__diff">{change.diff}</pre></details>
          {change.status === 'applied' ? <p>Aplicado. Actualiza la selección para continuar.</p>
            : <button className="analyst-button" type="button" disabled={busy || !change.validacion.ok} onClick={() => onApplyCaseChange(change)}>Aprobar y aplicar este cambio</button>}
        </article>)}
      </div>}
      {disabledCases && <p>Los casos seleccionados con Ejecutar=NO se habilitarán solo en memoria; el Excel no cambiará.</p>}
      <label htmlFor="executor-design">Diseño aprobado relacionado (opcional)</label>
      <select id="executor-design" value={designId} disabled={busy} onChange={(event) => onDesignChange(event.target.value)}>
        <option value="">Sin diseño relacionado</option>
        {designs.map((run) => <option key={run.id} value={run.id}>Versión {run.version ?? 'histórica'} · {new Date(run.startedAt).toLocaleString('es')}</option>)}
      </select>
      <p>La relación es manual; no garantiza que el caso cubra el diseño.</p>
    </>
  );
}
