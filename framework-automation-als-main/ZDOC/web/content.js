/* Explicaciones del visor; data.js contiene la instantánea del proyecto. */
window.ARCH_CONTENT = {
  frameworks: {
    API: {
      motor:"Servicios", runner:"Behave", datos:"Casos en Excel",
      evidencia:"Word y PDF por servicio", log:"Registro local", ci:"Configurado; revisar resultado",
      plataforma:"Servicios entre sistemas",
      resumen:"Comprueba solicitudes y respuestas de servicios, y agrupa la evidencia por servicio."
    },
    WEB: {
      motor:"Navegador", runner:"Behave", datos:"Casos en Excel",
      evidencia:"Word, PDF, capturas y video opcional", log:"Base de datos opcional", ci:"Configurado; revisar resultado",
      plataforma:"Páginas web en navegadores compatibles",
      resumen:"Comprueba acciones en sitios web. Puede grabar las páginas, sin grabar el escritorio."
    },
    MOBILE: {
      motor:"Android", runner:"Behave", datos:"Casos en Excel",
      evidencia:"Word, PDF y capturas", log:"Registro en la nube opcional", ci:"Sin configuración incluida",
      plataforma:"Aplicación Android en dispositivo o emulador",
      resumen:"Comprueba flujos de una aplicación móvil mediante un dispositivo o emulador."
    },
    TER_EMU: {
      motor:"Terminal 5250 (AS400)", runner:"Behave", datos:"Casos en Excel",
      evidencia:"Word, PDF e imágenes de la pantalla", log:"Base de datos opcional", ci:"Configurado con host simulado",
      plataforma:"Aplicaciones de pantalla negra (IBM i / AS400)",
      resumen:"Comprueba flujos en una pantalla negra mediante un emulador de terminal. Trae un host simulado para probar sin conexión."
    }
  },

  capas: [
    {id:"feature", n:1, titulo:"Casos de prueba", desc:"Describe lo que se quiere comprobar.",
     debe:"Expresar el resultado esperado.", nodebe:"Incluir información sensible innecesaria."},
    {id:"hooks", n:2, titulo:"Preparación y cierre", desc:"Organiza la ejecución y la creación de resultados.",
     debe:"Preparar y cerrar la ejecución.", nodebe:"Reemplazar la revisión de calidad."},
    {id:"steps", n:3, titulo:"Pasos de la prueba", desc:"Relaciona los pasos definidos con las acciones que se ejecutan.",
     debe:"Mantener coherencia con los casos.", nodebe:"Ocultar errores."},
    {id:"pages", n:4, titulo:"Interacción con la aplicación", desc:"Realiza acciones y validaciones en pantallas.",
     debe:"Facilitar la reutilización.", nodebe:"Mezclar funciones ajenas al flujo."},
    {id:"objects", n:4, titulo:"Nombres de datos", desc:"Centraliza referencias a hojas y columnas.",
     debe:"Mantener nombres coherentes.", nodebe:"Guardar contraseñas."},
    {id:"library", n:5, titulo:"Herramientas de apoyo", desc:"Ayuda a leer datos, crear documentos y preparar reportes.",
     debe:"Apoyar a varios casos.", nodebe:"Depender de un solo flujo."},
    {id:"resources", n:6, titulo:"Datos y plantillas", desc:"Contiene datos de prueba y plantillas de reporte.",
     debe:"Usar información autorizada.", nodebe:"Exponer datos sensibles."},
    {id:"config", n:0, titulo:"Configuración", desc:"Define opciones y dependencias de ejecución.",
     debe:"Ajustarse al entorno disponible.", nodebe:"Exponer secretos."}
  ],

  ciclo: {
    comun: [
      {hook:"before_all", ambito:"una vez", titulo:"Preparar la ejecución"},
      {hook:"before_scenario", ambito:"por caso", titulo:"Preparar cada caso"},
      {hook:"before_step", ambito:"por acción", titulo:"Preparar la acción"},
      {hook:"step", ambito:"por acción", titulo:"Realizar y comprobar"},
      {hook:"after_step", ambito:"por acción", titulo:"Registrar el detalle"},
      {hook:"after_scenario", ambito:"por caso", titulo:"Cerrar el caso"},
      {hook:"after_all", ambito:"una vez", titulo:"Preparar reportes y evidencias"}
    ],
    detalle: {
      API: {
        before_all:["Prepara la información de la ejecución."],
        before_scenario:["Inicia el seguimiento del caso."],
        before_step:["Sin acción especial."],
        step:["Lee los datos, consulta el servicio y compara la respuesta con lo esperado."],
        after_step:["Registra mensajes para el reporte."],
        after_scenario:["Registra el resultado o marca el caso como omitido."],
        after_all:["Prepara el reporte HTML, copia los Word por servicio y convierte los documentos disponibles a PDF.","Si la conversión falla, se informa el error y se conservan los Word."]
      },
      WEB: {
        before_all:["Prepara Playwright y lee si la grabación está activa."],
        before_scenario:["Abre un navegador y prepara el documento del caso."],
        before_step:["Prepara la lista de capturas de la acción."],
        step:["Interactúa con la página, comprueba resultados y puede guardar capturas."],
        after_step:["Asocia las capturas al detalle del reporte."],
        after_scenario:["Cierra el caso; el navegador se cierra y los videos de sus páginas se finalizan."],
        after_all:["Prepara el HTML, los Word y PDF y, si está activa, la carpeta de video.","La grabación muestra páginas del navegador, no el escritorio de Windows."]
      },
      MOBILE: {
        before_all:["Prepara la conexión con el dispositivo o emulador."],
        before_scenario:["Prepara la aplicación y el documento del caso."],
        before_step:["Prepara la lista de capturas de la acción."],
        step:["Interactúa con la aplicación y comprueba los resultados."],
        after_step:["Asocia las capturas al detalle del reporte."],
        after_scenario:["Cierra el caso y conserva el Word si corresponde."],
        after_all:["Prepara el HTML y los documentos Word y PDF; cierra la conexión con el dispositivo."]
      },
      TER_EMU: {
        before_all:["Lee terminal.properties (emulador, tiempos) y prepara el registro opcional."],
        before_scenario:["Crea la sesión del terminal, sin conectar, y prepara el documento del caso."],
        before_step:["Prepara la lista de imágenes de pantalla de la acción."],
        step:["Abre la sesión con la url de inicio del Excel, escribe en los campos, pulsa teclas y comprueba el texto de la pantalla."],
        after_step:["Asocia las imágenes de pantalla al detalle del reporte."],
        after_scenario:["Cierra la sesión del terminal y conserva el Word si corresponde."],
        after_all:["Prepara el HTML y los Word; convierte a PDF si hay Word y, si falla, conserva los Word."]
      }
    },
    artefactos: {
      before_all:["Configuración"],
      before_scenario:["Caso y documento en preparación"],
      before_step:["Datos de la acción"],
      step:["Acciones y verificaciones"],
      after_step:["Detalle y capturas disponibles"],
      after_scenario:["Resultado del caso"],
      after_all:["HTML", "Evidencias_Word", "Evidencias_PDF", "Video en WEB si está activo"]
    }
  },

  pipeline: [
    {id:"excel", i:"📊", t:"Datos", s:"Casos en Excel", c:"#34d399",
     d:["El equipo prepara los casos y sus datos de prueba.","Un caso puede estar habilitado u omitido."], arch:["excel_reader.py",".xlsx"]},
    {id:"reader", i:"🔎", t:"Preparación", s:"Lectura de datos", c:"#2dd4bf",
     d:["La ejecución toma los datos necesarios para cada caso."], arch:["excel_reader.py"]},
    {id:"page", i:"🧩", t:"Prueba", s:"Acciones y resultados", c:"#4aa3ff",
     d:["La herramienta realiza acciones y compara el resultado con lo esperado."], arch:["steps","pages"]},
    {id:"evid", i:"📸", t:"Evidencias", s:"Detalles y capturas", c:"#f5a623",
     d:["Los documentos pueden contener el detalle y las capturas de la prueba.","WEB puede grabar las páginas del navegador, no el escritorio."], arch:["word_generate.py"]},
    {id:"word", i:"📝", t:"Documentos", s:"Word y PDF", c:"#a970ff",
     d:["Los Word se copian al reporte y se convierten a PDF.","La conversión requiere Microsoft Word en Windows y pywin32; si falla, se informa."], arch:["word_generate.py","Plantilla2.docx"]},
    {id:"json", i:"🧾", t:"Resultados", s:"Datos de ejecución", c:"#94a3b8",
     d:["La herramienta prepara los resultados para construir el reporte."], arch:["behave.ini","environment.py"]},
    {id:"merge", i:"🧬", t:"Organización", s:"Detalle de los casos", c:"#f472b6",
     d:["Se relacionan los mensajes o capturas con los casos que correspondan."], arch:["utils.py"]},
    {id:"report", i:"📈", t:"Reporte", s:"HTML y evidencias", c:"#ff4d3d",
     d:["Abra overview-features.html en la carpeta report-<fecha y hora>.","Revise Evidencias_Word y Evidencias_PDF; WEB también puede incluir Evidencia_Video.","Un error o interrupción puede dejar archivos incompletos; revise la salida de ejecución."], arch:["utils.py","variables.py","overview-features.html"]}
  ],

  wordVars: {
    comunes:["hostname","username","os_info","cpu_info","cpu_cores","total_memory","timezone_info","current_datetimex"],
    API:["framework","api","tipo_prueba","herramienta","python_version"],
    WEB:["browser","nombre","apellido","correo","telefono"],
    MOBILE:["dispositivo","escenario","aplicacion","android","proyecto"],
    TER_EMU:["browser (emulador)","nombre (sistema)","apellido (usuario)","correo (escenario)","telefono (mensaje esperado)"]
  },

  riesgos: [
    {s:"Alta", t:"Información sensible en evidencias", d:"Los documentos, capturas, videos y mensajes pueden contener datos personales o credenciales.", r:"Usar datos de prueba autorizados y limitar acceso, distribución y conservación.", fw:"API WEB MOBILE TER_EMU"},
    {s:"Alta", t:"Credenciales en archivos de configuración o datos", d:"Los archivos del proyecto pueden contener información sensible.", r:"Revisar accesos y retirar o rotar credenciales expuestas según las políticas aplicables.", fw:"API WEB MOBILE TER_EMU"},
    {s:"Media", t:"Resultados incompletos", d:"Una interrupción o error durante el cierre puede dejar un reporte sin todos sus archivos.", r:"Revisar la salida y confirmar que existan y abran el HTML y las evidencias esperadas.", fw:"API WEB MOBILE TER_EMU"},
    {s:"Media", t:"Requisitos del PDF y video", d:"El PDF necesita Word en Windows y pywin32; el video WEB necesita FFmpeg de Playwright.", r:"Verificar los requisitos en cada equipo, también en los servidores de ejecución.", fw:"API WEB MOBILE TER_EMU"},
    {s:"Media", t:"Archivo anterior en un reporte", d:"Si falla la limpieza de evidencias o capturas, pueden quedar archivos de ejecuciones anteriores.", r:"Revisar advertencias y fechas; respaldar antes de cualquier limpieza autorizada.", fw:"API WEB MOBILE TER_EMU"},
    {s:"Media", t:"Ejecución automática no refleja siempre el fallo", d:"Los procesos existentes de API y WEB pueden terminar en éxito aun con pruebas fallidas.", r:"Revisar los resultados detallados y ajustar el control del proceso con el equipo técnico.", fw:"API WEB"},
    {s:"Media", t:"La comprobación no cubre todo", d:"Un caso omitido no valida una funcionalidad; API comprueba contenido en respuestas JSON.", r:"Acordar la cobertura necesaria y revisar los casos omitidos.", fw:"API WEB MOBILE TER_EMU"},
    {s:"Alta", t:"Emulador de terminal sin validar contra el host real", d:"TER_EMU se probó con un host simulado; los emuladores reales (IBM Personal Communications, p5250) y JT400 aún no se validaron contra un IBM i.", r:"Probar primero una pantalla sencilla en el ambiente real y ajustar posiciones y textos antes de ampliar los casos. Revisar la licencia de p5250 (GPLv3).", fw:"TER_EMU"},
    {s:"Media", t:"Las pantallas dependen del sistema", d:"Las posiciones de los campos y los textos de pantalla cambian entre sistemas o versiones y pueden romper los casos.", r:"Centralizar posiciones y textos en terminalObjects.py y revisarlos cuando cambie la aplicación.", fw:"TER_EMU"},
    {s:"Alta", t:"Claves de acceso al host", d:"Una clave escrita en el Excel puede quedar en el repositorio y en las evidencias.", r:"Usar %ENV:NOMBRE% en el Excel con variables de entorno o un almacén de secretos.", fw:"TER_EMU"}
  ],

  guia: {
    nota: "Guía de referencia alineada a las buenas prácticas de ISTQB (Certified Tester – Test Automation Engineer, CTAL-TAE) para decidir qué, cómo y con qué control automatizar las pruebas funcionales. Es un marco recomendado: cada organización lo adapta a su contexto.",
    estrategia: [
      {g:"Estrategia", c:"#2563eb", sub:"Qué automatizar, por qué y con qué resultado esperado",
       items:[
        {t:"1. Objetivos y beneficio esperado", s:"Para qué se automatiza",
         d:["Definir objetivos medibles: reducir el tiempo de regresión, ampliar la cobertura, dar retroalimentación más rápida, liberar al equipo de tareas repetitivas.",
            "Recordar que automatizar no elimina las pruebas manuales ni la exploración: las complementa.",
            "Acordar con el negocio cómo se medirá el éxito antes de comenzar (por ejemplo: horas de regresión ahorradas, defectos detectados antes de producción)."]},
        {t:"2. Qué SÍ conviene automatizar", s:"Criterios de selección",
         d:["Pruebas de regresión repetidas en cada versión y procesos críticos del negocio.",
            "Casos estables, con resultado esperado claro y datos controlables.",
            "Pruebas con muchas combinaciones de datos, o que se ejecutan en varios navegadores, dispositivos o ambientes.",
            "Verificaciones de humo (smoke) para saber en minutos si una versión es apta para seguir probándose.",
            "Casos de alto riesgo o de alta frecuencia de uso, donde un fallo tiene mucho impacto."]},
        {t:"3. Qué NO conviene automatizar (todavía)", s:"Evitar esfuerzo con poco retorno",
         d:["Funcionalidad que cambia constantemente o aún está en diseño.",
            "Pruebas que se harán una sola vez o muy pocas veces.",
            "Pruebas de usabilidad, apariencia o criterio humano, y pruebas exploratorias.",
            "Casos que dependen de factores no controlables (datos reales de terceros, servicios inestables) sin una alternativa de prueba.",
            "Casos cuyo costo de crear y mantener supera claramente el ahorro esperado."]},
        {t:"4. Priorización con base en riesgo y retorno", s:"Por dónde empezar",
         d:["Ordenar los candidatos según riesgo de negocio, frecuencia de ejecución, estabilidad, esfuerzo de construcción y ahorro esperado.",
            "Empezar con un piloto pequeño y de valor visible; ampliar por etapas con lo aprendido.",
            "Revisar la priorización cada cierto tiempo: lo que hoy es prioritario puede cambiar."]},
        {t:"5. Análisis de costo y beneficio (ROI)", s:"Justificar la inversión",
         d:["Considerar todos los costos: herramientas, construcción, datos, ambientes, ejecución y, sobre todo, el mantenimiento continuo.",
            "Comparar con el costo de ejecutar manualmente en cada ciclo. El beneficio crece con el número de repeticiones.",
            "Aceptar que el retorno no es inmediato: suele aparecer después de varias ejecuciones."]},
        {t:"6. Pirámide de pruebas y alcance funcional", s:"Dónde automatizar cada cosa",
         d:["Priorizar verificaciones rápidas y estables en los niveles más bajos (componentes y servicios/API) y reservar las pruebas por pantalla (WEB y MOBILE) para los flujos de negocio de extremo a extremo.",
            "Evitar depender solo de pruebas por pantalla: son más lentas y frágiles.",
            "En este proyecto: API para servicios, WEB para portales, MOBILE para aplicaciones móviles y TER_EMU para aplicaciones de pantalla negra (terminal AS400)."]},
        {t:"7. Preparación de la aplicación a probar", s:"Facilidad de ser probada",
         d:["Pedir al equipo de desarrollo que la aplicación sea fácil de probar: identificadores estables en pantalla, servicios accesibles y ambientes controlables.",
            "Revisar en conjunto riesgos como datos cambiantes, tiempos de respuesta variables, autenticación y dependencias externas.",
            "Definir quién habilita cada requisito y en qué plazo."]},
        {t:"8. Arquitectura y herramientas", s:"Una base sólida y reutilizable",
         d:["Basarse en una arquitectura de automatización genérica (en capas): casos de prueba, lógica de negocio, interacción técnica, datos y reportes.",
            "Elegir herramientas por su ajuste al contexto, soporte, costo y habilidades del equipo; no por moda.",
            "Reutilizar componentes comunes entre API, WEB, MOBILE y TER_EMU para reducir duplicidad.",
            "Valorar una prueba de concepto antes de comprometer una herramienta."]}
       ]},
      {g:"Gobierno", c:"#7c3aed", sub:"Quién decide, qué reglas se siguen y cómo se controla",
       items:[
        {t:"9. Roles y responsabilidades", s:"Cada persona sabe qué le corresponde",
         d:["Líder de calidad o de automatización: dirección, prioridades y alineación con el negocio.",
            "Ingeniero de automatización (Test Automation Engineer): diseña, construye y mantiene la solución.",
            "Analista de pruebas / QA funcional: define los casos y el resultado esperado.",
            "Responsable del producto o negocio: aprueba la cobertura y acepta los resultados.",
            "Desarrollo y operaciones: facilitan ambientes, accesos y facilidad de prueba.",
            "Seguridad: valida el manejo de datos y credenciales."]},
        {t:"10. Estándares y buenas prácticas", s:"Trabajar de forma consistente",
         d:["Guía de estilo y de nombres para casos, pasos y datos; casos pequeños, independientes y con un propósito claro.",
            "Revisión por pares del código y de los casos antes de incorporarlos.",
            "Control de versiones con ramas, solicitudes de revisión y trazabilidad hacia los requisitos.",
            "Documentación mínima, actualizada y fácil de entender."]},
        {t:"11. Criterios de entrada y salida", s:"Cuándo un caso es apto para automatizarse y para ejecutarse",
         d:["Para automatizar: flujo manual estable, resultado esperado definido, datos disponibles y ambiente accesible.",
            "Para ejecutar: versión desplegada, datos preparados y ambiente verificado.",
            "Para aceptar un caso nuevo: revisado, estable en ejecuciones repetidas y documentado."]},
        {t:"12. Gestión de datos, ambientes y accesos", s:"Proteger la información",
         d:["Usar datos de prueba autorizados; nunca información personal real sin autorización.",
            "Guardar credenciales en un almacén seguro (por ejemplo, un gestor de secretos), no en archivos del proyecto.",
            "Limitar quién ve, copia y conserva las evidencias (documentos, capturas y videos).",
            "Mantener ambientes estables y separados del de producción."]},
        {t:"13. Métricas e indicadores", s:"Cómo saber si la automatización aporta valor",
         d:["Cobertura: qué parte de lo prioritario está automatizada.",
            "Resultados: porcentaje de casos aprobados, fallidos y omitidos.",
            "Confiabilidad: fallos que no son defectos reales (falsos positivos) y casos inestables.",
            "Eficiencia: tiempo de ejecución y horas manuales ahorradas.",
            "Mantenimiento: esfuerzo dedicado a corregir pruebas por cambios en la aplicación.",
            "Efectividad: defectos encontrados por la automatización antes de producción.",
            "Usar los indicadores para decidir y mejorar, no para evaluar personas."]},
        {t:"14. Riesgos de la automatización", s:"Anticiparse a los problemas habituales",
         d:["Expectativas irreales (esperar que todo se automatice o que no haya mantenimiento).",
            "Casos frágiles que fallan sin que exista un defecto real y restan confianza.",
            "Dependencia de pocas personas o de una sola herramienta.",
            "Resultados que se ignoran o no se revisan.",
            "Exposición de datos sensibles en evidencias.",
            "Mitigar con un piloto, revisión continua, rotación de conocimiento y reglas claras de datos."]}
       ]},
      {g:"Operación", c:"#059669", sub:"Cómo se construye, ejecuta, revisa y mejora día a día",
       items:[
        {t:"15. Ciclo de vida de una prueba automatizada", s:"De la idea a la ejecución",
         d:["Seleccionar el caso, diseñarlo, construirlo, revisarlo, estabilizarlo y ponerlo en ejecución regular.",
            "Retirar o rediseñar los casos que dejan de aportar valor.",
            "Mantener trazabilidad entre requisito, caso automatizado y resultado."]},
        {t:"16. Integración con el desarrollo (CI/CD)", s:"Retroalimentación continua",
         d:["Ejecutar un grupo breve de verificaciones de humo con cada versión y la regresión completa de forma programada (por ejemplo, cada noche).",
            "Definir qué resultado detiene una entrega y quién decide.",
            "Confirmar que el proceso automático refleje correctamente los fallos; hoy API y WEB pueden terminar en éxito aun con pruebas fallidas."]},
        {t:"17. Ejecución y reportes", s:"Resultados entendibles",
         d:["Cada ejecución genera un reporte HTML con el detalle de aprobados, fallidos y omitidos.",
            "Evidencias por caso: documentos Word y PDF y, en WEB, video de la página; en TER_EMU, imágenes de la pantalla del terminal.",
            "Reportar a la gerencia en lenguaje de negocio: estado, riesgos y tendencia."]},
        {t:"18. Análisis de fallos", s:"Distinguir defecto de problema de la prueba",
         d:["Ante un fallo, revisar si es un defecto real, un problema de datos o ambiente, o un caso mal mantenido.",
            "Registrar los defectos reales con su evidencia y dar seguimiento hasta su cierre.",
            "Corregir de inmediato los casos inestables; un caso en el que no se confía debe aislarse."]},
        {t:"19. Mantenimiento", s:"El costo que no se ve al inicio",
         d:["Reservar tiempo continuo para actualizar casos ante cambios en la aplicación.",
            "Reducir el mantenimiento con diseño modular, datos separados de los casos y componentes reutilizables.",
            "Actualizar periódicamente herramientas y dependencias, con pruebas de que nada se rompe."]},
        {t:"20. Mejora continua", s:"Revisar y ajustar",
         d:["Revisión periódica de indicadores, cobertura, casos inestables y costos.",
            "Compartir lecciones aprendidas y capacitar al equipo.",
            "Ajustar la estrategia cuando cambian el negocio, la tecnología o los riesgos."]},
        {t:"21. Adopción y capacitación", s:"Un equipo preparado",
         d:["Formar a los analistas y al personal técnico en las prácticas y la herramienta.",
            "Dejar documentado cómo ejecutar, revisar y ampliar las pruebas.",
            "Evitar que el conocimiento dependa de una sola persona."]}
       ]}
    ],
    pasos: [],
    casos: {
      API:["Definir la solicitud, respuesta esperada y datos de prueba.","El equipo técnico actualiza el Excel y los casos necesarios.","Revisar el reporte y los documentos por servicio."],
      WEB:["Definir las acciones y resultados esperados en la página.","El equipo técnico prepara datos, casos y acciones.","Decidir si se necesita video y controlar el acceso a las evidencias."],
      MOBILE:["Definir el flujo y el dispositivo o emulador.","El equipo técnico prepara los datos, la conexión y los casos.","Revisar el reporte, los documentos y las capturas."],
      TER_EMU:["Definir la url de inicio, las pantallas, los campos y el resultado esperado de cada pantalla.","El equipo técnico prepara el Excel, las posiciones de pantalla y los casos; las claves se toman de variables de entorno, no del Excel.","Probar primero con el host simulado y luego con el emulador real; revisar las imágenes de pantalla y controlar el acceso a las evidencias."]
    }
  }
};
