"""Capa común de terminal (5250 / pantalla negra): una sola interfaz y varios emuladores intercambiables.

Los pages y steps del framework solo conocen `TerminalSession`; qué emulador hay detrás (p5250, IBM Personal Communications,
una simulación para pruebas) se elige en `terminal.properties` y no cambia ningún page.
"""
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from time import monotonic, sleep
from urllib.parse import parse_qs, urlparse


class TerminalError(Exception):
    """Error al hablar con el host (conexión, pantalla bloqueada, texto que no aparece...)."""


# Teclas que entienden todos los emuladores (en minúsculas o mayúsculas, con o sin corchetes).
TECLAS = {"ENTER", "TAB", "BACKTAB", "PAGEUP", "PAGEDOWN", "RESET", "ERASEEOF", "FIELDEXIT", "HOME", "ATTN", "CLEAR"}
TECLAS |= {f"F{n}" for n in range(1, 25)}


def normalizar_tecla(tecla):
    """'[F3]', 'f3', 'Enter' -> 'F3', 'ENTER'. Rechaza lo que no sea una tecla conocida."""
    limpia = re.sub(r"[\[\]\s]", "", str(tecla)).upper()
    limpia = {"PF3": "F3", "RE-PAG": "PAGEUP", "AV-PAG": "PAGEDOWN", "ROLLUP": "PAGEDOWN", "ROLLDOWN": "PAGEUP"}.get(limpia, limpia)
    match = re.fullmatch(r"PF(\d{1,2})", limpia)
    if match:
        limpia = f"F{int(match.group(1))}"
    if limpia not in TECLAS:
        raise TerminalError(f"Tecla no soportada: {tecla!r}. Usa ENTER, TAB, BACKTAB, PAGEUP, PAGEDOWN, RESET, ERASEEOF, F1..F24.")
    return limpia


@dataclass
class Destino:
    """Dónde conectarse: sale de la «url» de inicio de la aplicación que se escribe en el Excel."""
    protocolo: str = "tn5250"
    host: str = ""
    puerto: int = 23
    tls: bool = False
    dispositivo: str = ""
    codepage: str = ""
    modelo: str = ""
    original: str = ""


def parsear_url(url, defecto=None):
    """Acepta `tn5250://host[:puerto]`, `tn5250s://host` (TLS, puerto 992), `tn3270://...`, `telnet://...`, `fake://nombre`,
    `pcomm://A` (sesión ya configurada en IBM Personal Communications) o `host[:puerto]`.

    Parámetros opcionales en la consulta: `?device=QPADEV0001&codepage=cp037&model=3179-2`.
    """
    texto = str(url or "").strip()
    if not texto:
        raise TerminalError("La url de inicio de la aplicación está vacía. Escribe el host, por ejemplo tn5250://as400.empresa.com:23")
    if "://" not in texto:
        texto = f"tn5250://{texto}"
    partes = urlparse(texto)
    protocolo = partes.scheme.lower()
    if protocolo not in {"tn5250", "tn5250s", "tn3270", "tn3270s", "telnet", "telnets", "fake", "pcomm"}:
        raise TerminalError(f"Protocolo no soportado en la url: {protocolo}://")
    if not partes.hostname:
        raise TerminalError(f"La url no tiene host: {url!r}")
    tls = protocolo.endswith("s") and protocolo not in {"fake", "pcomm"}
    base = defecto or {}
    puerto = partes.port or (992 if tls else int(base.get("port") or 23))
    consulta = {clave.lower(): valores[0] for clave, valores in parse_qs(partes.query).items()}
    return Destino(
        protocolo=protocolo, host=partes.hostname, puerto=puerto, tls=tls,
        dispositivo=consulta.get("device", base.get("device", "")), codepage=consulta.get("codepage", base.get("codepage", "")),
        modelo=consulta.get("model", base.get("model", "")), original=str(url),
    )


class Pantalla:
    """Foto de la pantalla: filas de texto (24x80 o 27x132) y posición del cursor (base 1, como en el host)."""

    def __init__(self, lineas, cursor=(1, 1), ocultos=()):
        self.lineas = [str(linea) for linea in lineas]
        self.filas = len(self.lineas)
        self.columnas = max((len(linea) for linea in self.lineas), default=0)
        self.lineas = [linea.ljust(self.columnas) for linea in self.lineas]
        self.cursor = cursor
        # Rectángulos (fila, columna, largo) de campos que no deben mostrarse (claves).
        self.ocultos = tuple(ocultos)

    @property
    def texto(self):
        return "\n".join(self.lineas)

    def leer(self, fila, columna, largo):
        self._validar(fila, columna)
        return self.lineas[fila - 1][columna - 1:columna - 1 + largo]

    def contiene(self, texto, ignorar_mayusculas=True):
        return self.buscar(texto, ignorar_mayusculas) is not None

    def buscar(self, texto, ignorar_mayusculas=True):
        """(fila, columna) de la primera aparición, o None."""
        objetivo = texto.lower() if ignorar_mayusculas else texto
        for indice, linea in enumerate(self.lineas, 1):
            hallada = (linea.lower() if ignorar_mayusculas else linea).find(objetivo)
            if hallada >= 0:
                return indice, hallada + 1
        return None

    def _validar(self, fila, columna):
        if not (1 <= fila <= self.filas and 1 <= columna <= self.columnas):
            raise TerminalError(f"La posición ({fila},{columna}) está fuera de la pantalla de {self.filas}x{self.columnas}.")

    def __str__(self):
        return self.texto


class TerminalSession(ABC):
    """Contrato que cumple cada emulador. Las posiciones son (fila, columna) con base 1."""

    def __init__(self, config=None):
        self.config = config or {}
        self.destino = None
        # Zonas resaltadas para la próxima captura: se limpian cuando la pantalla cambia (igual que el resaltado en WEB).
        self.resaltados = []

    # --- lo que implementa cada emulador -------------------------------------------------------------------------------
    @abstractmethod
    def _conectar(self, destino): ...

    @abstractmethod
    def _desconectar(self): ...

    @abstractmethod
    def pantalla(self):
        """Devuelve la `Pantalla` actual."""

    @abstractmethod
    def _escribir(self, texto): ...

    @abstractmethod
    def _mover(self, fila, columna): ...

    @abstractmethod
    def _tecla(self, tecla): ...

    @property
    @abstractmethod
    def conectada(self): ...

    # --- API que usan los pages ----------------------------------------------------------------------------------------
    def conectar(self, url):
        self.destino = parsear_url(url, self.config)
        self._conectar(self.destino)
        self.resaltados.clear()
        self.esperar_pantalla()
        return self.destino

    def desconectar(self):
        if self.conectada:
            self._desconectar()

    def escribir(self, texto, fila=None, columna=None):
        """Escribe en el campo bajo el cursor, o en (fila, columna) si se indican."""
        if fila is not None:
            self._mover(fila, columna or 1)
        self.resaltados.clear()
        self._escribir(str(texto))

    def campo(self, fila, columna, texto, largo=None):
        """Escribe `texto` en el campo que empieza en (fila, columna), borrando antes lo que tuviera."""
        self._mover(fila, columna)
        self._tecla("ERASEEOF")
        self.resaltados.clear()
        self._escribir(str(texto))
        if largo:
            self.resaltar(fila, columna, largo)

    def tecla(self, tecla):
        self.resaltados.clear()
        self._tecla(normalizar_tecla(tecla))
        self.esperar_pantalla()

    def enter(self):
        self.tecla("ENTER")

    def leer(self, fila, columna, largo):
        return self.pantalla().leer(fila, columna, largo)

    def contiene(self, texto, ignorar_mayusculas=True):
        return self.pantalla().contiene(texto, ignorar_mayusculas)

    def resaltar(self, fila, columna, largo):
        """Marca una zona para que aparezca resaltada en la próxima captura (evidencia)."""
        self.resaltados.append((fila, columna, largo))

    def resaltar_texto(self, texto):
        """Resalta el texto si está en pantalla y devuelve su posición."""
        posicion = self.pantalla().buscar(texto)
        if posicion:
            self.resaltar(posicion[0], posicion[1], len(texto))
        return posicion

    def esperar_pantalla(self):
        """Los emuladores con reloj propio (OIA) sobrescriben esto para esperar a que el teclado se desbloquee."""
        return None

    def esperar_texto(self, texto, segundos=None, fila=None, columna=None):
        """Espera hasta que el texto aparezca (en cualquier lugar, o en (fila, columna) si se indica)."""
        limite = monotonic() + float(segundos if segundos is not None else self.config.get("timeout", 20))
        while True:
            pantalla = self.pantalla()
            if fila is not None:
                if texto.lower() in pantalla.leer(fila, columna or 1, len(texto)).lower():
                    return pantalla
            elif pantalla.contiene(texto):
                return pantalla
            if monotonic() >= limite:
                raise TerminalError(f"No apareció «{texto}» en la pantalla. Pantalla actual:\n{pantalla}")
            sleep(0.2)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.desconectar()


def crear_sesion(config):
    """Crea el emulador indicado en terminal.properties (`emulator=`). Los emuladores se importan solo si se usan."""
    nombre = str(config.get("emulator", "fake")).strip().lower()
    if nombre == "fake":
        from src.test.library.backends.fake_backend import FakeSession
        return FakeSession(config)
    if nombre == "p5250":
        from src.test.library.backends.p5250_backend import P5250Session
        return P5250Session(config)
    if nombre in {"pcomm", "pcsws"}:
        from src.test.library.backends.pcomm_backend import PcommSession
        return PcommSession(config)
    raise TerminalError(f"Emulador desconocido en terminal.properties: {nombre!r}. Usa fake, p5250 o pcomm.")
