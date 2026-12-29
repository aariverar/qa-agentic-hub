# TSOFT - QA Agentic Hub — referencia completa

> Empieza por el [README](../README.md). Este documento detalla cada agente, vista y módulo.

## Mapa Hub y arquitectura

En **Mapa Hub**, dentro de la navegación principal, se muestra un
diagrama interactivo generado localmente con [Archify](https://github.com/tt-a1i/archify)
3.4.0: puedes acercarlo, seleccionar componentes y abrirlo en otra pestaña.
La navegación también está disponible en móvil. Cambiar de vista no desmonta
los espacios de los agentes ni cancela sus consultas.

El diagrama es documentación para revisión, no telemetría ni una garantía de
funcionamiento. Distingue la integración WEB de API/MOBILE y los perfiles
visuales de las funciones conectadas; no atribuye ahorros o cobertura sin medir.
Su HTML es autónomo: no requiere peticiones externas para visualizarlo y
conserva los avisos y licencias incluidos por Archify.

- Fuente editable: [`arquitectura-framework.archify`](../arquitectura-framework.archify)
  (JSON conforme al esquema de arquitectura de Archify).
- Entregable: [`public/arquitectura-proyecto.html`](../public/arquitectura-proyecto.html),
  servido también en `/arquitectura-proyecto.html`.

Para regenerarlo, descarga el código oficial de Archify 3.4.0 fuera del proyecto
y usa Node.js 18 o posterior. Desde la raíz de este proyecto, reemplaza
`C:\herramientas\archify` por la ubicación del checkout:

```powershell
node C:\herramientas\archify\archify\bin\archify.mjs validate architecture .\arquitectura-framework.archify --with-layout
node C:\herramientas\archify\archify\bin\archify.mjs render architecture .\arquitectura-framework.archify .\public\arquitectura-proyecto.html
node C:\herramientas\archify\archify\bin\archify.mjs check .\public\arquitectura-proyecto.html
```

El generador utilizado es Node.js, no una biblioteca Python. No necesita
agregarse a las dependencias de la aplicación. La generación no envía el
proyecto a un servicio de Archify; el diagrama no contiene documentos ni
credenciales del usuario.

## Barra de progreso del agente

Mientras un agente trabaja, el perfil muestra una barra de 0 % a 100 % con la
etapa actual y el tiempo transcurrido, en QA Analyst, Test Designer, Automation
Engineer (propuesta, revisión del framework y prueba de flujo), Test Executor y
QA Intelligence. El servidor informa etapas reales (por ejemplo: recuperar
fragmentos, consultar a Copilot, generar el Excel, validar archivos o, en la
ejecución, los casos completados de los seleccionados). Como la respuesta de
Copilot no informa su avance interno, dentro de cada etapa la barra avanza con
suavidad sin pasar de 97 %: es un avance estimado, no una medición exacta. Llega a
100 % solo cuando termina la tarea. El navegador envía un identificador en la
cabecera `X-Progress-Id` y consulta `GET /api/progress/:id` cada segundo; el
servidor conserva ese estado en memoria unos minutos. Reinicia `npm run dev`
después de actualizar para que el servidor exponga esa ruta.

## Estado visual de los agentes

En **IA AGENTES QA**, el punto de cada agente indica su estado: verde intermitente si
está activo (conectado), azul intermitente mientras trabaja y gris si no tiene
conexión. Una leyenda bajo la lista lo recuerda. Con la preferencia del sistema de
reducir movimiento, los puntos conservan su color sin parpadear. AI Quality Manager y
Defect Analyst aparecen en gris porque todavía no tienen interacción conectada.

## Confirmaciones

Las acciones que modifican datos o archivos (ejecutar, eliminar, aprobar cambios,
descartar una grabación, etc.) piden confirmación con un cuadro propio de la
aplicación, con el mismo estilo que el resto de la interfaz, en lugar del
cuadro nativo del navegador. Muestra el título, el detalle y el efecto de la
acción; las acciones destructivas (rojo) empiezan con el foco en **Cancelar**.
Se cierra con **Cancelar**, `Esc` o un clic fuera del cuadro.

## QA Analyst

El avatar de QA Analyst permite guardar documentos en la computadora, buscar
fragmentos por palabras y solicitar un análisis a Copilot. La respuesta se
presenta en la aplicación y se genera un Excel con cuatro hojas:
Requerimientos, Riesgos, Vacíos y Contradicciones y Criterios Propuestos.
Solo las cabeceras tienen fondo negro y letras blancas en negrita. Si no hay
datos para una hoja, se conserva su cabecera. La búsqueda es léxica, no una
búsqueda vectorial.

**Cobertura total.** La cantidad de filas no tiene tope ni cuota y no se descarta
evidencia: **todo** el texto de los documentos seleccionados se analiza, sin
límite de caracteres. Si no cabe en una llamada, se divide en bloques
consecutivos (~60 000 caracteres, ver `server/batching.js`); cada bloque se
procesa con el mismo detalle, se reintenta una vez ante fallos, y las filas se
unen sin duplicados ni identificadores repetidos. QA Analyst cierra con una
revisión transversal (resumen global y contradicciones entre bloques) y Test
Designer con una garantía de cobertura: todo requerimiento de QA Analyst debe
aparecer en algún caso o en la trazabilidad; si falta, se generan sus casos en
grupos y, si aún faltan, la respuesta lo indica. Esto prioriza la completitud
sobre el tiempo: documentos grandes pueden tardar varios minutos (la barra de
avance muestra el bloque en curso). Las reglas de cobertura están en
`server/coverageRules.js`. Una consulta específica produce filas más específicas.

1. Instala las dependencias con `npm install`.
2. Instala o ejecuta [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli)
   e inicia sesión con una cuenta que tenga acceso a Copilot. El SDK utiliza
   esa autenticación. No pegues credenciales ni códigos de acceso en el chat.
3. En una terminal, ejecuta `npm run dev`. Abre la dirección de Vite mostrada
   en la terminal, normalmente `http://127.0.0.1:5173`.
4. Selecciona QA Analyst en la oficina. En su perfil, introduce el código de
   acceso que imprime el servidor local al iniciarse. El código cambia cada
   vez que se reinicia el servidor.
5. Escribe una pregunta y abre **Documentos** para cargar y seleccionar las
   fuentes. Confirma la autorización antes de enviarla.

Los archivos se conservan en la biblioteca local compartida, no en la caché
del navegador. Puedes usar **Eliminar** junto a un documento y confirmar la
acción para borrar la copia de la biblioteca y su texto indexado para ambos
agentes. Esto no borra el archivo original, los análisis o informes existentes
ni la información que ya se haya enviado a Copilot; tampoco cancela consultas
que ya estén en curso.

## Test Designer

Test Designer utiliza la misma biblioteca local y el mismo código de acceso de
QA Analyst. Selecciona documentos, una versión aprobada de QA Analyst del
proyecto activo, o ambos; escribe la solicitud y confirma la autorización.
Puedes revisar la entrega seleccionada. El servidor comprueba el proyecto y la
aprobación y recupera la versión guardada, sin aceptar una entrega enviada por
el navegador. Las consultas con solo documentos funcionan sin proyecto.

La entrega incluye las cuatro tablas de QA Analyst. La
respuesta se muestra en pantalla y se genera un Excel con una hoja
`Casos de Prueba` y las 12 columnas del formato obligatorio del perfil (CDP,
Módulo, Nombre, Descripción, Perfil / Rol, Transacción, Tipo, Datos de
Entrada/Precondiciones, Pasos, Resultado Esperado, Prioridad y Complejidad), con
cabeceras negras y letras blancas en negrita, filtros, encabezado fijo y texto
ajustado. La estructura se lee del perfil en cada consulta: las columnas son la
tabla markdown de la sección «FORMATO…» y el nombre de la hoja sale de la frase
`hoja denominada "…"`. Si cambias esa tabla en el perfil, el Excel la sigue sin
tocar el código; si no se puede leer, se usa el formato predeterminado y la
respuesta lo indica. La entrega de QA es un análisis generado,
no una fuente documental primaria. El perfil se obtiene de la rama `main` del
repositorio `aariverar/agente-test-designer` al realizar la consulta.

### Red de agentes: QA Analyst → Test Designer

- **Encadenado automático:** en QA Analyst, con un proyecto activo, la casilla «Encadenar con Test Designer» (activa
  por defecto) hace que, al terminar el análisis, Test Designer arranque solo con esa entrega y los mismos documentos.
  Antes había que aprobar la entrega, ir a Indicadores y elegirla a mano; sin proyecto no hay entrega que transferir.
- **Gobierno intacto:** el diseño encadenado queda marcado como basado en una entrega *pendiente*. El servidor no deja
  aprobar el diseño antes que su fuente, y Automation Engineer solo consume diseños aprobados.
- **El diseñador usa el análisis de verdad:** con entrega, el prompt la trata como insumo principal (un caso por requerimiento,
  citando su identificador; criterios como base del resultado esperado; vacíos como casos «por confirmar»; ambigüedades
  reportadas al analista). El servidor además exige casos para cada requerimiento **y cada riesgo de impacto alto**, con un
  pase de completado si faltan, y la respuesta muestra la cobertura «N de M requerimientos».
- También puedes elegir manualmente una entrega pendiente en Test Designer.

## QA Intelligence

Su perfil incluye un chat de texto con Copilot para preguntas generales y de
calidad. Comparte el código de acceso de los otros agentes. Tras autorizar el
envío, cada consulta incluye el mensaje actual y hasta los 10 mensajes
anteriores; el historial completo visible permanece solo en la página y se
borra al recargar, cerrar la sesión, cambiar de proyecto o elegir **Nuevo chat**. No accede a los
documentos de la biblioteca ni ejecuta herramientas o cambios en archivos.

Automation Engineer y Test Executor también tienen una integración inicial
con el framework WEB, descrita a continuación. Los demás perfiles muestran
sus responsabilidades, pero todavía no tienen interacción conectada.

## Automation Engineer y Test Executor: WEB

La aplicación utiliza el framework indicado en `QA_HUB_FRAMEWORK_DIR` (por defecto la carpeta
`framework-automation-als-main` junto al servidor del proyecto; va incluido en este repositorio, sin `.venv`).
`npm run setup` crea `WEB\.venv`, instala sus requirements y Chromium de Playwright, y `npm run doctor` indica
qué falta. El framework puede necesitar Word, `pywin32`, FFmpeg y acceso al ambiente configurado.

1. Selecciona un proyecto. **Automation Engineer** necesita un diseño aprobado
   de Test Designer, una grabación revisada o ambos. Las ejecuciones antiguas
   que no tienen un diseño estructurado guardado requieren una versión nueva.
   **Test Executor no requiere un diseño aprobado** para ejecutar casos existentes.
2. Para grabar, introduce una URL HTTP o HTTPS en **Grabación de navegación
   WEB**, inicia la grabación y realiza el flujo en la ventana Chromium
   independiente. Es una sesión nueva, sin tus cookies habituales. Las acciones
   pueden modificar datos reales: usa solo un ambiente autorizado y datos
   ficticios. No ingreses contraseñas, tokens ni otros datos sensibles. Se
   intentan proteger campos sensibles, pero la detección no es infalible.
   Se registran navegación, clics compatibles, texto, selecciones, casillas y
   Enter, con selectores candidatos y contexto de ventana o marco. No se
   registran capturas, archivos subidos ni resultados esperados; algunas
   interacciones de controles personalizados pueden omitirse. Las URL se
   guardan sin parámetros ni fragmentos, aunque la ruta todavía podría contener
   datos sensibles. La sesión de grabación se cierra tras 15 minutos.
   Hay un límite de 200 pasos, 500 caracteres por selector y 1 000 por dato;
   se muestra un aviso si se alcanza un límite.

   Pulsa **Detener y revisar**, edita o elimina los pasos y confirma que no
   contienen información sensible. Puedes describir resultados esperados y otras
   condiciones en **Información adicional**. La grabación original permanece
   en memoria local hasta descartarla, iniciar otra, cumplirse una hora o
   reiniciar el servidor; editar la revisión no borra esa copia en memoria.
   Si recargas la interfaz y vuelves al mismo proyecto antes de que caduque,
   puedes recuperar el estado original, no las ediciones aún no enviadas.
   **Descartar grabación** la elimina de la sesión, sin revertir las acciones
   realizadas en la aplicación visitada. Solo la versión revisada se incluye
   en la solicitud al agente y únicamente tras la autorización de envío.
3. En **Automation Engineer**, si tienes un diseño aprobado puedes elegirlo
   y seleccionar opcionalmente un ID de caso. El agente lee features, steps, pages, objetos y
   bibliotecas WEB, y obtiene los nombres de hojas y columnas del Excel
   `Data.xlsx`. Autoriza el envío de ese contexto, el diseño y la grabación
   revisada a Copilot solo si no contienen información sensible. Las filas existentes del Excel no se
   envían. No se pide un resultado esperado: si lo necesitas, indícalo en
   **Información adicional**. Si no se indica, el agente genera
   el flujo con verificaciones básicas inferidas solo de lo grabado (página o URL
   observada y elementos con selector observado). Comprueban que el recorrido
   funciona, no el resultado de negocio. Para grabaciones,
   el agente primero planifica el Excel y después propone Gherkin, steps y
   componentes a partir de ese plan. Se muestran primero las operaciones Excel,
   luego features, steps y demás archivos. No se aplica nada automáticamente.
   **Regla de grabaciones:** cada grabación revisada genera siempre un flujo
   nuevo e independiente: un `.feature` con su Scenario Outline, una hoja nueva
   del Excel, un archivo de steps y una page nuevos, y constantes nuevas añadidas
   a `excelObjects.py`, sin tocar los flujos existentes y con textos de step
   únicos para evitar definiciones ambiguas. Se reutilizan las bibliotecas y el
   patrón existentes. Si el agente falla, devuelve una propuesta sin un
   `.feature` nuevo, con incoherencias detectadas por la comparación estática,
   con errores de sintaxis o que no se puede preparar, Automation Engineer genera
   directamente ese flujo a partir de los pasos grabados (cada paso grabado es un
   paso del escenario, los datos se leen de la fila del Excel y la fila nace con
   `Ejecutar="NO"`; la verificación final comprueba la URL observada).
   Los valores sensibles quedan como `[COMPLETAR]` en el Excel.
   Si la propuesta solo contiene Excel o una comparación estática encuentra
   posibles discrepancias en features propuestos, se solicita como máximo una
   revisión adicional. Si además los steps propuestos siguen sin ningún
   escenario Gherkin, se hace un último intento centrado en crear el `.feature`
   (si falla, se conserva la propuesta anterior). Si aun así falta, se muestra
   **Generar el .feature faltante**, que pide solo ese escenario conservando los
   cambios ya aplicados; no garantiza que el agente genere todos los archivos.
   Se comparan estáticamente los ejemplos de los features propuestos con hojas
   e índices existentes o previstos y con decoradores Behave existentes o
   propuestos. También se revisan llamadas reconocibles de steps a clases y
   métodos de pages, y constantes de `excelObjects` usadas para leer hojas y
   columnas. Se comprueba también la relación inversa: qué escenarios usan las
   definiciones de los steps propuestos (o de los existentes si no se proponen
   steps). **Escenarios asociados a los steps** identifica el feature y escenario
   existente o propuesto; si no se encuentra ninguno, se advierte que falta Gherkin
   y la revisión adicional pide crearlo o explicar el contexto faltante.
   No se exige crear otro feature si ya hay un escenario reutilizable.
   No se importan ni ejecutan los archivos examinados. Patrones
   dinámicos, tipos personalizados y otras construcciones pueden no analizarse;
   los avisos no sustituyen al dry-run de Test Executor. La comparación no
   verifica valores Excel, todas las referencias indirectas, selectores ni
   comportamiento. Las propuestas se evalúan conjuntamente: hasta que todas
   se aprueben, lo instalado puede estar incompleto.
   Si el agente solicita aclaraciones, puedes introducirlas en
   **Información adicional** y generar otra propuesta, sin incluir secretos.
   **Cómo avanzar hacia la ejecución** distingue reparaciones, aclaraciones y
   tramos que requieren volver a grabar. El agente debe proponer las reparaciones
   sustentadas y explicar paso, motivo, acciones faltantes y resultado por confirmar,
   en lugar de limitarse a listar errores. Una referencia reparable no exige por
   sí sola regrabar. **Preparar nueva grabación** lleva al grabador y copia la guía
   a Información adicional (pide confirmación si reemplaza texto); no inicia el
   navegador ni aplica cambios. La guía queda visible mientras grabas y es temporal.
   Cada nueva grabación reemplaza la anterior, no las fusiona: parte de un estado
   conocido e incluye cómo llegar al tramo faltante. Revisa los pasos y confirma
   por escrito el resultado esperado; el grabador no captura esa verificación.
   Después autoriza el envío y genera otra propuesta. Un plan sin pendientes no
   garantiza que el flujo funcione: aprueba los componentes y usa **Probar flujo**.

   **Probar flujo** aparece bajo los cambios propuestos. Se habilita cuando todos
   los cambios de la propuesta están aprobados y aplicados, y tras marcar la
   autorización. Ejecuta con Test Executor, una sola vez, todos los casos de
   `Examples` de los escenarios del flujo (los `.feature` propuestos o los
   escenarios que usan los steps modificados) y muestra la consola en vivo. Las filas
   con `Ejecutar=NO` se habilitan solo en memoria; el Excel no cambia. Es una
   ejecución real que puede modificar datos y reemplazar archivos de evidencia
   del framework (se avisa antes de ejecutar). El veredicto se calcula con el
   resumen de Behave, no solo con el código de salida: **Flujo verificado** exige
   código 0 y que pasen exactamente los casos probados, sin fallidos, omitidos ni
   pasos sin definición. Si falla, **Preparar solicitud de reparación al agente**
   copia al chat de revisión la salida final (revísala: puede contener datos
   sensibles) para proponer reparaciones aprobables, y puedes volver a probar.
   Una prueba aprobada solo demuestra lo que el escenario verifica: con
   verificaciones inferidas no prueba el resultado de negocio, ni cobertura.
   Se bloquea si falta el `.feature`, si el escenario no declara su hoja o si
   ninguna fila de `Examples` corresponde al Excel; en ese caso se indica el motivo.
   Los pasos grabados y los detalles de validación pueden desplegarse para
   revisarlos; los errores permanecen visibles. El perfil muestra qué archivos
   se consultaron y la propuesta. La grabación
   es evidencia de interacciones, no una prueba ejecutada ni una validación de
   resultados; los selectores también necesitan revisión. El resumen agrupa los
   cambios de esta propuesta en feature, steps, pages, Objects y Excel y muestra
   su estado de aprobación. Una categoría sin cambios puede reutilizarse o estar
   pendiente: el resumen no acredita que el flujo esté completo ni funcione.

   **Revisar Incosistencias de Framework** solicita autorización independiente
   para enviar a Copilot los features, steps, pages y bibliotecas de `src\test`,
   `requirements.txt`, `behave.ini` y las cabeceras del Excel. Revisa antes que
   no contengan información sensible. No se envían filas Excel, `database.ini`,
   `browser.properties`, informes ni evidencias. La revisión no ejecuta pruebas
   ni garantiza detectar todos los problemas.
   Incluye un diagnóstico estático de correspondencias para orientar al agente;
   muestra también la comparación del conjunto de archivos propuestos y existentes.
   Si no se puede realizar, se muestra el error en lugar de afirmar que está validado.

   En **Chat de revisión** puedes pedir cambios específicos y continuar la
   conversación. Cada solicitud envía el contexto WEB actualizado, tu mensaje
   y hasta 10 mensajes anteriores, siempre con esa autorización; no incluye el
   contenido de propuestas aún no aplicadas. No escribas información sensible.
   El chat se mantiene solo en la interfaz y se borra al recargar, desconectar,
   cambiar de proyecto o limpiarlo. Una nueva revisión reemplaza la propuesta
   visible, pero no revierte los cambios aprobados. Si hay cambios pendientes,
   se solicita confirmación antes de reemplazarla; si falla la solicitud, se
   conservan la propuesta y el texto para reintentar.

   El agente puede proponer reparaciones y, si no puede repararse un componente,
   eliminar archivos individuales de features, steps o pages, detallando su
   impacto. Cada acción requiere confirmación separada y se guarda una copia
   local. No se eliminan bibliotecas, configuración, carpetas ni datos Excel.
   **Alcance de Automation Engineer:** solo puede crear o modificar features,
   steps, pages, Objects y el Excel. `environment.py` y los archivos de
   `library` son de consulta: el servidor rechaza cualquier propuesta que los
   modifique o elimine, tanto al preparar como al aplicar, aunque el agente la
   solicite.
   Si cambia cualquier archivo revisado o el Excel antes de aprobar, genera
   otra revisión. Las propuestas caducan tras una hora o al reiniciar.
4. Revisa el motivo y el comparativo completo de cada archivo, y las hojas,
   columnas o filas propuestas para el Excel. Se aprueba por separado la
   creación de cada hoja (con su columna inicial `Ejecutar`), cada columna
   adicional y cada conjunto de filas. Las operaciones del Excel deben
   aprobarse en el orden indicado. Cada botón **Aprobar y aplicar este cambio**
   modifica o crea solo lo indicado, tras otra confirmación; no aplica los demás
   cambios ni ejecuta pruebas. Los cambios relacionados pueden quedar incompletos hasta
   que se aprueben todos. Las filas se agregan como texto, con `Ejecutar=NO`;
   comprueba personalmente que sean ficticias y apropiadas. Test Executor puede
   habilitar temporalmente en memoria las filas seleccionadas de escenarios
   compatibles, sin modificar el Excel. Si un archivo
   existente se modifica, se guarda una copia original en `WEB\propuestas`.
   Estas copias pueden contener datos sensibles. Si el archivo cambió desde el
   análisis, genera otra propuesta. No edites simultáneamente los mismos
   archivos desde otra aplicación durante la escritura. La propuesta vive en
   memoria hasta una hora o hasta reiniciar el servidor; las copias sí
   permanecen en disco.

   Los archivos `.py` se validan con el parser Python y los `.feature` con
   Behave del entorno `WEB\.venv`; si falta el entorno o la validación falla,
   no se pueden aplicar. El Excel comprueba su estructura y ensaya en memoria
   las operaciones antes de proponerlas; si encuentra una estructura no
   compatible, informa el error sin modificarlo. Estas comprobaciones no prueban
   selectores, correspondencia entre pasos, comportamiento ni cobertura. El
   agente puede indicar que faltan datos en vez de proponer código. También
   puedes descargar los borradores de texto; cuando se utilizó un diseño
   aprobado también puedes guardarlos explícitamente en `WEB\propuestas`, fuera
   de las suites ejecutables.
5. En **Test Executor**, selecciona uno o varios `Scenario Outline` y, para
   cada uno, los casos de su hoja Excel. También puedes relacionar un diseño
   aprobado; esta asociación es manual y no acredita cobertura. Si una fila
   aún no está en `Examples`, prepara y revisa la propuesta y aprueba cada
   feature por separado. Tras aplicarla, actualiza y vuelve a seleccionar los
   casos. Si eliges una fila con `Ejecutar=NO`, se habilita solo en memoria
   durante esa ejecución; no se modifica el Excel. Esta selección está
   integrada con los pasos y hojas existentes de Login y Registro. Otros
   escenarios pueden declarar su hoja con `@hoja_NombreHoja`, usando letras
   ASCII, números o guion bajo (máximo 31 caracteres), y un único campo `datos`
   en `Examples` con el índice de la fila. Deben implementar los steps y usar
   `excel_reader.data("Data.xlsx", "NombreHoja")` antes de interactuar con la
   aplicación dentro del escenario,
   accediendo a la fila `int(datos)-1`, no leyendo datos al importar módulos.
   La etiqueta es una declaración, no comprueba que los steps existan ni
   verifica selectores o resultados. Antes de ejecutar un escenario declarado,
   Behave comprueba en modo `dry-run` que sus pasos tengan definiciones; esta
   comprobación importa los módulos de steps y puede ejecutar código a nivel
   de módulo, aunque no ejecuta hooks ni pasos. Durante la ejecución se comprueba que
   el lector del framework acceda a la hoja declarada y la fila seleccionada;
   se rechazan lecturas incompatibles. El acceso directo al Excel por otros
   medios no está cubierto por esta comprobación y no es compatible.
   Comprueba el ambiente configurado, autoriza y confirma la ejecución: los
   scripts reales pueden modificar datos o acceder a servicios. El framework puede reemplazar
   `json.pretty.output`, `New.pretty.output` y `output.xml`, y eliminar las
   carpetas temporales `WEB\screenshots` y `WEB\Evidencias` al generar el
   informe. Revisa su contenido antes de ejecutar. Los nombres duplicados,
   escenarios sin ejemplos y aquellos con etiquetas `setup` o `teardown` no
   están disponibles. Si el feature o el Excel cambian, actualiza la lista;
   no los edites simultáneamente durante la aprobación o ejecución. La
   ejecución puede omitir casos por otras condiciones del framework.

   **Depurar lo seleccionado:** con los escenarios y *todos* sus casos
   seleccionados, **Analizar componentes a eliminar** calcula, sin cambiar nada,
   qué pertenece solo a esos escenarios: el escenario en su feature (o el archivo
   completo si era el único), los steps, pages y archivos Objects que nadie más
   importa, las constantes de `excelObjects.py` que ya nadie usa y la hoja del
   Excel declarada con `@hoja_`. Lo que otro escenario, step, page o archivo
   siga usando se conserva y se muestra con su motivo (incluidos los patrones de
   steps que no se pueden analizar con seguridad). `environment.py` y `library`
   nunca se tocan. Tras marcar la confirmación, **Eliminar los componentes
   listados** aplica los cambios en orden (feature, steps, pages, Objects y Excel),
   cada uno con validación, comprobación de que el archivo no cambió y copia de
   respaldo en `WEB\propuestas`. Si algo falla, se detiene y lo ya aplicado
   conserva su copia. No admite casos parciales porque los índices de `Examples`
   y de las filas restantes cambiarían. Es una eliminación real: revisa el
   análisis antes de confirmar. Para restaurar, copia de vuelta los respaldos.
6. El perfil muestra una consola en vivo con los últimos 30 000 caracteres y,
   al terminar, los PDF y videos disponibles para descargar y un informe
   HTML en una pestaña aislada con sus estilos, gráficos y capturas locales.
   Sus complementos se cargan localmente y el informe no accede a Internet.
   El visor admite hasta 1 000 recursos, 200 MB en total y 25 MB por archivo;
   el `main.js` del reporte debe coincidir con la plantilla local del framework.
   Para evitar
   incluir evidencias de ejecuciones anteriores, solo se muestran PDF con un
   Word correspondiente cuya fecha de modificación esté dentro de la ejecución.
   Esta comprobación depende de las fechas del sistema y de que no se editen
   esas evidencias simultáneamente; los archivos omitidos no se borran. Los reportes se asocian
   únicamente cuando se identifica una carpeta nueva inequívoca; si no se
   puede asociar, se informa en pantalla. El botón de recuperación permite
   volver a consultar las evidencias de la última ejecución asociada del
   proyecto, incluso después de reiniciar el servidor. No inicies ejecuciones
   externas simultáneas: la asociación depende de que solo esta instancia
   genere reportes durante la ejecución. Los resultados también permanecen en
   `WEB\src\test\reports`. La consola y las evidencias pueden contener datos
   sensibles. La consola no se conserva en el historial. El código de salida
   no garantiza que se hayan ejecutado casos ni que se hayan generado PDF o
   video; esta integración todavía no interpreta resultados por escenario.

Si aparece un error de conexión, comprueba que `npm run dev` siga activo.
Si ocurrió durante una ejecución, no la repitas inmediatamente: podría seguir
ejecutándose. Revisa primero su estado en Indicadores y los reportes locales.
Vite no vigila los archivos de `framework-automation-als-main`, para evitar
errores al generar evidencias bloqueadas por Word. Los cambios en el framework
se consultan desde el servidor y no recargan automáticamente la interfaz.

El ejecutor usa exclusivamente `WEB\.venv\Scripts\python.exe`, sin ejecutar
comandos arbitrarios ni expresiones de etiquetas suministradas por el modelo.
Una ejecución no tiene cancelación desde la interfaz ni límite automático de
tiempo; no inicies otra instancia del servidor simultáneamente sobre el mismo
framework. No se admiten API o MOBILE en esta primera integración. La oficina
puede mostrar la actividad de estos agentes. Las decisiones y los cambios
aplicados se muestran en la sesión, pero no constituyen una auditoría persistente
de aprobaciones individuales.

## Proyectos, actividad e indicadores

Tras conectar un agente, crea o selecciona en la parte superior un **proyecto
activo** para todo el equipo; también puedes trabajar sin proyecto. Las
ejecuciones conservan el proyecto seleccionado al iniciarse. No se puede
cambiar de proyecto mientras una consulta de esta página está en curso. Los
documentos siguen en una biblioteca compartida: los proyectos no aíslan los
archivos.

El panel **Actividad de los agentes** muestra por agente una tarjeta compacta:
estado con punto de color, un resumen de una línea (con la barra de avance
mientras trabaja), etiquetas (proyecto, n.º de documentos y fuentes, Excel listo,
uso de la entrega de QA Analyst) y un desplegable **Ver detalle** con la
solicitud, documentos, fuentes, respuesta o error. Los filtros **Todos**,
**Trabajando**, **Con entrega** y **Con error** muestran su cantidad. El detalle
se borra al recargar o
cerrar sesión. **Nuevo chat** elimina del panel la actividad conversacional
visible, pero no borra los metadatos históricos.

Los estados de los tres agentes conectados son **Disponible**, **Trabajando**,
**Bloqueado** tras una ejecución fallida o interrumpida, y **Esperando
aprobación** cuando su última entrega de análisis o diseño está pendiente.
Una nueva ejecución cambia el estado; también se indica si un agente no está
conectado o el registro de actividad no está disponible. Los demás agentes
aún no ejecutan tareas.

En **Indicadores**, en el menú lateral, puedes filtrar por proyecto y consultar
el historial, las ejecuciones iniciadas, completadas, fallidas, interrumpidas
y en curso, el tiempo promedio y las decisiones de aprobación. El promedio
incluye las ejecuciones completadas y fallidas, y excluye las interrumpidas y
las que siguen en curso. Son medidas de actividad, no de calidad del resultado
ni de productividad humana.

Para el flujo de revisión, selecciona un proyecto y consulta a QA Analyst.
Cada ejecución de análisis iniciada en ese proyecto recibe un número de
versión, incluso si falla. En **Indicadores**, descarga el Excel, revisa la
entrega y apruébala o recházala. El rechazo requiere observaciones; al aprobar
son opcionales. La decisión queda vinculada a esa versión y no puede cambiarse.
Para corregir un rechazo, inicia una nueva consulta de QA Analyst y copia
manualmente las observaciones relevantes: no se envían automáticamente.
Después de aprobar, elige esa versión en Test Designer. El historial de diseño
conserva el identificador y número exactos de la versión utilizada.

Sin proyecto se puede consultar, pero no revisar ni transferir la entrega. Las
ejecuciones antiguas siguen visibles y conservan sus decisiones y Excel, pero
no se convierten en entregas transferibles: para eso hay que generar y aprobar
una nueva versión. Al reiniciar el servidor, las ejecuciones que quedaron en curso se
marcan como interrumpidas; no se contabiliza su duración en el promedio.

Los proyectos, metadatos, observaciones y entregas estructuradas completas de
QA Analyst y Test Designer con proyecto persisten localmente en
`%LOCALAPPDATA%\Oficina3D\activity.json`, sin caducidad automática. Las entregas
contienen respuestas, tablas y fuentes y pueden incluir información de los
documentos. El historial no guarda la pregunta original. El almacenamiento no
está cifrado por la aplicación y la revisión no verifica la identidad del
revisor. Evita información sensible, incluso en los nombres de proyecto.

Desde Indicadores puedes eliminar manualmente las observaciones o la entrega
estructurada junto con sus observaciones y su Excel. Una entrega en uso no
puede eliminarse hasta que termine el diseño. Se conservan las decisiones y
referencias históricas. La eliminación no borra los documentos, los diseños
derivados, las copias descargadas ni información enviada a Copilot. Los demás
Excel se guardan por separado en `%LOCALAPPDATA%\Oficina3D\reports` y pueden
contener información de las consultas. Para
aplicar cambios del servidor, detén y vuelve a iniciar `npm run dev`.

Al enviar una consulta, su agente visible se dirige a la sala de conferencias
y permanece allí hasta salir de su perfil. Si Test Designer confirma que usó
una entrega anterior de QA Analyst, el avatar visible de QA Analyst también
se incorpora: no está ejecutando una consulta nueva. QA Intelligence trabaja
solo y los demás agentes no reciben ni responden los mensajes de su chat.
Cambiar de perfil hace regresar a los participantes, aunque la consulta siga
en curso; su estado permanece en el panel. Los agentes ocultos no aparecen en
la oficina y ocultarlos no interrumpe ninguna tarea.

Fuera de la reunión, QA Analyst, Test Designer y QA Intelligence permanecen
sentados en sus puestos mientras están conectados. Durante una consulta, la
vista 3D muestra la actividad del agente.

La oficina también incluye una sala de juegos, una zona de descanso y una
sala de conferencias, junto con letreros de TSOFT y «Make IT Real».

### Oficina 3D (estilo moderno de oficina tecnológica)

- **Estilo:** paredes y divisiones de vidrio con bordes de neón, suelo pulido en
  baldosas, escritorios claros con sillas oscuras, pantallas que brillan, ventanales con
  horizonte de ciudad y luz fría violeta/cian. Abre por defecto en modo «Noche»; el modo
  «Día» es la versión clara. Los colores de presencia no cambian.
- **Interacción:** al pasar el cursor sobre un puesto se resalta; al hacer clic la
  cámara vuela hasta el agente y este saluda. «Isométrica» y «Cenital» restablecen
  la vista general o la ven desde arriba.
- **Estado en 3D:** cada puesto tiene un anillo y una tarjeta con el estado del agente
  (verde = activo, azul = trabajando, gris = sin conexión). Mientras trabaja, la tarjeta
  muestra la misma barra de avance 0–100 % del perfil del agente.
- **Paneles:** la pared del fondo muestra las métricas reales del proyecto activo
  (ejecuciones, completadas, fallidas, aprobadas) y la sala de conferencias el estado
  del equipo. Sin sesión no se muestran cifras.
- **Día/Noche y calidad:** el botón «Día/Noche» y «Calidad» (Auto, Alta, Baja) se
  recuerdan en el navegador. En Auto, la calidad baja sola si el equipo va lento.
  La escena 3D se carga bajo demanda y usa `@react-three/postprocessing`
  (oclusión ambiental, bloom y viñeta en calidad Alta).

En el perfil de AI Quality Manager puedes mostrar u ocultar cada uno de los
otros agentes en el menú y la vista 3D. Al salir llevan una bolsa al hombro y,
al regresar, celebran. La visibilidad es solo visual: no detiene tareas ni
elimina documentos y se restablece al recargar la página.

En el mismo perfil, **Eliminar todos los proyectos** borra los proyectos creados en
«Proyecto activo» con su historial, entregas y Excel de QA Analyst/Test Designer.
Pide dos confirmaciones, el servidor exige ambas (`DELETE /api/projects` con
`confirm` y `reconfirm`) y se bloquea mientras algún agente trabaja. No toca el
framework de automatización (features, pages, objects, Excel de datos ni reportes
de ejecución): solo elimina la actividad y los informes de la propia aplicación.
Las ejecuciones sin proyecto se conservan.

### Motor de agentes (`server/agentRuntime.js`)

Todos los agentes comparten el mismo ciclo de vida y se definen en un solo lugar
(`agentDefinitions`): perfil, herramientas permitidas (hoy ninguna para los agentes
de Copilot), esquema de entrada, salida, límites (tiempo por llamada, reintentos,
tamaño máximo de entrada), controles y aprobación. El catálogo se consulta en
`GET /api/agents` y se ve en el perfil del Quality Manager («Motor de agentes»).

- **Modelo:** `auto` por defecto; se puede fijar con `QA_HUB_MODEL` o por agente
  (`QA_HUB_MODEL_ANALYST`, `QA_HUB_MODEL_DESIGNER`, `QA_HUB_MODEL_INTELLIGENCE`,
  `QA_HUB_MODEL_AUTOMATION`).
- **Iniciar y progresar:** cada solicitud crea una tarea con el `X-Progress-Id` del
  cliente; `GET /api/progress/:id` y `GET /api/tasks[/:id]` informan estado,
  avance, intentos y eventos.
- **Pausar y reanudar:** `POST /api/tasks/:id/pause|resume`. La pausa se aplica antes
  de la siguiente llamada a Copilot (una llamada en curso termina primero); en el
  análisis por bloques, es entre bloques.
- **Cancelar:** `POST /api/tasks/:id/cancel` pide a Copilot abortar el trabajo en
  curso, termina la tarea y deja la ejecución como «Cancelada» en el historial.
  También se cancela si el navegador cierra la conexión. El Test Executor y las
  grabaciones no admiten pausar ni cancelar.
- **Reintentar:** ante fallos transitorios (tiempo agotado, red, límite de uso) cada
  llamada se reintenta automáticamente según su definición; una cancelación, un
  error de autenticación o de validación no se reintentan. Para volver a lanzar una
  tarea fallida se envía de nuevo la solicitud.
- **Aprobar:** el estado de una ejecución guardada (`lifecycle`) incluye
  `awaiting_approval`, `approved` y `rejected` según la revisión humana
  (`shared/lifecycle.js`); Automation Engineer sigue exigiendo la aprobación de cada
  cambio.
- La barra de avance del agente muestra **Pausar / Reanudar / Cancelar** mientras la
  tarea está en curso.

### Avance guardado y reanudación (`server/checkpointStore.js`)

Las tareas largas de QA Analyst y Test Designer (varios bloques) guardan el
resultado de cada bloque y de cada grupo de cobertura en
`%LOCALAPPDATA%\Oficina3D\checkpoints`. Si la tarea falla o se cancela en el bloque
7 de 9, el mensaje indica cuántos pasos quedaron guardados: **vuelve a enviar la
misma consulta** (mismos documentos y entrega) y continúa desde ese punto en vez de
repetir todo. La llave es una huella de la consulta, el texto de las fuentes, el
perfil y las instrucciones: si algo cambia, empieza de cero. No se guarda la
consulta, solo resultados parciales; se borran al terminar y a los 7 días.

### Auditoría (`server/auditLog.js`, vista «Auditoría»)

`audit.jsonl` (junto a `activity.json`) es un registro de solo-agregar con cadena de
hashes SHA-256: cada entrada incluye el hash de la anterior, así que editar o borrar
una línea se detecta con **Verificar integridad** (`GET /api/audit/verify`). Registra
quién (cuenta del sistema y equipo), cuándo, qué agente, el modelo solicitado y el
usado, las fuentes consultadas, las llamadas y reintentos, y los archivos que cambió
Automation Engineer o la depuración (ruta, operación y huellas antes/después, sin
contenido). También quedan revisiones humanas, ejecuciones, documentos, proyectos y
cancelaciones. **No guarda consultas, respuestas ni contenido de archivos.**
`GET /api/audit` admite `agent`, `projectId`, `event`, `runId`, `from`, `to`, `limit`
y `format=csv`.

### Skills por agente (`server/skills.js`, carpeta `skills/`)

Cada agente tiene su conocimiento en skills (`.github/skills/<nombre>/SKILL.md`) dentro
de **su propio repositorio** de GitHub:

| Agente | Repositorio | Skills |
|---|---|---|
| QA Analyst | `agente-qa-analist` | `requirements-extraction`, `risk-assessment`, `gap-detection`, `acceptance-criteria` |
| Test Designer | `agente-test-designer` | `test-design-techniques`, `case-writing-quality`, `traceability-matrix` |
| Automation Engineer | `agente-automation-engineer` | `behave-gherkin-conventions`, `page-object-conventions`, `excel-data-driven`, `playwright-locators`, `framework-boundaries` |
| Test Executor | `agente-test-executor` | `behave-output-triage`, `evidence-reporting` (las consumen Defect Analyst y QA Intelligence) |
| QA Intelligence | `agente-qa-intelligence` | `qa-glossary`, `istqb-guidance` |
| Defect Analyst (planificado) | `agente-defect-analyst` | `failure-classification`, `root-cause-analysis`, `defect-report-template` |
| AI Quality Manager (planificado) | `agente-quality-manager` | `delivery-governance`, `release-readiness` |

- **Cómo se cargan:** al iniciar cada tarea el hub descarga los `SKILL.md` de la rama
  `main` (o de `QA_HUB_SKILLS_REF`: rama, etiqueta o commit), los valida (nombre,
  descripción, 24 KB máximo, sin `allowed-tools`) y los deja en
  `%LOCALAPPDATA%\Oficina3D\skills-cache`. Sin red usa la última copia guardada y, en su
  defecto, la incluida en el hub (`skills/`). `QA_HUB_SKILLS_SOURCE=bundled` evita
  consultar GitHub; `QA_HUB_SKILLS=off` las desactiva.
- **Seguridad:** el agente recibe **solo** la herramienta `skill` (no archivos ni
  comandos) y las instrucciones indican que el formato JSON y las restricciones de la
  tarea prevalecen sobre cualquier skill. Verificado con Copilot real: el agente carga y
  aplica la skill pertinente.
- **Auditoría y reanudación:** cada tarea registra las skills cargadas (nombre, versión,
  origen y SHA-256) y las que el agente usó realmente; el avance guardado solo se reutiliza
  con las mismas skills. Se ven en **Auditoría** y en el catálogo del Quality Manager
  (`GET /api/agents`, `GET /api/skills`).
- **Skills propias del equipo o del cliente:** como los repositorios son públicos, lo
  confidencial va solo en el equipo local:
  `%LOCALAPPDATA%\Oficina3D\skills-local\<agente>\<nombre>\SKILL.md` (se validan igual y no
  pisan a las del repositorio).
- **Mantenimiento:** edita en el hub (`skills/<agente>/<nombre>/SKILL.md`), sube la
  `version` del frontmatter, publica la misma carpeta en `.github/skills` del repositorio
  del agente y comprueba con `npm run skills:check` que ambos coinciden.

### Contratos y trazabilidad (`server/contracts.js`, `server/traceability.js`, vista «Trazabilidad»)

- Las entregas entre agentes se validan con **JSON Schema** (`analyst-handoff`,
  `designer-handoff`, `critic-report`), llevan `contractVersion` y se vuelven a validar
  al consumirlas (QA Analyst → Test Designer → Automation Engineer). Un incumplimiento
  responde 422 con el motivo. Las entregas anteriores a los contratos se aceptan.
- Cadena **requerimiento → caso → feature → ejecución → defecto**: se deriva solo de datos
  registrados (tabla de trazabilidad del diseño, `.feature` aprobados desde una propuesta,
  ejecuciones de Test Executor y defectos que el usuario registra). Lo que falta se
  muestra como etapa pendiente; no se estima. Un veredicto «verificado» solo existe para
  ejecuciones por selección de casos.
- `GET /api/trace?projectId=…`, `POST /api/trace/defects`, `DELETE /api/trace/defects/:id`.

### Herramientas con permisos (`server/agentTools.js`, `server/toolScopes.js`)

Cada agente declara **permisos** y solo recibe herramientas de lectura que los cubren,
acotadas a lo que la tarea ofrece (documentos elegidos, archivos del framework ya
permitidos, ejecuciones del proyecto): `documents:read`, `framework:read`,
`excel:headers` (nunca filas) y `reports:read`. Tienen presupuesto (80 llamadas,
500 KB), devuelven los errores como texto y cada uso queda en Auditoría.

- Automation Engineer (`framework:read`, `excel:headers`, `reports:read`) lee el framework
  por herramientas en vez de recibirlo completo. `QA_HUB_TOOLS=off` vuelve a enviarlo
  como texto. QA Analyst y Test Designer siguen recibiendo todas las fuentes en bloques
  para conservar la garantía de cobertura total.

### Revisor independiente (`server/critic.js`)

Segunda pasada tras Test Designer y Automation Engineer, con otro prompt y **otro modelo**
(`pickIndependentModel` elige otra familia entre los que ofrece Copilot; se puede fijar
con `QA_HUB_MODEL_CRITIC`). Combina controles exactos (requerimientos sin caso, títulos
duplicados, celdas vacías, feature sin verificación, validaciones fallidas) con las
objeciones del modelo, que verifica contra las fuentes con las herramientas de lectura y
revisa los casos por bloques de 60. Devuelve un informe `critic-report` con
veredicto y objeciones por severidad. Es una **segunda opinión**: no cambia nada, un
fallo suyo no pierde el trabajo del autor y se cancela con su tarea. Se puede desactivar
en cada consulta. Si no hay otro modelo disponible, el informe lo indica
(«no independiente»). La auditoría guarda veredicto, modelos, conteos y referencias,
no el texto de las objeciones.

### Autocorrección (`POST /api/automation/repair`)

Si **Probar flujo** falla, el botón «Corregir automáticamente» envía al agente el fallo
real (leído por el servidor, no por el navegador) y el código del flujo; propone una
corrección de features, steps y pages que el usuario **aprueba cambio por cambio**, y luego
vuelve a probar. El servidor limita los intentos (2 por defecto, 3 como máximo), exige una
ejecución nueva y fallida para cada intento y registra `repair.attempt`. No modifica el
Excel ni elimina archivos; si la causa es un dato o falta información, la explica.

### Perfiles, roles y acceso (`server/permissions.js`, `server/authStore.js`, vista «Equipo»)

- **Quién entra:** el código de acceso del servidor entra como *Propietario* (administrador de este equipo) y las
  demás personas con **GitHub** (device flow: se copia un código en `github.com/login/device`; no hace falta
  secreto ni redirección). Solo entran quienes el administrador registró; la cuenta queda ligada al identificador
  numérico de GitHub, así que renombrar o suplantar un usuario no hereda el acceso. El token de GitHub se usa una
  vez y se descarta; la sesión (12 h) guarda solo su huella.
- **Activar GitHub:** crea una OAuth App (GitHub → Settings → Developer settings → OAuth Apps), marca
  **Enable Device Flow** y pega su *Client ID* en **Equipo → Políticas** (o `QA_HUB_GITHUB_CLIENT_ID`).
- **Roles:** Administrador, Quality Manager, QA Analyst / Test Designer, Automation Engineer y Lector. La tabla de
  permisos está en un solo lugar y el servidor la aplica en **cada ruta** (una ruta sin regla se deniega; hay una
  prueba que lo comprueba). La pantalla solo oculta lo que el rol no puede hacer.
- **Proyectos por miembro:** quien no es miembro no ve el proyecto ni su historial. El administrador y el Quality
  Manager ven todos. Los proyectos anteriores a los perfiles siguen abiertos hasta que se les asignen miembros.
- **Aprobación separada:** quien generó una entrega no puede aprobarla (política activable en Equipo). Además, por rol,
  QA y Automation no aprueban: eso es del Quality Manager.
- **Probar el flujo trabajando solo:** en **Equipo** crea usuarios *simulados* (no inician sesión) y usa
  **Actuar como** para pasar de QA a Quality Manager. Un banner lo indica y la auditoría registra quién actuó y como
  quién. Recuerda agregar al usuario simulado como miembro del proyecto.
- **Auditoría:** cada entrada guarda la persona real (usuario de GitHub o propietario) y, si actuaba como otra, como
  quién. Hay eventos para inicios de sesión, accesos denegados, usuarios, políticas y miembros.
- **Salvaguardas:** nunca se puede dejar el hub sin administrador (si desactivas el código de acceso debe quedar un
  administrador con GitHub); desactivar a alguien corta sus sesiones.
- **Límites:** el hub sigue escuchando solo en `127.0.0.1`. La biblioteca de documentos es compartida entre usuarios (no
  está separada por proyecto). Para usarlo en red hace falta HTTPS y revisar el origen permitido.

### Grabador de flujos (graba, inspecciona, valida, reproduce, reporta y exporta)

Inspirado en herramientas como TestFlow Recorder, pero sobre Playwright, el mismo motor del framework:

1. **Graba** (`server/recorderPage.js`, `server/webRecorder.js`): clics, escritura, selección, check y Enter, en pestañas e iframes.
   Descarta ruido (navegaciones repetidas, doble disparo de un clic en menos de 400 ms, escrituras consecutivas del mismo
   campo). Enmascara datos sensibles. No graba hovers: un menú que solo se abre al pasar el mouse hoy no se captura.
2. **Inspecciona:** por cada elemento propone varios localizadores (atributo de prueba, id estable, rol + nombre accesible,
   `name`, placeholder, texto y ruta CSS), **comprueba en la página cuántos elementos encuentra cada uno** y elige como principal
   el primero que apunta a uno solo (los ids con números largos o hash se consideran inestables). También guarda el nombre
   legible del elemento, que usa el Gherkin. En la revisión puedes cambiar el principal.
3. **Valida:** una barra «● Grabando · Validar» aparece en la página grabada. Al pulsar «Validar» eliges un elemento (también
   deshabilitados) y qué comprobar: texto, visible, valor, habilitado/deshabilitado, marcado. En la revisión puedes agregar o
   editar validaciones, incluida la de la dirección final. Los valores esperados se guardan en el Excel, no en el código; en
   campos sensibles solo se valida que existen. Las validaciones se convierten en los `Then` del Gherkin y en `expect` reales.
4. **Reproduce** (`server/webReplay.js`, panel «Reproducir en una ventana limpia»): ejecuta el flujo en un contexto nuevo de
   Playwright (sin cookies ni sesión) con resultado por paso (correcto, fallido, omitido, sin ejecutar, advertencia), captura de
   cada paso, localizadores alternativos si el principal no aparece, espera configurable y pasos omitibles. Los valores
   protegidos se escriben en el momento, viajan solo en esa solicitud y no se guardan ni se auditan. Exige confirmación (son
   acciones reales), una reproducción a la vez y nunca durante una grabación abierta.
5. **Reporta:** informe HTML autocontenido (sin scripts ni recursos externos) con resultado, duración, localizador usado, error y
   captura de cada paso. También se descarga el flujo en JSON (sin valores protegidos). Quedan `replay.started` y
   `replay.finished` en la auditoría.
6. **Exporta:** el código generado respeta la arquitectura del framework: los localizadores (principal y alternativos) van en un
   archivo de `Objects` del flujo (`objects_<flujo>.py`), la page solo los importa, usa el alternativo si el principal falla
   y deja evidencia de ello, y los datos y valores esperados salen del Excel.

Verificado con pruebas contra páginas locales reales: unicidad de localizadores, barra de validaciones, reproducción (incluidos
el alternativo, el paso omitido, el valor protegido y la ventana limpia) y **ejecución del Python generado** (acciones,
validaciones, localizador alternativo y fallo ante un texto distinto). Aún no se probó contra una aplicación real de tu entorno.

### Grabación guiada por caso (`shared/caseBrief.js`)

El caso dice **qué** probar; la aplicación dice **cómo**. Esta guía los cruza sin inventar nada:

1. **Ficha del caso.** Al elegir un caso del diseño aprobado, el hub lee sus pasos, resultado esperado, datos y perfil (por el nombre de
   las columnas del Excel de Test Designer) y detecta lo que **no define**: sin pasos o con un resultado vago («funciona correctamente»)
   es obligatorio responder; sin datos concretos, sin texto exacto o sin perfil/punto de partida es recomendable. Las respuestas
   viajan con la solicitud y el servidor recalcula la ficha (no confía en la del cliente).
2. **Grabar con la lista delante.** La URL se prellena si el caso la menciona. Los pasos del caso y el resultado esperado se muestran
   como lista; al detener, cada acción se vincula con su paso (sugerencia por orden, verbos y palabras; editable en cada paso).
3. **Huecos visibles.** «Cobertura del caso: n de m» y qué paso o resultado esperado no tiene acción grabada, además de las acciones
   que no pertenecen a ningún paso.
4. **Escenario con las palabras del caso.** Con vínculos, el flujo se genera directamente (sin depender del modelo): las acciones de un
   mismo paso forman **una** frase de Gherkin con el texto del caso, el título sale del caso, el feature lleva la etiqueta `@caso_<id>` y
   «Siguientes pasos» lista lo que falta grabar o validar. Sin vínculos, todo funciona como antes.

Límites: la sugerencia de vínculos es heurística (revísala); el resultado esperado solo queda verificado si grabas una validación
vinculada a él; no explora la aplicación por su cuenta.

### Gherkin legible por negocio (`server/gherkinStyle.js`)

- **El agente recibe reglas de estilo** (intención y resultado en vez de mecánica de pantalla, un paso por acción de negocio,
  títulos con significado, pasos cortos con el vocabulario existente, datos fuera del texto) tanto al crear como al revisar features.
  La skill `behave-gherkin-conventions` (v1.1.0) las recoge con ejemplos.
- **El flujo que se genera sin modelo** (cuando falla o no crea un `.feature` nuevo) ya no produce «Usuario ejecuta el paso 3 del
  flujo flujo_x: hace clic en #btn». Redacta una frase por acción a partir de lo grabado
  (`Usuario completa el campo "Correo electrónico"`, `Usuario hace clic en el botón "Login"`), un Then según la página final
  (`Se muestra la página "Cuenta"`) y un título como «Recorrido en Tienda». Cada frase tiene su step; las repetidas ejecutan
  los pasos grabados en orden.
- **Sin ambigüedades:** antes de nombrar un step se comparan sus textos con los patrones que ya existen en el framework; si
  chocan (o un step genérico los abarcaría) se desambiguan con el nombre de la aplicación. Se verificó con `behave --dry-run`
  sobre una réplica del framework con dos flujos del mismo sitio: sin steps sin definir ni ambiguos.
- **Nombre del escenario:** campo opcional en Automation Engineer («Información adicional») que se usa como título del Feature y
  del Scenario, tanto en lo que escribe el agente como en el flujo generado sin modelo.
- **Revisor:** el revisor independiente suma objeciones de tipo «estilo» (selectores, numeración, títulos técnicos, escenarios de más
  de 12 pasos) con la línea exacta.
- La skill actualizada está en el hub; el repositorio `agente-automation-engineer` conserva la v1.0.0 hasta publicarla
  (`npm run skills:check` lo indica). Mientras tanto las reglas viajan en el propio prompt, así que ya aplican.

### Limpieza (Indicadores y Auditoría)

- **Indicadores → «Eliminar todo del proyecto»** (administrador y Quality Manager, doble confirmación): vacía el proyecto activo
  (ejecuciones, entregas y Excel de QA Analyst/Test Designer, resultados de Test Executor, vínculos de features y defectos de la
  trazabilidad, avance guardado y propuestas en memoria). El proyecto y sus miembros se conservan. No toca el framework de
  automatización (features, pages, objects, datos Excel, reportes) ni la biblioteca de documentos.
- **Auditoría → «Eliminar todo (archivar)»** (solo administrador, doble confirmación): como el registro es una cadena con
  hash que sirve de evidencia, no se borra: se guarda aparte en `%LOCALAPPDATA%\Oficina3D\audit-archive\` y empieza una cadena
  nueva cuya primera entrada (`audit.archived`) deja constancia de quién limpió, cuántas entradas se archivaron, el SHA-256 de
  la copia y el hash final de la cadena anterior. «Verificar integridad» sigue funcionando sobre la cadena nueva.

### Estructura del código

- `server/app.js` solo ensambla seguridad local y límites; cada agente tiene su
  módulo en `server/routes/` (`analyst`, `designer`, `intelligence`, `automation`,
  `recordings`, `executor`, `executorEvidence`, `documents`, `audit`, `trace`, `system`) y
  comparte `server/http/context.js` (estado, `tracked`, auditoría, revisor).
- `src/AutomationWorkspace.jsx` es un despachador: `src/automation/` contiene una
  pantalla por agente (`AutomationEngineerWorkspace`, `ExecutorWorkspace`) y sus
  componentes (`ProposalResult`, `ChangeCard`, `FlowTest`, `ScenarioPicker`,
  `DepurationPanel`, `ReviewChat`, …).

En **Prompts e historial**, el Quality Manager puede consultar los perfiles de
QA Analyst y Test Designer y sus versiones anteriores en GitHub. Es una vista
de solo lectura: no incluye las instrucciones adicionales que la aplicación
añade para generar el Excel. Requiere conexión a GitHub y está sujeta a sus
límites de consultas públicas; no envía los documentos ni el código de acceso.

El servidor escucha exclusivamente en `127.0.0.1:4310` y exige el código
local para acceder a los documentos e informes. Los archivos e índices se
guardan en `%LOCALAPPDATA%\Oficina3D` en Windows. El perfil se obtiene de la
rama `main` del repositorio `aariverar/agente-qa-analist` al realizar cada
consulta, por lo que requiere conexión a GitHub.

**Privacidad:** los archivos se almacenan localmente, pero la pregunta, los
fragmentos recuperados, los mensajes del chat y, si la seleccionas, la entrega
de QA Analyst se envían a Copilot para generar respuestas. No cargues ni envíes información
sensible. El código local no es la contraseña de GitHub y no debe compartirse.

Se admiten PDF con texto seleccionable, DOCX, TXT, Markdown y XLSX de hasta
10 MB. Los PDF escaneados requieren OCR antes de cargarse. Las referencias
incluyen página para PDF y hoja para Excel cuando están disponibles; la fecha
de carga no representa la versión del documento.

## Verificación

Ejecuta `npm test` y `npm run build`. Las pruebas del agente usan respuestas
simuladas y no envían documentos a servicios externos.
