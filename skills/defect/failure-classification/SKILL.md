---
name: failure-classification
description: Clasifica un fallo de prueba como defecto del producto, problema de datos, de ambiente, de automatización (selector, espera, step) o flaky, con la evidencia que lo sustenta. Úsala al analizar resultados fallidos.
version: 1.0.0
---
# Clasificación de fallos

Antes de llamar «defecto» a un fallo, descarta las demás causas. Clasifica en una sola categoría principal.

| Categoría | Señales | Siguiente paso |
|---|---|---|
| **Defecto del producto** | El resultado difiere del requerimiento de forma reproducible; datos y ambiente correctos; selectores sanos | Reportar con evidencia |
| **Datos** | Datos inexistentes, caducados, duplicados o con formato inválido; el mensaje de error habla de datos | Corregir datos de prueba |
| **Ambiente** | Timeouts, servicios caídos, 5xx, certificados, ambiente desplegado distinto | Reintentar tras verificar ambiente; escalar a infraestructura |
| **Automatización** | `undefined step`, selector no encontrado tras un cambio de UI, espera insuficiente, aserción mal escrita | Reparar feature, steps o pages |
| **Flaky** | Pasa y falla sin cambios; depende de tiempos o del orden | Estabilizar; no reportar como defecto |

## Procedimiento
1. Lee el escenario, el paso y el mensaje del fallo.
2. ¿Es reproducible? Si hay una repetición, compara los resultados.
3. Revisa si cambió la interfaz o los datos desde la última corrida exitosa.
4. Decide la categoría y escribe **por qué** con la evidencia (paso, mensaje, captura).
5. Si la certeza es baja, dilo y propone qué comprobar.

## Reglas
- Nunca afirmes causa raíz sin evidencia; separa hechos de hipótesis.
- Un `undefined step` nunca es un defecto del producto.
- No mezcles varios fallos distintos en un solo veredicto.
