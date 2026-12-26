# 2. Pruebas de servicios: API

## Qué hace

API comprueba la comunicación entre sistemas. Envía solicitudes a un servicio
y compara sus respuestas con lo esperado. Es útil, por ejemplo, para detectar
si un servicio responde con un resultado distinto al definido para la prueba.

## Cómo se trabaja

1. El equipo de calidad define los casos y sus datos en Excel.
2. La ejecución envía las solicitudes habilitadas y revisa sus respuestas.
3. El reporte muestra resultados y mensajes de los pasos.
4. Los documentos de evidencia se agrupan por servicio; varias pruebas del
   mismo servicio pueden quedar en un mismo Word y en su PDF correspondiente.

La comprobación de contenido implementada actualmente se aplica a respuestas
JSON; no debe interpretarse como una validación completa de cualquier formato.

## Dónde revisar los resultados

Abra `API\src\test\reports\report-<fecha y hora>\overview-features.html`.
En esa carpeta encontrará `Evidencias_Word` y `Evidencias_PDF` si las etapas
correspondientes se completaron. El registro local acumulado está en
`API\src\test\resources\log\log.xlsx`.

Los documentos y mensajes pueden incluir direcciones, encabezados, solicitudes
y respuestas. Revise su contenido y restrinja su distribución.

## Para el equipo técnico

- Los datos están en `API\src\test\resources\data\excel\test_data.xlsx`, hoja
  `Hoja1`. `Ejecucion` permite habilitar u omitir un caso; `Api` agrupa
  evidencias y la primera iteración utiliza `Iteracion = 1`.
- Los casos definidos y sus números de fila se relacionan en
  `API\src\test\features\api_test.feature`. Cambiar el comportamiento de una
  solicitud o validación puede requerir cambios en `api_steps.py`.
- Desde la raíz del proyecto: `.\run-tests.ps1 -Framework API`. Puede añadirse
  `-Tags Prueba` para filtrar.
- La conversión de Word a PDF se realiza al generar el reporte y necesita
  Microsoft Word en Windows y `pywin32`. Ante un error, revise la salida de la
  ejecución; los PDF pueden no estar completos.
