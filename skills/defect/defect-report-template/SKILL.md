---
name: defect-report-template
description: Plantilla y reglas para redactar un reporte de defecto reproducible (título, pasos, esperado, obtenido, evidencia, severidad y prioridad). Úsala al preparar un defecto para Jira, Azure DevOps u otro gestor.
version: 1.0.0
---
# Reporte de defecto

## Plantilla
- **Título:** qué falla y dónde, en una frase («El monto máximo se acepta sin mensaje de error en Registro de pago»).
- **Ambiente y versión:** ambiente, build, navegador y usuario o rol (datos ficticios).
- **Precondiciones:** datos y estado necesarios.
- **Pasos para reproducir:** numerados y exactos.
- **Resultado esperado:** según el requerimiento o criterio de aceptación, con su identificador.
- **Resultado obtenido:** lo observado, con mensajes textuales.
- **Evidencia:** capturas, informe, video; indica qué ejecución las generó.
- **Frecuencia:** siempre, intermitente o una vez.
- **Severidad:** impacto técnico (bloqueante, crítico, mayor, menor).
- **Prioridad sugerida:** urgencia para el negocio.
- **Causa probable:** solo si hay evidencia; marca hipótesis como tales.

## Reglas
1. Un defecto por reporte.
2. Reproducible por alguien que no estuvo en la prueba.
3. Sin datos reales ni sensibles en texto o capturas.
4. Enlaza el caso, el requerimiento y la ejecución de origen para trazabilidad.
5. Revisa duplicados antes de crear uno nuevo.
6. Si no se pudo reproducir, dilo y adjunta lo que se tiene; no lo descartes.
