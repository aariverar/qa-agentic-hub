---
name: framework-boundaries
description: Límites de lo que Automation Engineer puede proponer (solo features, steps, pages, Objects y Excel de datos) y reglas de seguridad de los cambios. Aplícala siempre antes de proponer archivos.
version: 1.0.0
---
# Límites del framework de automatización

## Permitido proponer
- `features/*.feature`
- `features/steps/*.py`
- `pages/*.py` y `pages/Objects/*.py`
- Hojas, columnas y filas del Excel de datos (con aprobación por operación)

## Prohibido
- `environment.py` (hooks globales) y todo lo de `library/`.
- Configuración (`behave.ini`, `requirements.txt`, `database.ini`, `browser.properties`) y reportes o evidencias.
- Cualquier ruta fuera del framework (`..`), enlaces o archivos ocultos.
Si la solución exige tocar algo prohibido, **no lo propongas**: explica qué hace falta y por qué, para que una persona decida.

## Reglas de cambio
1. Cada cambio se aprueba por separado; una propuesta no puede asumir que otra se aplicó.
2. Las eliminaciones solo se proponen en revisión del framework o depuración, con su impacto declarado.
3. Se preserva una copia de seguridad del original antes de aplicar.
4. Una propuesta nueva reemplaza a la anterior; lo ya aplicado no se revierte.
5. Máximo 10 archivos por propuesta; si hace falta más, divide el trabajo.
6. Sin credenciales, datos reales ni secretos en ningún archivo.
7. Cada archivo debe pasar la validación de sintaxis; no propongas código a medio terminar.

## Siempre
Declara qué quedó pendiente (grabar, aclarar, reparar) en lugar de afirmar que el flujo está listo: solo una ejecución real lo demuestra.
