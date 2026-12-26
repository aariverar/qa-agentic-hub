---
name: behave-output-triage
description: Interpreta la salida y el resumen de Behave (escenarios, pasos fallidos, sin definición, omitidos) para dar un veredicto fiable de una ejecución. Úsala al analizar resultados de pruebas.
version: 1.0.0
---
# Triage de la salida de Behave

El código de salida solo dice si hubo fallos; el **resumen** dice qué pasó.

## Veredictos
- **Aprobado:** todos los escenarios esperados pasaron y no hubo pasos fallidos ni sin definir.
- **Fallido:** al menos un escenario o paso falló.
- **Incompleto:** hubo escenarios omitidos o sin ejecutar respecto de los esperados.
- **Sin resumen:** la salida no incluye el resumen de Behave; no se puede afirmar nada.

## Cómo leer
1. Busca primero el bloque final: `N features passed, M failed, K skipped`, `scenarios` y `steps`.
2. Compara los escenarios ejecutados con los esperados: si faltan, es incompleto aunque el código sea 0.
3. Los pasos **undefined** indican steps sin implementar: es un problema de automatización, no del producto.
4. Un paso fallido se ubica por escenario y paso; el mensaje debajo es la causa inmediata.
5. La consola en vivo puede truncarse: el detalle confiable sale del resultado estructurado.

## Qué no concluir
- Que el producto está bien porque el proceso terminó con código 0.
- Que un fallo es un defecto del producto sin descartar datos, ambiente y selectores.
- Que un caso con Ejecutar=NO se ejecutó.

## Salida esperada
Veredicto, conteos, lista de escenarios y pasos con fallo, y la sospecha inicial (automatización, datos, ambiente o producto) con la evidencia que la sustenta.
