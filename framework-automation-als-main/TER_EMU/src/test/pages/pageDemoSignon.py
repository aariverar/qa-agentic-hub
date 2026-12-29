from src.test.library.excel_reader import data
from src.test.library.util_ter import UTIL_TER
import src.test.library.word_generate as generateWord
import src.test.pages.Objects.excelObjects as excelObjects
import src.test.pages.Objects.terminalObjects as pantallas


class demoSignon:
    """Pantalla Sign On de un IBM i: abre la aplicación con la url del Excel, ingresa usuario y clave y verifica el resultado."""

    def __init__(self, context):
        self.context = context

    def get_data(self):
        return data(excelObjects.nombreExcel, excelObjects.nombreSignon)

    def fila(self, datos):
        return self.get_data()[int(datos)-1]

    def lecturaexcel(self, datos):
        return self.fila(datos)[excelObjects.columnEjecucion]

    def lecturaexcel_escenario(self, datos):
        return self.fila(datos)[excelObjects.columnEscenario]

    def inicializarWord(self, datos):
        fila = self.fila(datos)
        generateWord.generate_word_from_table(fila[excelObjects.columnURL], fila[excelObjects.columnUsuario],
                                              fila.get(excelObjects.columnEscenario, ""), fila[excelObjects.columnMensaje])

    def evidencia(self, texto):
        generateWord.send_text(texto)
        img_name = generateWord.add_image_to_word(self.context.terminal)
        self.context.nameImg.append(img_name)

    def abrir_URL(self, datos):
        url = self.fila(datos)[excelObjects.columnURL]
        destino = self.context.terminal.conectar(url)
        self.context.terminal.esperar_texto(pantallas.SIGNON_TITULO)
        self.evidencia("Se ingresa a la aplicación")
        print(f"Se abre correctamente la sesión con {destino.host}:{destino.puerto}")

    def ingresaUsuario(self, datos):
        usuario = self.fila(datos)[excelObjects.columnUsuario]
        fila, columna, largo = pantallas.SIGNON_USUARIO
        self.context.terminal.campo(fila, columna, usuario, largo)
        self.evidencia("Se ingresa usuario")
        print("Se escribe correctamente el usuario: " + usuario)

    def ingresaClave(self, datos):
        clave = UTIL_TER.resolver_secreto(self.fila(datos)[excelObjects.columnPassword])
        fila, columna, largo = pantallas.SIGNON_CLAVE
        self.context.terminal.campo(fila, columna, clave, largo)
        self.evidencia("Se ingresa clave")

    def presionaEnter(self):
        self.evidencia("Se presiona Enter")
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
