"""Emulador IBM Personal Communications (PCOMM) por su interfaz COM «autECL» (requiere Windows, pywin32 y PCOMM instalado).

La sesión (host, puerto, TLS, tipo de pantalla) ya está definida en el perfil de PCOMM; la url de inicio es `pcomm://A`, donde A es
el nombre corto de la sesión (por ejemplo A, B...). Si indicas `pcomm_profile=` en terminal.properties, el hub abre ese perfil
(.ws) y lo cierra al terminar; si la sesión ya estaba abierta, se usa y se deja abierta.
No se pudo validar contra PCOMM en este entorno: prueba primero con una pantalla sencilla.
"""
from src.test.library.terminal import Pantalla, TerminalError, TerminalSession, normalizar_tecla

MNEMONICOS = {"ENTER": "[enter]", "TAB": "[tab]", "BACKTAB": "[backtab]", "PAGEUP": "[pageup]", "PAGEDOWN": "[pagedown]",
              "RESET": "[reset]", "ERASEEOF": "[eraseeof]", "FIELDEXIT": "[fldext]", "HOME": "[home]", "ATTN": "[attn]", "CLEAR": "[clear]"}


class PcommSession(TerminalSession):
    def __init__(self, config=None):
        super().__init__(config)
        self._sesion = None
        self._ps = None
        self._oia = None
        self._abierta = False
        self._iniciada_por_nosotros = None

    @property
    def conectada(self):
        return self._abierta

    def _conectar(self, destino):
        try:
            import win32com.client
        except ImportError as error:
            raise TerminalError("Falta pywin32 (pip install pywin32) o no es Windows: el emulador pcomm usa COM.") from error
        nombre = (destino.host if destino.protocolo == "pcomm" else self.config.get("pcomm_session") or "A").upper()
        perfil = self.config.get("pcomm_profile")
        try:
            if perfil:
                gestor = win32com.client.Dispatch("PCOMM.autECLConnMgr")
                gestor.StartConnection(f"profile={perfil} connname={nombre} windowstate=min")
                self._iniciada_por_nosotros = nombre
            self._sesion = win32com.client.Dispatch("PCOMM.autECLSession")
            self._sesion.SetConnectionByName(nombre)
            self._ps = self._sesion.autECLPS
            self._oia = self._sesion.autECLOIA
        except Exception as error:
            raise TerminalError(f"No se pudo abrir la sesión «{nombre}» de IBM Personal Communications ({error}). "
                                "Comprueba que PCOMM está instalado y que la sesión existe.") from error
        self._abierta = True

    def _desconectar(self):
        try:
            if self._iniciada_por_nosotros:
                import win32com.client
                win32com.client.Dispatch("PCOMM.autECLConnMgr").StopConnection(f"connname={self._iniciada_por_nosotros} saveprofile=no")
        finally:
            self._abierta = False

    def esperar_pantalla(self):
        segundos = int(float(self.config.get("timeout", 20)) * 1000)
        try:
            self._oia.WaitForAppAvailable(segundos)
            self._oia.WaitForInputReady(segundos)
        except Exception as error:
            raise TerminalError(f"El teclado del host no se desbloqueó a tiempo ({error}).") from error

    def pantalla(self):
        filas, columnas = int(self._ps.NumRows), int(self._ps.NumCols)
        texto = str(self._ps.GetText(1, 1, filas * columnas))
        lineas = [texto[indice * columnas:(indice + 1) * columnas] for indice in range(filas)]
        return Pantalla(lineas, cursor=(int(self._ps.CursorPosRow), int(self._ps.CursorPosCol)))

    def _escribir(self, texto):
        # SetText evita escapar los caracteres «[» y «@», que SendKeys interpreta como teclas.
        fila, columna = int(self._ps.CursorPosRow), int(self._ps.CursorPosCol)
        self._ps.SetText(texto, fila, columna)
        self._ps.SetCursorPos(fila, min(columna + len(texto), int(self._ps.NumCols)))

    def _mover(self, fila, columna):
        self._ps.SetCursorPos(fila, columna)

    def _tecla(self, tecla):
        tecla = normalizar_tecla(tecla)
        self._ps.SendKeys(MNEMONICOS.get(tecla) or f"[pf{int(tecla[1:])}]")
