import React from 'react';

// Comparación estática entre Excel, Objects, pages, steps y Gherkin de una propuesta.
export default function AlignmentPanel({ alignment }) {
  return (
    <div className="automation-change">
      <strong>Correspondencia Excel · Objects · pages · steps · Gherkin</strong>
      {alignment.estado !== 'analizado' ? <p role="alert">{alignment.mensaje}</p> : <>
        <p>Comparación estática de {alignment.comprobados} pasos en {alignment.alcance}, considerando los archivos existentes y los propuestos en conjunto. No ejecuta ni importa código del framework.</p>
        {alignment.problemas.length ? <ul role="alert">{alignment.problemas.map((item, index) =>
          <li key={index}>{item.archivo} · {item.tipo}: {item.paso} — {item.problema}</li>)}</ul>
          : <p>No se detectaron discrepancias en esta comparación limitada.</p>}
        {alignment.omitidos > 0 && <p>Se omitieron {alignment.omitidos} avisos adicionales.</p>}
        {alignment.limitaciones.length > 0 && <p role="alert">No se pudo analizar completamente: {alignment.limitaciones.join('; ')}.</p>}
        {alignment.gherkin?.length > 0 && <details>
          <summary>Escenarios asociados a los steps</summary>
          <ul>{alignment.gherkin.map((item, index) => <li key={index}>
            {item.archivoSteps} · {item.paso}: {item.referencias.length
              ? item.referencias.map((ref) => `${ref.archivo} · ${ref.escenario} (${ref.estado})`).join('; ')
              : 'sin escenario asociado; la propuesta necesita un .feature o una aclaración del agente'}.
          </li>)}</ul>
          {alignment.gherkinOmitidos > 0 && <p>Se omitieron {alignment.gherkinOmitidos} definiciones adicionales.</p>}
        </details>}
        <p>Se revisan referencias estáticas reconocibles a pages, métodos, constantes, hojas y columnas; los patrones dinámicos o indirectos pueden quedar sin comprobar. No valida valores, ejecución real ni selectores. Confirma con el dry-run y pruebas autorizadas después de aprobar los cambios.</p>
      </>}
    </div>
  );
}
