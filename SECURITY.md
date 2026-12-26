# Seguridad

El hub maneja credenciales de GitHub Copilot, proyectos y evidencias de QA, y ejecuta Python y navegadores en el equipo local.

## Reportar un problema

No abras un issue público. Escribe al responsable del repositorio (ver `CODEOWNERS`) con los pasos para reproducirlo.

## Reglas del proyecto

- El servidor escucha solo en `127.0.0.1` y exige el código de acceso (`QA_HUB_ACCESS_CODE`) o una sesión válida.
- Nunca subas `.env`, el código de acceso, `auth.json` ni la carpeta de datos del hub. El framework va en el repo, que debe ser privado.
- Toda ruta de la API necesita una regla en `server/permissions.js`; sin regla se deniega.
- Si un secreto llegó a un commit, cámbialo (rota el código o el token) antes de limpiar el historial.
