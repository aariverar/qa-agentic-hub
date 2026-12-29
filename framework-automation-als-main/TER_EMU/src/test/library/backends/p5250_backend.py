"""Emulador p5250 (librería Python sobre s3270/ws3270).

Requisitos: `pip install -r requirements-5250.txt` y el binario `ws3270.exe` (Windows) o `s3270` (Linux) del paquete x3270;
indica su ruta en `terminal.properties` (`s3270_path=`). Ojo: p5250 es GPLv3 y se apoya en el motor 3270 de x3270; compruébalo contra
tu host antes de adoptarlo (no se pudo validar sin un IBM i real) y revisa su licencia si vas a distribuir el producto.
"""
from src.test.library.terminal import TerminalError, TerminalSession, Pantalla, normalizar_tecla


class P5250Session(TerminalSession):
    def __init__(self, config=None):
        super().__init__(config)
        self._cliente = None
        self._abierta = False

    @property
    def conectada(self):
        return self._abierta

    def _conectar(self, destino):
        try:
            from p5250 import P5250Client
        except ImportError as error:
            raise TerminalError("Falta la librería p5250. Ejecuta: pip install -r requirements-5250.txt") from error
        self._cliente = P5250Client(
            hostName=destino.host, hostPort=str(destino.puerto), modelName=destino.modelo or self.config.get("model") or "3279-2",
            enableTLS="yes" if destino.tls else "no", verifyCert="yes" if str(self.config.get("verify_cert", "yes")).lower() == "yes" else "no",
            codePage=destino.codepage or self.config.get("code_page") or "cp037", path=self.config.get("s3270_path") or None,
            timeoutInSec=int(self.config.get("timeout", 20)), luName=destino.dispositivo or None)
        try:
            self._cliente.connect()
        except Exception as error:
            raise TerminalError(f"No se pudo conectar con {destino.host}:{destino.puerto} usando p5250 ({error}). "
                                "Comprueba la red, el puerto y la ruta de s3270_path.") from error
        self._abierta = True

    def _desconectar(self):
        try:
            self._cliente.disconnect()
            self._cliente.endSession()
        finally:
            self._abierta = False

    def pantalla(self):
        texto = self._cliente.getScreen()
        lineas = str(texto).splitlines() or [""]
        return Pantalla(lineas)

    def _escribir(self, texto):
        self._cliente.sendText(texto)

    def _mover(self, fila, columna):
        # p3270 usa coordenadas con base 0; el framework usa base 1 como el host.
        self._cliente.moveTo(fila - 1, columna - 1)

    def _tecla(self, tecla):
        tecla = normalizar_tecla(tecla)
        cliente = self._cliente
        if tecla == "ENTER":
            cliente.sendEnter()
        elif tecla == "TAB":
            cliente.sendTab()
        elif tecla == "BACKTAB":
            cliente.sendBackTab()
        elif tecla == "ERASEEOF":
            cliente.delField()
        elif tecla == "PAGEUP":
            cliente.rollDown()
        elif tecla == "PAGEDOWN":
            cliente.rollUp()
        elif tecla == "RESET":
            cliente.errorReset()
        elif tecla.startswith("F"):
            cliente.sendF(int(tecla[1:]))
        else:
            raise TerminalError(f"p5250 no soporta la tecla {tecla}.")
