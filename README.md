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

## Instalador para equipos sin nada instalado (Windows)

`npm run package` genera `build\out\TSOFT-QA-Agentic-Hub-Setup-<versión>.exe` (unos 450 MB). Trae **todo incluido**: Node.js, Python 3.12
con las librerías del framework, Chromium de Playwright, la interfaz compilada, el servidor minificado, las skills y una copia inicial del
framework. En el equipo de destino no hace falta instalar nada ni tener permisos de administrador (se instala para el usuario).

- **Construir** (en tu equipo de desarrollo, con internet): `npm ci` y `npm run package`. La primera vez descarga Python, Chromium e
  Inno Setup (queda en `build\`); después solo rehace lo que cambió. `--rebuild-runtime` vuelve a preparar Python y Chromium.
- **Verificar sin el entorno de desarrollo:** `npm run package:verify [carpeta]` arranca el hub con un entorno limpio (sin Node, Python,
  Git ni variables) y comprueba interfaz, API, Python, Chromium, framework y Behave.
- **Instalar y usar:** ejecutar el instalador y abrir «TSOFT QA Agentic Hub» del menú Inicio. El navegador se abre ya con sesión de
  administrador local (código en `#acceso=`, que se borra de la dirección). Para que respondan los agentes hace falta Copilot: en
  «Configuración TSOFT QA Agentic Hub» se pega `COPILOT_GITHUB_TOKEN` (token de una cuenta con Copilot) y se reinicia.
- **Actualizar:** ejecutar el instalador nuevo encima. Cierra el hub si está abierto y conserva todo lo de la persona: `config.env`, proyectos,
  auditoría y el framework. Del framework solo llegan los archivos nuevos de cada versión; nunca se pisa ni se restituye lo que la persona
  editó o borró (`seed.json` lo registra).
- **Datos:** `%LOCALAPPDATA%\Oficina3D` (`framework\`, `config.env`, `access-code.txt`). No se borran al desinstalar.
- **Límites:** solo Windows 10/11 de 64 bits; necesita internet (Copilot y los perfiles de los agentes); las evidencias en Word pueden
  necesitar Microsoft Word; el servidor está minificado, no cifrado (dificulta leerlo, no lo hace imposible); el instalador no está
  firmado, así que Windows SmartScreen mostrará un aviso hasta que se firme con un certificado.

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
