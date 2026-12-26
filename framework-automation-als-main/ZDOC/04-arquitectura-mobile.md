# 4. Pruebas de aplicaciones móviles

## Qué hace

MOBILE automatiza acciones en una aplicación Android instalada en un dispositivo
o emulador. Permite revisar distintos flujos de negocio y conservar capturas
de las pantallas como evidencia.

La ejecución requiere un dispositivo o emulador disponible y los servicios de
automatización configurados. Algunos flujos también necesitan otros servicios,
como correo o bases de datos; su disponibilidad influye en el resultado.

## Dónde revisar los resultados

Abra `MOBILE\src\test\reports\report-<fecha y hora>\overview-features.html`.
El reporte puede contener `Evidencias_Word`, `Evidencias_PDF` y `screenshots`.
El Word se prepara por escenario ejecutado y el PDF se obtiene a partir de ese
documento. La grabación `Evidencia_Video` descrita para WEB no se aplica a MOBILE.

Las capturas y documentos pueden contener información sensible. Revise los
permisos antes de compartirlos y confirme que los archivos estén completos.

## Para el equipo técnico

- MOBILE utiliza Appium y Android. Consulte [la guía de instalación de MOBILE](../MOBILE/README.md).
- La configuración del dispositivo y la aplicación está en
  `MOBILE\mobile.properties` y `MOBILE\src\test\library\config_mobile.py`.
- Los datos se mantienen en los Excel de `MOBILE\src\test\resources\data\excel`;
  las etiquetas del caso seleccionan archivo y hoja.
- Desde la raíz: `.\run-tests.ps1 -Framework MOBILE -Tags NCD_Login`, usando
  una etiqueta que corresponda a los casos deseados.
- El PDF requiere Microsoft Word en Windows y `pywin32`. El antiguo script
  `convertir a pdf.py` no es el mecanismo automático del reporte actual.
