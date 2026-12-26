---
name: evidence-reporting
description: Reglas para reunir, atribuir y presentar evidencias de una ejecución (informe HTML, PDF, video) sin mezclar corridas ni exponer datos sensibles. Úsala al preparar o revisar reportes.
version: 1.0.0
---
# Evidencias y reportes de ejecución

## Qué se considera evidencia
Informe HTML, documentos Word/PDF por caso y videos generados por el framework durante **esa** ejecución.

## Reglas
1. **Atribución:** una evidencia pertenece a una ejecución solo si el reporte es nuevo y único respecto de la corrida; si aparecen varios reportes nuevos, no se asocia ninguno.
2. Si la fecha de un documento no permite atribuirlo con seguridad, se omite y se advierte cuántos se omitieron.
3. Cada evidencia se identifica por nombre y tipo; nunca se expone una ruta del sistema de archivos.
4. Los informes y videos pueden contener datos sensibles: se avisa antes de compartirlos.
5. El informe HTML se abre aislado, con sus recursos locales, sin ejecutar scripts de origen externo.
6. No se mezclan evidencias de corridas distintas ni se reutilizan entre proyectos.

## Qué incluir en un resumen
Escenarios y casos ejecutados, veredicto, evidencias disponibles y advertencias (omitidas o no atribuibles).

## Qué evitar
- Afirmar que un caso pasó solo porque existe su documento.
- Borrar o reemplazar evidencias de una corrida anterior sin avisar: el framework puede hacerlo al generar el informe, y debe confirmarse antes.
