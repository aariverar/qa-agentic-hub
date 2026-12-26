---
name: page-object-conventions
description: Convenciones de pages y objects del framework WEB (clases de página, constantes de locators, métodos pequeños y reutilizables). Úsala al proponer o modificar archivos de pages y Objects.
version: 1.0.0
---
# Convenciones de pages y objects

## Separación de responsabilidades
- **pages/** contiene la lógica de interacción con una pantalla (clases con métodos).
- **pages/Objects/** guarda los nombres de columnas y constantes que enlazan el Excel con las pages.
- **features/steps/** solo traduce Gherkin a llamadas de pages; no contiene selectores.

## Reglas
1. Una clase por pantalla o componente. Nombre en PascalCase o el estilo ya usado en el framework: **sigue el estilo existente**.
2. Métodos pequeños y con un propósito: `ingresar_usuario`, `confirmar`, `leer_mensaje_error`. Evita métodos que hacen todo el flujo.
3. Los selectores van como constantes al inicio de la clase, no repartidos en métodos ni en steps.
4. Los datos llegan como parámetros desde el Excel; nunca literales de la grabación en el código.
5. Reutiliza pages y métodos existentes; amplía una clase antes de crear una nueva para la misma pantalla.
6. Esperas explícitas basadas en condiciones de la página, no `sleep` fijos.
7. Las verificaciones devuelven valores (texto, estado) o lanzan una aserción con mensaje claro; no imprimen y siguen.
8. Respeta imports y estructura del paquete; no cambies bibliotecas compartidas.

## Qué no tocar
`library/` y `environment.py` quedan fuera: solo se tocan features, steps, pages, Objects y el Excel de datos.
