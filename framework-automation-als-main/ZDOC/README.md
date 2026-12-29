# Automatización de pruebas: guía de lectura

Este proyecto ayuda a comprobar aplicaciones y servicios de forma repetible.
Al finalizar una ejecución, genera un reporte para revisar los resultados y
guardar las evidencias. No sustituye la revisión del equipo de calidad.

## Comience aquí

Abra el [visor de documentación](./web/index.html) con doble clic. Funciona
sin conexión; muestra un resumen y también ofrece vistas técnicas para el
equipo de automatización. Las cifras del visor describen archivos y casos
definidos, **no resultados de una ejecución**.

| Si desea conocer… | Consulte |
|---|---|
| El propósito, los resultados y los cuidados generales | [Visión general](./01-arquitectura-framework.md) |
| Las pruebas de servicios | [API](./02-arquitectura-api.md) |
| Las pruebas de sitios web y su video | [WEB](./03-arquitectura-web.md) |
| Las pruebas de aplicaciones móviles | [MOBILE](./04-arquitectura-mobile.md) |
| Las pruebas de pantalla negra (terminal 5250 / AS400) | [TER_EMU](./06-arquitectura-ter-emu.md) |
| Cómo solicitar nuevos casos o una plataforma | [Guía de ampliación](./05-guia-nueva-plataforma.md) |

## Qué recibe el equipo

En cada ejecución que logra completar la generación del reporte:

- Un **reporte HTML**, que se abre en el navegador y muestra los resultados.
- Una carpeta **`Evidencias_Word`** con los documentos disponibles y otra
  **`Evidencias_PDF`** con su conversión a PDF.
- En WEB, si la grabación está activa, **`Evidencia_Video`** con videos de las
  páginas del navegador. No se graba el escritorio de Windows.
- En WEB y MOBILE, capturas de las pantallas utilizadas en los reportes.

Los PDF requieren Microsoft Word instalado en Windows y la dependencia
`pywin32`. Los videos requieren el componente FFmpeg de Playwright. Si falla la
preparación o la generación, revise el mensaje de error: no se debe asumir que
todos los archivos fueron creados. Las evidencias pueden contener datos
sensibles; compártalas solo con personas autorizadas.

## Nota para el equipo técnico

Las rutas de esta guía son relativas a la raíz del proyecto. El archivo
[README principal](../README.md) explica la instalación y la ejecución.
El visor muestra una instantánea del código; para actualizar sus datos:

```powershell
python ZDOC\tools\generar_arch_web.py
```

El visor analiza API, WEB y MOBILE; no representa todos los archivos
compartidos de la raíz, como `evidence_pdf.py`.
