# 3. Pruebas de sitios web

## Qué hace

WEB realiza acciones en una página, como ingresar datos o pulsar botones, y
comprueba si el resultado coincide con lo esperado. Puede guardar capturas y,
si está habilitado, un video de las páginas durante cada escenario.

## Video de evidencia

- La grabación está **activa por defecto** y se guarda en formato WebM dentro
  de `Evidencia_Video` del reporte.
- Playwright graba las páginas del navegador utilizadas en la prueba, **no el
  escritorio ni otras ventanas de Windows**. Si un escenario abre varias
  páginas, puede generar varios videos.
- Un escenario omitido puede tener video si se abrió una página antes de
  determinar que debía omitirse.
- Las páginas pueden mostrar datos personales o credenciales. Trate los videos
  y las capturas como información sensible.
- Para desactivar la grabación, cambie `record_video=true` por
  `record_video=false` en `WEB\browser.properties`. Si la opción no existe,
  se considera activa.

## Dónde revisar los resultados

Abra `WEB\src\test\reports\report-<fecha y hora>\overview-features.html`.
La carpeta puede incluir:

| Carpeta | Contenido |
|---|---|
| `Evidencias_Word` | Documento de cada escenario ejecutado. |
| `Evidencias_PDF` | Conversión a PDF de los Word disponibles. |
| `screenshots` | Capturas usadas en el detalle del reporte. |
| `Evidencia_Video` | Videos de las páginas, cuando la grabación está activa. |

La existencia de la carpeta no garantiza que el reporte haya terminado: revise
los errores de la ejecución y confirme que estén los archivos esperados.

## Para el equipo técnico

- Se ejecuta desde la raíz con `.\run-tests.ps1 -Framework WEB`; sin filtro
  usa la selección predeterminada de `WEB\behave.ini`. Para otra etiqueta,
  añada `-Tags <etiqueta>`.
- `WEB\browser.properties` controla el navegador, el modo sin ventana, el
  registro opcional y la grabación. WEB utiliza Playwright.
- La grabación necesita FFmpeg de Playwright. Con el entorno WEB preparado:
  `WEB\.venv\Scripts\python.exe -m playwright install ffmpeg`.
- La conversión a PDF necesita Microsoft Word en Windows y `pywin32`. Los
  errores de conversión se informan; los Word copiados se conservan.
- Los datos de ejemplo se encuentran en `WEB\src\test\resources\data\excel`.
  El equipo técnico debe cuidar la correspondencia entre datos, casos y pasos.
