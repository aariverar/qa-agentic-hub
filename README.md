# TSOFT - QA Agentic Hub

Hub de agentes de QA (QA Analyst, Test Designer, Automation Engineer, Test Executor, Defect Analyst, QA Intelligence y
AI Quality Manager) con oficina 3D, contratos entre agentes, trazabilidad, auditoría y roles. Cada persona lo ejecuta en
su propio equipo: el servidor escucha solo en `127.0.0.1` y los datos se guardan en local.

## Empezar en 10 minutos (Windows)

**Requisitos:** Node.js 20+, Git, Python 3.10+ (para el framework) y una cuenta de GitHub con Copilot.

```powershell
git clone <url-del-repositorio> hub
cd hub
npm ci
npm run setup      # crea .env con tu código de acceso, WEB\.venv del framework y Chromium
npm run dev        # servidor en :4310 e interfaz en http://127.0.0.1:5173
```

1. Abre <http://127.0.0.1:5173>.
2. En el espacio de un agente pega el **código de acceso** (`QA_HUB_ACCESS_CODE` de tu `.env`) y conecta Copilot.
   Con ese código entras como administrador de tu equipo.
3. Si algo falla, ejecuta `npm run doctor`: lista qué falta y cómo arreglarlo.

## El framework de automatización

El framework Behave/Playwright (`framework-automation-als-main`) **va incluido en este repositorio** (sin `.venv`,
reportes ni evidencias). Por eso el repositorio debe mantenerse **privado**: contiene nombres de servidores y bases de
datos de la empresa. `npm run setup` prepara su `WEB\.venv`. Si prefieres otra copia, define `QA_HUB_FRAMEWORK_DIR` en `.env`.

## Configuración (`.env`)

Copia de `.env.example`; `npm run setup` la crea por ti. No se sube al repositorio.

| Variable | Para qué |
| --- | --- |
| `QA_HUB_ACCESS_CODE` | Código de acceso del propietario. Vacío = uno nuevo en cada arranque. |
| `QA_HUB_FRAMEWORK_DIR` | Carpeta del framework (ruta absoluta o relativa al hub). |
| `QA_HUB_DATA_DIR` | Dónde se guardan proyectos, actividad y auditoría (por defecto `%LOCALAPPDATA%\Oficina3D`). |
| `QA_HUB_PORT` | Puerto del servidor (4310 por defecto). |
| `QA_HUB_GITHUB_CLIENT_ID` | Client ID de una OAuth App para que otras personas inicien sesión con GitHub. |
| `QA_HUB_SKILLS`, `QA_HUB_SKILLS_SOURCE`, `QA_HUB_SKILLS_REF` | Control de las skills de cada agente. |

## Varios administradores

Cada administrador ejecuta **su propia instancia** con sus propios datos; no hay base de datos compartida. Para dar acceso a
otras personas dentro de una instancia usa la vista **Equipo** (roles, GitHub, usuarios simulados). Los perfiles y skills de
los agentes se leen de los repositorios `aariverar/agente-*` (públicos).

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor y interfaz en modo desarrollo. |
| `npm run setup` | Prepara `.env`, el entorno Python del framework y Chromium (`--skip-framework` lo omite). |
| `npm run doctor` | Diagnostica el entorno. |
| `npm test` | Pruebas (las que requieren el framework se omiten si no está). |
| `npm run build` | Compila la interfaz. |

## Más documentación

- [Referencia completa](./docs/REFERENCIA.md): agentes, vistas, grabador, Gherkin, roles, auditoría y estructura del código.
- [Cómo contribuir](./CONTRIBUTING.md) y [seguridad](./SECURITY.md).
- Solo se da soporte a **Windows**: el framework usa Word y `pywin32`, y las rutas de WEB\.venv son las de Windows.
