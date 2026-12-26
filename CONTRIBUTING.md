# Cómo contribuir

1. Crea una rama desde `main` (`feature/…` o `fix/…`) y abre un pull request; `main` no recibe commits directos.
2. Antes de abrirlo ejecuta `npm test` y `npm run build`. El CI hace lo mismo.
3. Añade pruebas solo para el comportamiento nuevo, preferiblemente en los archivos `*.test.js` existentes.
4. Si agregas una ruta a la API, define su regla en `server/permissions.js` (hay una prueba que lo exige).
5. Si cambias el comportamiento de un agente, actualiza su skill en `skills/` y el README.
6. No subas secretos, datos de clientes ni credenciales reales al framework (`framework-automation-als-main`); el repositorio es privado.

## Entorno de desarrollo

```powershell
npm ci
npm run setup     # crea .env, el entorno Python del framework y Chromium
npm run doctor    # diagnostica qué falta
npm run dev       # servidor (4310) + interfaz (5173)
```

Las pruebas que necesitan el framework se omiten solas si no está instalado.

## Estilo

- Mensajes y textos de interfaz en español; código y nombres técnicos como ya están en el repositorio.
- Comentarios solo donde aclaran algo que no es evidente.
