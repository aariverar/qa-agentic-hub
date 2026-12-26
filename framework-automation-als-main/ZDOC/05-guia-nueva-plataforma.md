# 5. Guía para ampliar las pruebas

Esta guía ayuda a solicitar y coordinar una ampliación. La implementación debe
realizarla el equipo de automatización, con acceso controlado a los sistemas y
datos necesarios.

## Si necesita un caso nuevo

1. Defina el proceso que desea comprobar y el resultado esperado.
2. Identifique si corresponde a un servicio (API), un sitio (WEB) o una
   aplicación móvil (MOBILE).
3. Prepare datos de prueba autorizados, incluidos casos correctos y casos de
   error relevantes. Evite credenciales o información real innecesaria.
4. Acuerde con el equipo técnico qué casos se ejecutarán y en qué entorno.
5. Revise el reporte y las evidencias, y registre los resultados que necesiten
   seguimiento.

## Si necesita una plataforma nueva

Antes de comenzar, acuerde con el equipo técnico:

| Tema | Decisión necesaria |
|---|---|
| Alcance | Qué aplicación se probará, qué procesos y qué queda fuera. |
| Accesos | Entorno, usuarios de prueba y responsables de autorizarlos. |
| Ejecución | Equipo o servidor disponible, dependencias y frecuencia. |
| Resultados | Casos que deben revisarse y ubicación de los reportes. |
| Evidencias | Formatos necesarios, datos sensibles, acceso y tiempo de conservación. |
| Responsables | Quién mantiene los casos, atiende fallos y aprueba resultados. |

No se debe asumir que copiar WEB crea una plataforma funcional. El equipo
técnico debe adaptar la interacción, los datos y el cierre de la ejecución,
incorporar el conversor compartido de PDF si corresponde y probar los casos
aprobados, fallidos y omitidos. La grabación existente es exclusiva de WEB.

## Referencia técnica mínima

- Para ampliar API, parta de los datos y escenarios indicados en
  [API](./02-arquitectura-api.md). Para WEB y MOBILE, consulte sus respectivas
  [guías](./03-arquitectura-web.md) y [guías móviles](./04-arquitectura-mobile.md).
- Una plataforma nueva requiere configurar sus dependencias, casos, pasos,
  conexión con la aplicación, datos y generación de reportes. El lanzador
  `run-tests.ps1` solo admite actualmente API, WEB y MOBILE; integrar otra
  plataforma requiere modificarlo y validar también su ejecución automática.
- Si se reutiliza el reporte actual, conserve las plantillas y adapte la
  preparación de evidencias a la plataforma. Los PDF actuales dependen de
  `evidence_pdf.py`, Microsoft Word en Windows y `pywin32`.
- Compruebe que el HTML, los Word, los PDF y, cuando corresponda, los videos
  existan y puedan abrirse. Pruebe también qué ocurre si la conversión falla
  o un caso se omite.
- Nunca ejecute instrucciones de limpieza sobre carpetas con datos o evidencias
  sin revisar exactamente qué se eliminará y contar con autorización.
