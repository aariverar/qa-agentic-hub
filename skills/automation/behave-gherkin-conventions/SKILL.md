---
name: behave-gherkin-conventions
description: Convenciones para escribir features Behave en Gherkin legible por negocio (Scenario Outline con Examples ligados al Excel, tags, pasos reutilizables, estilo humano). Úsala al proponer o modificar archivos .feature.
version: 1.1.0
---
# Convenciones de Gherkin para Behave

## Estructura
- Un `.feature` por flujo de negocio, en `features/`. Nombre en minúsculas, sin espacios, reutilizando el vocabulario existente.
- Los flujos guiados por datos usan **Scenario Outline** con tabla `Examples`. Cada fila de Examples corresponde a una fila del Excel de datos; el feature debe **declarar la hoja** que usa.
- Tags: un tag por escenario o feature para poder ejecutarlo por etiqueta (por ejemplo `@Login`).

## Estilo: que lo entienda una persona de negocio
El feature es documentación viva; lo deben poder leer y validar QA funcional y negocio sin conocer la interfaz.
1. **Intención y resultado, no mecánica.** Nada de selectores, ids, CSS/XPath, «paso 3», «flujo grabado» ni nombres técnicos en un paso.
2. **Un paso = una acción con sentido.** Agrupa interacciones consecutivas de interfaz: «Usuario completa los datos del registro» en vez de un paso por campo.
3. **Given** = estado o precondición; **When** = lo que hace la persona; **Then** = resultado observable para el negocio (mensaje, pantalla o dato). `And`/`But` solo para continuar.
4. **Títulos con significado.** Feature = capacidad de negocio («Registro de usuarios»). Scenario = situación y resultado («Un usuario nuevo se registra correctamente»). Sin «Test», numeraciones ni nombres de archivo.
5. **Pasos cortos** (menos de ~12 palabras), en presente, con el vocabulario de los features existentes. Si un paso existente dice lo mismo, se reutiliza palabra por palabra.
6. **Datos fuera del texto.** Los valores viven en el Excel; `"<datos>"` acompaña solo al primer Given, según la convención del framework.
7. **El Then verifica de verdad.** No escribas una verificación que el código no comprueba.

| Evita (suena a máquina) | Prefiere |
|---|---|
| `Usuario ejecuta el paso 3 del flujo flujo_tienda: hace clic en #btn > span` | `Usuario hace clic en el botón "Buscar"` |
| `Se verifica la pagina final del flujo flujo_tienda` | `Se muestra la página de resultados` |
| `Feature: Flujo grabado flujo_tienda` | `Feature: Búsqueda de productos` |

## Reglas
1. **Reutiliza steps existentes** antes de crear nuevos; compara redacción con los steps vigentes del framework.
2. Un Scenario Outline no debe contener datos reales ni credenciales; los valores vienen del Excel.
3. Cada flujo **nuevo** va en su propio `.feature`, sin modificar flujos existentes, salvo que se pida explícitamente.
4. No dejes pasos sin definir ni ambiguos: cada step del feature debe tener su implementación en `features/steps` y su texto no debe coincidir con otro patrón existente.
5. Incluye la verificación del resultado esperado como un paso `Entonces`; un flujo sin verificación no prueba nada.
6. Mantén el orden Dado / Cuando / Entonces y evita pasos que dependan del resultado de otro escenario.

## Antes de entregar
- Los Examples coinciden con las columnas del Excel.
- Los nombres de escenario son únicos dentro del feature.
- Releé el feature en voz alta: si suena a lista de clics o a código, reescríbelo.
- No se modificó `environment.py` ni archivos de `library`.
