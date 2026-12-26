import React from 'react';

const verdicts = {
  aprobable: ['aprobable', 'Sin objeciones que impidan usar el trabajo'],
  con_objeciones: ['con-objeciones', 'Con objeciones por resolver'],
  rechazar: ['rechazar', 'El revisor recomienda no usarlo tal cual'],
};

// Informe del revisor independiente: otro modelo y otro prompt que revisa lo que generó el autor.
export default function CriticReport({ review }) {
  if (!review) return null;
  if (review.error) return <p className="analyst-error" role="status">{review.error} El trabajo del autor no se perdió.</p>;
  const [tone, label] = verdicts[review.veredicto] ?? ['con-objeciones', review.veredicto];
  const { meta = {} } = review;
  const models = meta.modelsUsed?.length ? meta.modelsUsed.join(', ') : meta.requestedModel;
  return (
    <section className="critic-report" aria-label="Revisión independiente">
      <div className="critic-report__head">
        <strong>Revisión independiente</strong>
        <span className={`critic-report__verdict critic-report__verdict--${tone}`}>{label}</span>
      </div>
      <p>{review.resumen}</p>
      <p className="critic-report__meta">
        Revisó {models || 'un modelo'}{meta.generatorModels?.length ? ` · autor: ${meta.generatorModels.join(', ')}` : ''}.
        {meta.independent ? ' Modelo distinto al del autor.' : ' No se pudo usar un modelo distinto al del autor: la revisión es menos independiente.'}
        {meta.tools?.total ? ` Consultó las fuentes ${meta.tools.total} vez/veces.` : ''}
      </p>
      {review.objeciones.length > 0 && <ul className="critic-report__list">
        {review.objeciones.map((item) => <li key={item.id}>
          <details>
            <summary>
              <span className={`critic-report__sev critic-report__sev--${item.severidad}`}>{item.severidad}</span>
              {item.referencia} · {item.tipo}
              {item.origen === 'determinista' && <em> · control automático</em>}
            </summary>
            <p>{item.problema}</p>
            <p><strong>Sugerencia:</strong> {item.sugerencia}</p>
          </details>
        </li>)}
      </ul>}
      <p className="critic-report__meta">Es una segunda opinión: no cambia nada por sí sola y decides tú qué atender.</p>
    </section>
  );
}
