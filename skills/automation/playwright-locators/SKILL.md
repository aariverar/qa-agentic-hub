---
name: playwright-locators
description: Criterios para elegir selectores estables con Playwright (roles, etiquetas, texto, test-id) y evitar selectores frágiles. Úsala al convertir una grabación en objetos y pages.
version: 1.0.0
---
# Selectores estables con Playwright

Orden de preferencia:
1. **Rol accesible y nombre:** `get_by_role("button", name="Guardar")`.
2. **Etiqueta del campo:** `get_by_label("Monto")`.
3. **Texto visible estable:** `get_by_text(...)` solo si el texto no cambia por idioma o dato.
4. **Atributo de prueba:** `data-testid` o similar si la aplicación lo ofrece.
5. **CSS/XPath:** último recurso, lo más corto y semántico posible.

## Evita
- Selectores generados (`#root > div:nth-child(3)`), índices posicionales y clases de estilo.
- IDs autogenerados o que contienen números cambiantes.
- Esperas fijas: usa esperas por condición (visible, habilitado, red inactiva).

## Al convertir una grabación
1. Revisa cada selector grabado y reemplázalo por uno más estable cuando sea posible.
2. No copies valores sensibles ni literales: los datos vienen del Excel.
3. Agrupa los selectores en constantes de la page.
4. Si un elemento solo se alcanza con un selector frágil, indícalo en observaciones para que el equipo pida un `data-testid`.
5. No agregues verificaciones que la grabación no respalde: pregunta el resultado esperado.
6. Considera iframes, nuevas pestañas y diálogos: la grabación los marca y deben manejarse explícitamente.
