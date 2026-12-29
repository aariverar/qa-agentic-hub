# TER_EMU: automatización de pantalla negra (terminal 5250 / AS400)

Mismo framework que `WEB`, pero en lugar de abrir una URL en un navegador **se conecta a un host** (IBM i / AS400) y maneja la pantalla:
Behave + Excel + Word/PDF de evidencia + reporte HTML, con la misma estructura de carpetas.

| En WEB | En TER_EMU |
|---|---|
| Playwright abre una URL | Un emulador abre la sesión con la **url de inicio** del Excel (`tn5250://host:23`) |
| `context.page` | `context.terminal` |
| Localizadores (`#id`, XPath) en `Objects/` | Posiciones de pantalla `(fila, columna, largo)` en `Objects/terminalObjects.py` |
| `UTIL_WEB.resaltar(...)` | `UTIL_TER.resaltar(...)`: la zona sale resaltada en la captura |
| Captura del navegador | Imagen de la pantalla negra (verde) generada desde el texto de la pantalla |
| `browser.properties` | `terminal.properties` |
| Video del navegador | No aplica: la evidencia son las pantallas en el Word y el reporte |

## Probar sin host (viene listo)

Trae un **host simulado** (`emulator=fake`) con pantalla Sign On y menú, para comprobar todo el framework sin conexión:

```powershell
py -m venv TER_EMU\.venv
TER_EMU\.venv\Scripts\python.exe -m pip install -r TER_EMU\requirements.txt
.\run-tests.ps1 -Framework TER_EMU            # 3 escenarios de ejemplo
TER_EMU\.venv\Scripts\python.exe TER_EMU\selftest.py   # comprobaciones de la librería de terminal
```

Las credenciales de demostración son `DEMOUSR` / `DEMOPASS` y la url es `fake://DEMO400`. El reporte queda en `src\test\reports\report-...`
(HTML, `Evidencias_Word`, `Evidencias_PDF` y `screenshots`); los PDF necesitan Microsoft Word y pywin32, y si no están se conservan los Word.

## Conectar a un host real

1. Elige el emulador en `terminal.properties` (`emulator=`):
   - **`pcomm`** (recomendado en Windows con IBM Personal Communications): usa la sesión ya configurada en PCOMM por COM (pywin32). La url es
     `pcomm://A` (nombre corto de la sesión). Con `pcomm_profile=` el perfil `.ws` se abre y cierra solo.
   - **`p5250`**: `pip install -r requirements-5250.txt` y apuntar `s3270_path=` a `ws3270.exe` (x3270). Es una librería pequeña basada en el motor 3270, GPLv3 y
     sin mantenimiento reciente: valida que funcione con tu IBM i y revisa su licencia antes de usarla en un producto comercial.
   - **`fake`**: la simulación.
2. Escribe en el Excel la **url de inicio de la aplicación**: `tn5250://as400.empresa.com` (puerto 23), `tn5250s://host` (TLS, 992), `tn5250://host:2323`,
   o solo `host`. Opcionales: `?device=QPADEV0001&codepage=cp284&model=3279-2`.
3. Ajusta las posiciones de los campos y los textos de pantalla en `src\test\pages\Objects\terminalObjects.py`.
4. **Claves:** no las escribas en el Excel. Usa `%ENV:AS400_PASSWORD%` en la columna de contraseña y define la variable de entorno
   (o el secreto en tu pipeline).

> Ninguno de los emuladores reales se pudo probar contra un host en este entorno (solo `fake`). El código maneja errores con mensajes claros,
> pero la primera ejecución contra tu IBM i debe hacerse con una pantalla sencilla.

## Validar por detrás de la pantalla (JT400)

`src\test\library\jt400.py` usa **JT400** (IBM Toolbox for Java) desde Python (JPype) para ejecutar comandos CL y consultar DB2 for i, por ejemplo para
comprobar que un registro quedó en la tabla o preparar datos. Necesita Java, `pip install -r requirements-5250.txt`, `jt400.jar` (`[JT400] jar=`) y las
variables `AS400_USER` / `AS400_PASSWORD`:

```python
from src.test.library.jt400 import AS400Host
host = AS400Host("as400.empresa.com", jar=context.terminal_config["jt400_jar"])
ok, mensajes = host.comando("CHKOBJ OBJ(MILIB/MIARCH) OBJTYPE(*FILE)")
filas = host.consulta("SELECT COUNT(*) AS N FROM MILIB.MITABLA WHERE ESTADO = 'A'")
```

## Cómo se escribe una prueba nueva (igual que en WEB)

1. **Excel** (`src\test\resources\data\excel\Data.xlsx`): una hoja por flujo con `Ejecutar` (SI/NO), `url` y tus datos (usuario, opción, `mensaje_esperado`...).
2. **excelObjects.py**: nombre de la hoja y de las columnas.
3. **Page** (`src\test\pages`): clase con los pasos, usando `self.context.terminal`:

```python
terminal = self.context.terminal
terminal.conectar(url)                         # abre la sesión con la url del Excel
terminal.esperar_texto("Sign On")              # espera una pantalla (falla con la pantalla actual en el mensaje)
terminal.campo(6, 53, usuario, 10)             # escribe en un campo (borra antes) y lo resalta
terminal.escribir("1", 20, 7)                  # escribe en una posición
terminal.tecla("F3")                           # ENTER, TAB, BACKTAB, PAGEUP, PAGEDOWN, RESET, ERASEEOF, F1..F24
terminal.leer(24, 1, 80)                       # texto en pantalla;  terminal.contiene("CPF1107")
UTIL_TER.resaltar_texto(terminal, "CPF1107")   # resalta para la evidencia
generateWord.add_image_to_word(terminal)       # agrega la pantalla al Word y devuelve el nombre de la imagen
```

4. **Steps** (`features\steps`) y **feature** (`features\*.feature`) con `Scenario Outline`, `Examples` y la etiqueta `@hoja_<Hoja>`, como en WEB.

Ejecutar: `.\run-tests.ps1 -Framework TER_EMU -Tags Signon`, o con otro emulador sin editar el archivo: `$env:TER_EMU_EMULATOR='pcomm'`.

## Estructura

```
TER_EMU\
  terminal.properties        emulador, tiempos, ruta de s3270, sesión PCOMM, jt400.jar
  behave.ini  database.ini  requirements.txt  requirements-5250.txt  selftest.py
  src\test\
    features\                environment.py (hooks), *.feature y steps\
    pages\ y pages\Objects\  pages y constantes (excelObjects, terminalObjects, wordObjects)
    library\                 terminal.py (interfaz común), backends\ (fake, p5250, pcomm), screen_image.py,
                             util_ter.py, jt400.py, word_generate.py, utils.py, excel_reader.py, db_connection.py
    resources\               Data.xlsx, plantilla Word, plantillas HTML del reporte
```

## Diferencias con WEB que conviene conocer

- Si falla la conversión a PDF (no hay Word o pywin32) se muestra una advertencia y se conservan los Word; en WEB ese error detiene `after_all`.
- No se graba video. La plantilla Word usa «Emulador», «Sistema», «Usuario», «Escenario» y «Mensaje esperado» en lugar de «Navegador», «Nombre»...
- El hub QA Agentic Hub todavía trabaja solo con `WEB`; para usar TER_EMU desde el hub hay que adaptarlo (grabador y generación de flujos incluidos).
