import React from 'react';
import { summarizeAutomationChanges } from '../automationSummary.js';
import AlignmentPanel from './AlignmentPanel.jsx';
import ChangeCard from './ChangeCard.jsx';
import FlowTest from './FlowTest.jsx';
import CriticReport from '../CriticReport.jsx';

// Resultado de Automation Engineer: análisis, plan para avanzar, correspondencia estática y cambios por aprobar.
export default function ProposalResult({
  result, busy, consent, hasSource, additionalContext, onAdditionalContextChange, onSubmit, onPrepareRecording, onApplyChange,
  missingFeature, pendingChanges, flow, draftDirectory, onSaveDraft, onDownload,
}) {
  return (
    <>
      <strong>Trabajo de Automation Engineer</strong>
      <p>Analizó {result.consulted.length} archivos WEB y {result.excel?.hojas.length || 0} hojas de datos.
        {result.mode === 'review' ? ' Revisión del código WEB; excluye database.ini, browser.properties, reportes y evidencias.' : result.caseId ? ` Caso solicitado: ${result.caseId}.` : result.designerRunId ? ' Se solicitó analizar el diseño completo.' : ' Se utilizó una grabación revisada sin diseño aprobado.'} No se han ejecutado pruebas.</p>
      <details className="automation-change" aria-label="Resumen de componentes de la propuesta">
        <summary>Componentes · {result.changes.length} cambios · {result.changes.filter((change) => change.status === 'applied').length} aplicados</summary>
        <ul>{summarizeAutomationChanges(result.changes).map((component) => <li key={component.label}>
          {component.label}: {component.changes.length
            ? component.changes.map((change) => `${change.ruta} (${change.status === 'applied' ? change.tipo === 'eliminar' ? 'eliminado' : 'aplicado' : change.validacion.ok ? 'pendiente de aprobación' : 'validación fallida'})`).join('; ')
            : 'sin cambios propuestos; puede reutilizarse o estar pendiente'}.
        </li>)}</ul>
        <p>El resumen solo describe esta propuesta; no verifica que el flujo esté completo ni que funcione. Los escenarios nuevos deben declarar su hoja y tener los steps implementados para ejecutarse correctamente.</p>
      </details>
      <details className="automation-change"><summary>Archivos y estructura consultados</summary>
        <ul>{result.consulted.map((file) => <li key={file}>{file}</li>)}</ul>
        {result.excel?.hojas.map((sheet) => <p key={sheet.name}>Excel · {sheet.name}: {sheet.headers.join(', ')}. Siguiente índice de datos: {sheet.nextIndex}.</p>)}
      </details>
      <strong>Análisis del agente</strong>
      <p className="automation-engineer__answer">{result.answer}</p>
      <CriticReport review={result.review} />
      <div className="automation-change" aria-label="Plan para completar el flujo">
        <strong>Cómo avanzar hacia la ejecución</strong>
        {result.siguientesPasos == null
          ? <p>No se recibió un plan estructurado. Solicita al agente los bloqueos concretos y qué reparar, aclarar o volver a grabar; no asumas que el flujo está listo.</p>
          : result.siguientesPasos.length === 0
            ? <p>El agente no indicó pendientes adicionales. Esto no significa que el flujo esté validado.</p>
            : result.siguientesPasos.map((item, index) => <div className="automation-change" key={index}>
              <strong>{item.tipo === 'grabar' ? 'Volver a grabar' : item.tipo === 'aclarar' ? 'Aclaración necesaria' : 'Reparación pendiente'} · {item.paso}</strong>
              <p>{item.motivo}</p>
              <ol>{item.acciones.map((action, position) => <li key={position}>{action}</li>)}</ol>
              <p>Por confirmar: {item.verificacion}</p>
              {item.tipo === 'grabar' && <button className="analyst-button analyst-button--secondary" type="button"
                disabled={busy} onClick={() => onPrepareRecording(item)}>Preparar nueva grabación</button>}
            </div>)}
        <p>Aprueba las reparaciones y sus dependencias, completa el contexto solicitado y vuelve a generar la propuesta. Después selecciona los casos en Test Executor: comprobará las definiciones antes de ejecutar, con tu autorización.</p>
      </div>
      {result.planDatos && <details className="automation-change"><summary>Plan de datos Excel</summary>
        <p className="automation-engineer__answer">{result.planDatos}</p>
      </details>}
      {result.alignment && <AlignmentPanel alignment={result.alignment} />}
      {missingFeature && <div className="automation-change analyst-form">
        <p className="analyst-error" role="alert">Falta el .feature: hay steps sin ningún escenario Gherkin que los use, por lo que el flujo no puede ejecutarse. Pide al agente que lo cree; se reemplazará esta propuesta y se conservan los cambios ya aplicados.</p>
        <button className="analyst-button" type="button" disabled={busy || !consent || !hasSource} onClick={() => onSubmit(null, 'feature')}>Generar el .feature faltante</button>
      </div>}
      {result.mode !== 'review' && result.changes.length > 0 && result.changes.every((change) => change.tipo === 'excel') && <p className="analyst-error" role="alert">
        Propuesta incompleta: solo contiene cambios Excel y no implementa el flujo. Revisa las indicaciones del agente y evita agregar filas duplicadas.
      </p>}
      <p>Orden sugerido: Excel, Gherkin, steps y componentes. Aprueba cada cambio por separado; pueden quedar incompletos hasta aprobar todos. La validación no ejecuta pruebas.</p>
      <details className="automation-change"><summary>Alcance de validación y aprobaciones</summary>
        <p>Se comprueban sintaxis o estructura, no funcionalidad, selectores ni cobertura. Las filas ficticias se agregan con Ejecutar=NO; Test Executor puede habilitar en memoria las filas seleccionadas de escenarios compatibles.</p>
        <p>Cada aprobación se aplica inmediatamente; archivos relacionados pueden quedar incompletos. No edites los mismos archivos durante la aplicación. La propuesta caduca al reiniciar el servidor o después de una hora.</p>
        <p>La revisión puede proponer reparar código y eliminar archivos concretos de features, steps y pages; no elimina bibliotecas, configuración ni Excel. La generación también admite cambios al Excel, con aprobación separada por operación.</p>
      </details>
      {result.mode !== 'review' && <div className="automation-change analyst-form">
        <p>{result.changes.length === 0
          ? 'El agente no propuso cambios. Completa la información pendiente y vuelve a generar la propuesta.'
          : 'Si hay aclaraciones pendientes, puedes responderlas y generar otra propuesta. La propuesta visible se reemplazará; los cambios ya aplicados no se revierten.'}</p>
        <label htmlFor="automation-followup">Respuesta a las preguntas del agente</label>
        <textarea id="automation-followup" value={additionalContext} onChange={(event) => onAdditionalContextChange(event.target.value)}
          maxLength={4000} disabled={busy} placeholder="Indica resultados esperados y aclara las dudas; no incluyas información sensible." />
        <button className="analyst-button" type="button" disabled={busy || !consent || !hasSource} onClick={onSubmit}>Volver a generar propuesta</button>
      </div>}
      {result.changes.map((change) => (
        <ChangeCard key={change.id} change={change} busy={busy} onApply={onApplyChange}
          dependency={change.dependeDe && result.changes.find((item) => item.id === change.dependeDe)} />
      ))}
      {result.testable && <FlowTest busy={busy} pendingChanges={pendingChanges} missingFeature={missingFeature} {...flow} />}
      {result.designerRunId && result.files.length > 0 && <button className="analyst-button analyst-button--secondary" type="button" disabled={busy || Boolean(draftDirectory)} onClick={onSaveDraft}>Guardar borradores para revisión</button>}
      {draftDirectory && <p>Borradores guardados en: {draftDirectory}. No forman parte de las suites ejecutables.</p>}
      {result.files.map((file) => <button className="analyst-link" key={file.nombre} type="button" onClick={() => onDownload(file)}>Descargar {file.nombre}</button>)}
    </>
  );
}
