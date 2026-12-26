---
name: excel-data-driven
description: Reglas para el Excel de datos del framework (hojas por flujo, columna Ejecutar, filas ficticias, alineación con Examples y Objects). Úsala al planificar o proponer cambios al Excel.
version: 1.0.0
---
# Excel de datos (data-driven)

## Estructura
- Una hoja por flujo; su nombre coincide con la hoja que declara el feature.
- La primera fila son los encabezados. Debe existir la columna **Ejecutar** (SI/NO).
- Cada fila de datos corresponde a una fila de `Examples` del feature.

## Reglas
1. **Datos ficticios siempre.** Nunca credenciales, datos personales ni valores reales de ambientes.
2. Las filas nuevas se proponen con `Ejecutar=NO`; quien ejecuta decide qué filas habilitar.
3. Las columnas nuevas deben tener su nombre definido en `Objects` y ser usadas por la page correspondiente; si no, no se agregan.
4. Orden de aprobación: primero la hoja, luego las columnas y por último las filas.
5. No dupliques filas existentes ni sobrescribas datos: solo se anexa.
6. No se envían las filas existentes al agente: planifica con las cabeceras y la estructura.
7. Un valor sensible grabado se registra como `[COMPLETAR]`; nunca lo copies.
8. Cada columna propuesta debe justificar su uso: qué paso del flujo la lee.

## Verificación
Las columnas, las hojas y los índices de Examples deben coincidir entre Excel, Objects, pages, steps y feature.
