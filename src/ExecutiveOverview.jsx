import React from 'react';

export default function ExecutiveOverview() {
  return (
    <section className="executive" aria-labelledby="executive-title">
      <div className="executive__diagram">
        <h2 id="executive-title">Mapa interactivo del proyecto</h2>
        <p>Usa el zoom y selecciona los componentes para explorar su alcance. Es documentación, no un monitor de ejecución en vivo.</p>
        <a href="/arquitectura-proyecto.html" target="_blank" rel="noopener noreferrer">Abrir diagrama completo en otra pestaña</a>
        <iframe
          title="Arquitectura gerencial del proyecto con Archify"
          src="/arquitectura-proyecto.html"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
        />
      </div>
    </section>
  );
}
