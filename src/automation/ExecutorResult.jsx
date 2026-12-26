import React from 'react';

const labels = { html: 'Ver Informe HTML', pdf: 'Descargar PFD', video: 'Descargar Video' };
const missing = { html: 'informe HTML', pdf: 'PDF', video: 'video' };

// Resultado de una ejecución del Test Executor: código de salida y evidencias (informe HTML, PDF y video).
export default function ExecutorResult({ result, onShowEvidence }) {
  return (
    <>
      <p>{result.exitCode === 0 ? 'Proceso finalizado con código 0.' : `Proceso finalizado con código ${result.exitCode ?? 'desconocido'}.`} Consulta las evidencias del framework; el código no garantiza que cada caso se haya ejecutado.</p>
      {result.evidenceWarning && <p>{result.evidenceWarning}</p>}
      <strong>Evidencias de esta ejecución</strong>
      <p>Los informes y videos pueden contener información sensible.</p>
      {['html', 'pdf', 'video'].map((type) => {
        const files = (result.evidence || []).filter((item) => item.kind === type);
        return files.length ? files.map((file) => <div className="executor-evidence" key={file.id}>
          <button className="analyst-button analyst-button--secondary" type="button" onClick={() => onShowEvidence(file)}>{labels[type]}</button>
          <span>{file.name}</span>
        </div>)
          : <p key={type}>No hay {missing[type]} disponible.</p>;
      })}
      <p>El informe HTML se abre en una pestaña aislada con sus recursos locales.</p>
    </>
  );
}
