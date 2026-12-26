---
name: delivery-governance
description: Criterios de gobierno de entregas de los agentes (aprobación humana, trazabilidad, auditoría, límites de cambio) para coordinar el flujo analizar → diseñar → automatizar → ejecutar. Úsala al planificar o supervisar trabajo entre agentes.
version: 1.0.0
---
# Gobierno de entregas

## Flujo
Analizar (QA Analyst) → Diseñar (Test Designer) → Automatizar (Automation Engineer) → Ejecutar (Test Executor) → Analizar defectos (Defect Analyst).

## Puertas de aprobación
1. **Entrega de análisis:** revisada y aprobada por una persona antes de alimentar el diseño.
2. **Diseño de casos:** aprobado antes de automatizar; la versión usada queda registrada.
3. **Cambios al framework:** aprobados uno por uno; nunca se aplican en bloque.
4. **Ejecución real:** requiere confirmación explícita (puede modificar datos y reemplazar evidencias).

## Reglas
- Cada tarea debe poder reconstruirse: quién, cuándo, agente, modelo, skills, fuentes y archivos tocados (auditoría).
- Un agente nunca aprueba su propio trabajo.
- Una entrega rechazada vuelve al agente con las observaciones; no se continúa con ella.
- No se mezclan proyectos: cada entrega pertenece a un proyecto.
- Ante un fallo, se reanuda desde el avance guardado en vez de repetir todo.

## Plan de trabajo
Cuando se pida un objetivo, descomponlo en pasos por agente, indica qué entrega consume cada uno, dónde hay aprobación humana y cuál es el criterio de «terminado».
