"""Emulador simulado de un IBM i (AS/400): sirve para probar el framework completo sin un host real.

Simula una pantalla de Sign On y un menú principal con campos, cursor, TAB, ENTER, F3 y mensajes de error del estilo del
sistema (CPF1107...). Las credenciales son solo de demostración: usuario DEMOUSR y clave DEMOPASS.
La url de inicio es `fake://nombre-del-sistema`.
"""
from src.test.library.terminal import Pantalla, TerminalError, TerminalSession

FILAS, COLUMNAS = 24, 80
USUARIOS_DEMO = {"DEMOUSR": "DEMOPASS"}


def punteado(texto, ancho=36):
    """'User . . . . .' ocupando exactamente `ancho` columnas (el campo empieza justo después, en la columna 53)."""
    cadena = f"{texto} "
    while len(cadena) < ancho:
        cadena += ". "
    return cadena[:ancho]


class _Campo:
    def __init__(self, nombre, fila, columna, largo, oculto=False):
        self.nombre, self.fila, self.columna, self.largo, self.oculto = nombre, fila, columna, largo, oculto
        self.valor = ""

    def contiene(self, fila, columna):
        return fila == self.fila and self.columna <= columna < self.columna + self.largo


class _Host:
    """Máquina de estados mínima del sistema simulado."""

    def __init__(self, sistema):
        self.sistema = sistema.upper()[:10] or "DEMO400"
        self.cursor = (1, 1)
        self.mensaje = ""
        self.usuario = ""
        self.ir_a_signon()

    # --- pantallas ---------------------------------------------------------------------------------------------------
    def ir_a_signon(self):
        self.estado = "signon"
        self.usuario = ""
        self.mensaje = ""
        self.campos = [_Campo("usuario", 6, 53, 10), _Campo("clave", 7, 53, 10, oculto=True), _Campo("programa", 9, 53, 10),
                       _Campo("menu", 10, 53, 10), _Campo("biblioteca", 11, 53, 10)]
        self.cursor = (6, 53)

    def ir_a_menu(self, titulo="MAIN", opciones=None):
        self.estado = "menu"
        self.titulo = titulo
        self.opciones = opciones or [("1", "User tasks"), ("2", "Office tasks"), ("3", "General system tasks"),
                                     ("4", "Files, libraries, and folders"), ("5", "Programming"), ("90", "Sign off")]
        self.campos = [_Campo("comando", 20, 7, 66)]
        self.cursor = (20, 7)

    def lineas(self):
        pantalla = [" " * COLUMNAS for _ in range(FILAS)]

        def poner(fila, columna, texto):
            linea = pantalla[fila - 1]
            pantalla[fila - 1] = (linea[:columna - 1] + texto + linea[columna - 1 + len(texto):])[:COLUMNAS]

        if self.estado == "signon":
            poner(1, 36, "Sign On")
            poner(3, 49, f"System . . . . . :   {self.sistema}")
            poner(4, 49, "Subsystem . . . . :   QINTER")
            poner(5, 49, "Display . . . . . :   QPADEV0001")
            poner(6, 17, punteado("User"))
            poner(7, 17, punteado("Password"))
            poner(9, 17, punteado("Program/procedure"))
            poner(10, 17, punteado("Menu"))
            poner(11, 17, punteado("Current library"))
            poner(22, 2, "(C) COPYRIGHT IBM CORP. 1980, 2024.  (simulación para pruebas)")
        else:
            poner(1, 2, self.titulo)
            poner(1, 30, "IBM i Main Menu" if self.titulo == "MAIN" else f"IBM i {self.titulo} Menu")
            poner(2, 58, f"System:   {self.sistema}")
            poner(4, 2, "Select one of the following:")
            for indice, (numero, texto) in enumerate(self.opciones):
                poner(6 + indice, 7, f"{numero.rjust(2)}. {texto}")
            poner(19, 2, "Selection or command")
            poner(20, 2, "===>")
            poner(22, 2, "F3=Exit   F4=Prompt   F9=Retrieve   F12=Cancel   F13=Information Assistant")
        for campo in self.campos:
            # Un campo oculto (clave) no muestra lo escrito, como en un 5250 real.
            valor = "" if campo.oculto else campo.valor
            poner(campo.fila, campo.columna, valor.ljust(campo.largo, "_" if not campo.oculto else " "))
        if self.mensaje:
            poner(24, 1, self.mensaje[:COLUMNAS])
        return pantalla

    # --- teclado -----------------------------------------------------------------------------------------------------
    def campo_en_cursor(self):
        return next((campo for campo in self.campos if campo.contiene(*self.cursor)), None)

    def escribir(self, texto):
        campo = self.campo_en_cursor()
        if campo is None:
            raise TerminalError(f"Teclado bloqueado: el cursor {self.cursor} no está en un campo de entrada.")
        desplazamiento = self.cursor[1] - campo.columna
        valor = campo.valor.ljust(desplazamiento)[:desplazamiento] + texto
        campo.valor = (valor + campo.valor[len(valor):])[:campo.largo]
        nueva = min(self.cursor[1] + len(texto), campo.columna + campo.largo - 1)
        self.cursor = (self.cursor[0], nueva)
        self.mensaje = ""

    def borrar_hasta_fin(self):
        campo = self.campo_en_cursor()
        if campo is not None:
            campo.valor = campo.valor[:self.cursor[1] - campo.columna]

    def tabular(self, atras=False):
        orden = sorted(self.campos, key=lambda campo: (campo.fila, campo.columna))
        actual = self.campo_en_cursor()
        indice = orden.index(actual) if actual in orden else -1
        siguiente = orden[(indice + (-1 if atras else 1)) % len(orden)]
        self.cursor = (siguiente.fila, siguiente.columna)

    def tecla(self, tecla):
        if tecla == "TAB":
            self.tabular()
        elif tecla == "BACKTAB":
            self.tabular(atras=True)
        elif tecla == "RESET":
            self.mensaje = ""
        elif tecla == "ERASEEOF":
            self.borrar_hasta_fin()
        elif tecla == "F3" and self.estado == "menu":
            self.ir_a_signon()
        elif tecla == "F12" and self.estado == "menu" and self.titulo != "MAIN":
            self.ir_a_menu()
        elif tecla == "ENTER":
            self._enter()

    def _enter(self):
        valores = {campo.nombre: campo.valor.strip() for campo in self.campos}
        if self.estado == "signon":
            usuario, clave = valores["usuario"].upper(), valores["clave"]
            if not usuario:
                self.mensaje = "CPF1107 - Password not correct for user profile ."
            elif usuario not in USUARIOS_DEMO:
                self.mensaje = f"CPF1120 - User {usuario} does not exist."
            elif USUARIOS_DEMO[usuario] != clave.upper():
                self.mensaje = f"CPF1107 - Password not correct for user profile {usuario}."
            else:
                self.usuario = usuario
                self.ir_a_menu()
            return
        comando = valores["comando"].upper()
        if comando in {"90", "SIGNOFF"}:
            self.ir_a_signon()
        elif comando == "1" and self.titulo == "MAIN":
            self.ir_a_menu("USER", [("1", "Display sign-on information"), ("2", "Change your password"), ("90", "Sign off")])
        elif comando in {"", "GO MAIN"}:
            self.ir_a_menu()
        else:
            for campo in self.campos:
                campo.valor = ""
            self.mensaje = f"CPD0030 - Selection or command {comando} is not valid."


class FakeSession(TerminalSession):
    def __init__(self, config=None):
        super().__init__(config)
        self._host = None
        self._abierta = False

    @property
    def conectada(self):
        return self._abierta

    def _conectar(self, destino):
        if destino.protocolo != "fake":
            raise TerminalError("El emulador «fake» solo acepta urls fake://nombre. Cambia emulator= en terminal.properties para un host real.")
        self._host = _Host(destino.host)
        self._abierta = True

    def _desconectar(self):
        self._abierta = False

    def _requiere_conexion(self):
        if not self._abierta:
            raise TerminalError("No hay conexión con el host: la sesión no se abrió o ya se cerró.")

    def pantalla(self):
        self._requiere_conexion()
        return Pantalla(self._host.lineas(), cursor=self._host.cursor, ocultos=[(c.fila, c.columna, c.largo) for c in self._host.campos if c.oculto])

    def _escribir(self, texto):
        self._requiere_conexion()
        self._host.escribir(texto)

    def _mover(self, fila, columna):
        self._requiere_conexion()
        if not (1 <= fila <= FILAS and 1 <= columna <= COLUMNAS):
            raise TerminalError(f"La posición ({fila},{columna}) está fuera de la pantalla de {FILAS}x{COLUMNAS}.")
        self._host.cursor = (fila, columna)

    def _tecla(self, tecla):
        self._requiere_conexion()
        self._host.tecla(tecla)
