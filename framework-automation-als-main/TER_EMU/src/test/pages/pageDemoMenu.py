from src.test.library.excel_reader import data
from src.test.library.util_ter import UTIL_TER
import src.test.library.word_generate as generateWord
import src.test.pages.Objects.excelObjects as excelObjects
import src.test.pages.Objects.terminalObjects as pantallas


class demoMenu:
    """Inicia sesión y navega por el menú principal escribiendo una opción en la línea de comandos."""

    def __init__(self, context):
        self.context = context

    def get_data(self):
        return data(excelObjects.nombreExcel, excelObjects.nombreMenu)

    def fila(self, datos):
        return self.get_data()[int(datos)-1]

    def lecturaexcel(self, datos):
        return self.fila(datos)[excelObjects.columnEjecucion]

    def inicializarWord(self, datos):
        fila = self.fila(datos)
        generateWord.generate_word_from_table(fila[excelObjects.columnURL], fila[excelObjects.columnUsuario],
                                              fila.get(excelObjects.columnEscenario, ""), fila[excelObjects.columnMensaje])

    def evidencia(self, texto):
        generateWord.send_text(texto)
        img_name = generateWord.add_image_to_word(self.context.terminal)
        self.context.nameImg.append(img_name)

    def iniciar_sesion(self, datos):
        """Abre la aplicación, ingresa usuario y clave y espera el menú principal."""
        fila = self.fila(datos)
        terminal = self.context.terminal
        terminal.conectar(fila[excelObjects.columnURL])
        terminal.esperar_texto(pantallas.SIGNON_TITULO)
        terminal.campo(*pantallas.SIGNON_USUARIO[:2], fila[excelObjects.columnUsuario], pantallas.SIGNON_USUARIO[2])
        terminal.campo(*pantallas.SIGNON_CLAVE[:2], UTIL_TER.resolver_secreto(fila[excelObjects.columnPassword]), pantallas.SIGNON_CLAVE[2])
        self.evidencia("Se ingresan usuario y clave")
        terminal.enter()
        terminal.esperar_texto(pantallas.MENU_TITULO)
        self.evidencia("Se muestra el menú principal")

    def ejecutar_opcion(self, datos):
        opcion = self.fila(datos)[excelObjects.columnOpcion]
        fila, columna, largo = pantallas.MENU_COMANDO
        self.context.terminal.campo(fila, columna, opcion, largo)
        self.evidencia(f"Se escribe la opción {opcion}")
        self.context.terminal.enter()

    def verificarPantalla(self, datos):
        esperado = self.fila(datos)[excelObjects.columnMensaje]
        try:
            self.context.terminal.esperar_texto(esperado)
            UTIL_TER.resaltar_texto(self.context.terminal, esperado)
            self.evidencia(f"Se muestra la pantalla esperada: {esperado}")
        except Exception:
            self.evidencia(f"NO se muestra la pantalla esperada: {esperado}")
            raise
