import React from 'react';

// Probar el flujo propuesto con Test Executor y mostrar el veredicto de Behave.
export default function FlowTest({ busy, consent, onConsentChange, pendingChanges, missingFeature, currentTest, onTest, onRepair, onAutoRepair, repair, onShowEvidence }) {
  const used = repair?.attempt ?? 0;
  const max = repair?.max ?? 2;
  return (
    <div className="automation-change" aria-label="Probar flujo">
      <strong>Probar flujo</strong>
      <p>Ejecuta con Test Executor todos los casos de Examples de los escenarios de esta propuesta y revisa el resumen de Behave. Se habilita cuando se aprobaron todos los cambios. Es una ejecución real y requiere tu autorización.</p>
      {pendingChanges > 0 && <p role="status">Faltan {pendingChanges} cambio(s) por aprobar para poder probar el flujo.</p>}
      {pendingChanges === 0 && missingFeature && <p role="status">Primero genera el .feature faltante.</p>}
      <label className="analyst-consent">
        <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => onConsentChange(event.target.checked)} />
        <span>Confirmo que revisé el ambiente y autorizo ejecutar los casos de este flujo.</span>
      </label>
      <button className="analyst-button" type="button" disabled={busy || !consent || pendingChanges > 0 || missingFeature} onClick={onTest}>
        {currentTest?.running ? 'Probando flujo…' : 'Probar flujo'}
      </button>
      {currentTest && <div role="status" aria-label="Resultado de la prueba del flujo">
        {currentTest.plan && <p>Casos probados: {currentTest.plan.scenarios.map((scenario) => `${scenario.name} (${scenario.cases.length})`).join('; ')}.</p>}
        <pre className="designer-handoff__answer automation-change__diff" aria-label="Consola de la prueba del flujo">{currentTest.output}</pre>
        {currentTest.failure && <p className="analyst-error" role="alert">{currentTest.failure}</p>}
        {currentTest.result && (() => {
          const { verification } = currentTest.result;
          const counts = verification?.summary;
          if (verification?.status === 'aprobado') {
            return <p className="automation-change__ok">Flujo verificado: {counts.scenarios.passed} de {verification.expectedScenarios} caso(s) pasaron y no hubo pasos fallidos ni sin definición. Esto confirma que el flujo se ejecuta con las verificaciones del escenario; no demuestra resultados de negocio que el escenario no verifica ni cobertura.</p>;
          }
          return <>
            <p className="analyst-error" role="alert">
              {verification?.status === 'incompleto' ? 'La prueba no quedó completa: hubo casos omitidos o sin ejecutar.' : verification?.status === 'sin_resumen'
                ? 'No se pudo confirmar el resultado: la salida no incluye el resumen de Behave.' : 'La prueba del flujo falló.'}
              {counts && ` Escenarios: ${counts.scenarios.passed} pasaron, ${counts.scenarios.failed} fallaron, ${counts.scenarios.skipped} omitidos. Pasos: ${counts.steps.failed} fallidos, ${counts.steps.undefined} sin definición.`}
              {` Código de salida: ${currentTest.result.exitCode ?? 'desconocido'}.`}
            </p>
            {verification?.failures?.length > 0 && <>
              <strong>Qué falló</strong>
              <ul>{verification.failures.map((item, index) => <li key={index}>{item.scenario} · {item.step}: {item.error}</li>)}</ul>
            </>}
            <div className="repair-box" aria-label="Autocorrección">
              <strong>Autocorrección con el agente</strong>
              <p>El agente lee el error de esta ejecución, corrige el código del flujo y tú apruebas cada cambio antes de volver a probar. Intentos usados: {used} de {max}.</p>
              <button className="analyst-button" type="button" disabled={busy || used >= max || !currentTest.result.executionId} onClick={onAutoRepair}>
                {used >= max ? 'Sin intentos de autocorrección' : `Corregir automáticamente (intento ${used + 1} de ${max})`}
              </button>
            </div>
            <p>También puedes pedir al agente que repare con esta información (revisa que no contenga datos sensibles) o volver a grabar el tramo afectado. La consola en vivo no siempre muestra el motivo del fallo; el detalle sale del resultado de Behave.</p>
            <button className="analyst-button analyst-button--secondary" type="button" disabled={busy} onClick={onRepair}>Preparar solicitud de reparación al agente</button>
          </>;
        })()}
        {currentTest.result?.evidenceWarning && <p>{currentTest.result.evidenceWarning}</p>}
        {(currentTest.result?.evidence || []).filter((file) => file.kind === 'html').map((file) => <div className="executor-evidence" key={file.id}>
          <button className="analyst-button analyst-button--secondary" type="button" onClick={() => onShowEvidence(file, currentTest.result.executionId)}>Ver Informe HTML</button>
          <span>{file.name}</span>
        </div>)}
      </div>}
    </div>
  );
}
