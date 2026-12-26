# 1. Visión general

## Para qué sirve

El proyecto reúne tres formas de comprobar una solución:

| Área | Qué revisa | Ejemplo |
|---|---|---|
| **API** | Comunicación entre sistemas y servicios. | Comprobar la respuesta de un servicio. |
| **WEB** | Acciones y resultados en un sitio web. | Iniciar sesión en una página. |
| **MOBILE** | Acciones y resultados en una aplicación Android. | Realizar un flujo en un dispositivo o emulador. |

Cada área mantiene sus propios datos y configuración. Las tres comparten el
lanzador `run-tests.ps1` y el conversor de evidencias `evidence_pdf.py`, por lo
que no deben copiarse por separado suponiendo que son completamente autónomas.

## Cómo se desarrolla una ejecución

1. El equipo selecciona los casos y prepara los datos de prueba, normalmente en Excel.
2. La herramienta realiza las acciones y compara los resultados con lo esperado.
3. Registra el resultado de cada caso: aprobado, fallido u omitido.
4. Prepara el reporte y las evidencias disponibles para revisión.

Un caso omitido no demuestra que la funcionalidad funcione. Un fallo puede
deberse a la aplicación, los datos, el entorno o la propia automatización: el
equipo responsable debe analizarlo.

## Dónde están los resultados

Dentro de la carpeta de la plataforma, cada reporte se guarda en
`src\test\reports\report-<fecha y hora>\`. Abra `overview-features.html` para
consultar el resumen. El detalle se encuentra en los archivos
`report-feature-*.html` de esa misma carpeta.

| Contenido | Uso |
|---|---|
| `Evidencias_Word` | Documentos Word de los casos o servicios procesados. |
| `Evidencias_PDF` | Copias en PDF de los Word disponibles al preparar el reporte. |
| `screenshots` | Capturas utilizadas por WEB y MOBILE. |
| `Evidencia_Video` | Solo WEB, cuando la grabación está activa: videos WebM de las páginas. |

API agrupa el Word por servicio; WEB y MOBILE generan Word por escenario
ejecutado, según sus reglas. Los casos omitidos no generan su Word final en WEB
y MOBILE; en WEB sí puede existir un video si se abrió una página.

El reporte se genera al finalizar la ejecución. Si se interrumpe antes del
cierre, o si falla alguna etapa, puede quedar incompleto. La conversión a PDF
requiere Microsoft Word en Windows y `pywin32`. Si falla, se informa el error y
se conserva el Word copiado; no se debe dar por generado el PDF.

Durante la ejecución se usan carpetas temporales de evidencias y capturas. Si
su limpieza falla por permisos u otros motivos, revise las advertencias:
pueden quedar archivos anteriores y aparecer en un reporte posterior. No elimine
evidencias sin confirmar que estén respaldadas.

## Decisiones y cuidados importantes

- **Confidencialidad:** reportes, Word, PDF, capturas y videos pueden contener
  datos personales, credenciales u otra información sensible. Defina acceso,
  conservación y eliminación autorizada.
- **Video WEB:** está activo por defecto y muestra páginas del navegador, no el
  escritorio. El contenido de la página puede incluir información sensible.
- **Disponibilidad:** API necesita acceso al servicio; WEB, al sitio y al
  navegador; MOBILE, al dispositivo o emulador y sus servicios de conexión.
- **Ejecución automática:** los procesos de Azure existentes para API y WEB
  intentan publicar reportes, pero su configuración actual no garantiza que
  una ejecución fallida marque el proceso como fallido. Además, debe comprobarse
  que el equipo de ejecución tenga Word; no se garantiza que esté disponible.
- **Interpretación:** el reporte es un insumo de calidad, no una certificación
  de cobertura ni una garantía de ausencia de defectos.

## Referencia técnica mínima

El lanzador permite elegir API, WEB o MOBILE y, opcionalmente, una etiqueta
para filtrar casos. Las instrucciones de instalación están en el
[README principal](../README.md). Cada plataforma usa Behave y sus propias
dependencias; WEB usa Playwright y MOBILE usa Appium.

Para modificar el proyecto, el equipo técnico debe mantener la relación entre
los casos, los datos, la generación de reportes y el conversor compartido.
El visor ofrece diagramas y un explorador de archivos como apoyo.
