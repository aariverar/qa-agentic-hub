# Framework de automatizacion TSOFT

Este espacio reúne los cuatro frameworks en un solo proyecto, manteniendo sus
archivos, configuraciones y dependencias separados:

- `API/`: pruebas de servicios API.
- `WEB/`: pruebas de la aplicación web.
- `MOBILE/`: pruebas de la aplicación móvil con Appium.
- `TER_EMU/`: pruebas de aplicaciones de pantalla negra (terminal 5250 / AS400) con el mismo estilo que WEB; trae un host simulado para probar sin conexión (`TER_EMU/README.md`).
- `ZDOC/`: documentación de arquitectura y guía paso a paso para automatizar (empieza por `ZDOC/README.md`).

Cada framework conserva su propia carpeta `src/test`, `behave.ini` y
`requirements.txt`. Ejecuta los comandos desde `E:\FW`; el lanzador cambia al
directorio del framework seleccionado para que se mantengan las rutas
relativas que usa cada framework.

## Preparar el entorno

Usa un entorno virtual independiente para cada framework. Así se evitan
conflictos entre las versiones de dependencias de los proyectos.

```powershell
py -m venv API\.venv
API\.venv\Scripts\python.exe -m pip install -r API\requirements.txt

py -m venv WEB\.venv
WEB\.venv\Scripts\python.exe -m pip install -r WEB\requirements.txt

py -m venv MOBILE\.venv
MOBILE\.venv\Scripts\python.exe -m pip install -r MOBILE\requirements.txt

py -m venv TER_EMU\.venv
TER_EMU\.venv\Scripts\python.exe -m pip install -r TER_EMU\requirements.txt
```

## Ejecutar pruebas

```powershell
.\run-tests.ps1 -Framework API
.\run-tests.ps1 -Framework WEB
.\run-tests.ps1 -Framework MOBILE
.\run-tests.ps1 -Framework TER_EMU
```

Para filtrar por etiqueta:

```powershell
.\run-tests.ps1 -Framework WEB -Tags Prueba1
```

Si todavía no existe un entorno virtual para el framework seleccionado, el
script usa `python` del `PATH`. En ese caso, activa primero el entorno virtual
correspondiente. También puedes ejecutar `python -m behave` directamente desde
la carpeta del framework.

Las pruebas pueden necesitar servicios externos, credenciales de prueba,
navegadores o un dispositivo/emulador configurado. WEB usa Playwright: después
de instalar sus requisitos ejecuta `WEB\.venv\Scripts\python.exe -m playwright
install chromium firefox webkit`. MOBILE también
requiere Appium y Android SDK; consulta `MOBILE\README.md` para sus pasos de
configuración.

## Evidencias

Cada reporte en `src\test\reports\report-...` incluye `Evidencias_Word` y
`Evidencias_PDF`. Los PDF se convierten desde los Word finales mediante
Microsoft Word instalado en Windows y la dependencia `pywin32`; si falla la
conversión, el error se informa y se conservan los Word.

En WEB, `browser.properties` controla `record_video=true` (por defecto).
Playwright graba las páginas del navegador, no el escritorio de Windows, y
guarda los videos WebM en `Evidencia_Video` del reporte. Para desactivarlo,
configura `record_video=false`. Los videos pueden contener datos sensibles.
La grabación requiere el FFmpeg de Playwright: ejecuta
`WEB\.venv\Scripts\python.exe -m playwright install ffmpeg` en cada equipo.
