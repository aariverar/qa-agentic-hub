# Pruebas de pantalla negra: TER_EMU (terminal 5250 / AS400)

TER_EMU es el cuarto framework del proyecto. Funciona igual que WEB (Behave, Excel con una hoja por flujo, pages, steps, evidencias en Word y PDF y
reporte HTML) pero, en lugar de abrir una URL en un navegador, **se conecta a un host IBM i (AS400)** con un emulador de terminal y maneja la pantalla.

## Qué hace

- Abre la sesión con la **url de inicio de la aplicación** que se escribe en el Excel (`tn5250://host:23`).
- Escribe en campos, pulsa teclas de función (F1 a F24), Enter y Tab, espera textos y comprueba resultados en pantalla.
- Guarda como evidencia una **imagen de la pantalla negra** de cada paso, con lo importante resaltado.
- Puede validar por detrás de la pantalla con **JT400** (comandos CL y consultas DB2 for i).

## Qué trae

- Un **host simulado** para probar todo sin conexión (`emulator=fake`), con tres escenarios de ejemplo.
- Tres emuladores intercambiables desde `terminal.properties`: simulado, IBM Personal Communications (COM) y p5250.
- Ningún cambio en los pages al cambiar de emulador: todos cumplen la misma interfaz (`library\terminal.py`).

## Cuidados

- Las claves no se escriben en el Excel: se usa `%ENV:NOMBRE%` y la variable de entorno.
- Los emuladores reales no se probaron contra un host en esta entrega; la primera ejecución debe hacerse con una pantalla sencilla.
- Las evidencias pueden mostrar datos sensibles de las pantallas: compártelas solo con personas autorizadas.

Para empezar, lee `TER_EMU\README.md`.
