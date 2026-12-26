---
name: release-readiness
description: Checklist para evaluar si una entrega está lista para liberarse según cobertura, defectos abiertos, resultados de regresión y riesgos pendientes. Úsala al resumir el estado de calidad para la gerencia.
version: 1.0.0
---
# Preparación para liberar

## Evidencia que debe revisarse
- **Cobertura de requerimientos:** cuántos tienen casos, cuántos están sin cobertura y por qué.
- **Ejecución:** casos ejecutados, aprobados y fallidos de la última regresión; casos omitidos.
- **Defectos abiertos:** por severidad y antigüedad, con sus riesgos asociados.
- **Riesgos pendientes:** vacíos sin respuesta y riesgos altos sin mitigación.
- **Automatización:** flujos nuevos probados con éxito frente a los que quedaron en borrador.
- **Aprobaciones:** entregas pendientes de revisión humana.

## Semáforo
- **Verde:** sin defectos bloqueantes ni críticos abiertos, regresión completa aprobada y riesgos altos mitigados.
- **Amarillo:** defectos mayores abiertos, cobertura incompleta o regresión parcial; liberar solo con aceptación explícita del riesgo.
- **Rojo:** defectos bloqueantes o críticos, regresión fallida o requerimientos clave sin cobertura.

## Reglas
1. Basa el semáforo solo en datos registrados; no inventes métricas.
2. Indica qué evidencia falta antes de decidir.
3. Los indicadores miden actividad, no calidad ni productividad de las personas.
4. La decisión de liberar es humana: ofrece la recomendación y sus razones, no la tomes.
