r"""Comprobaciones rápidas de la librería de terminal contra el host simulado (sin conexión):
    TER_EMU\.venv\Scripts\python.exe TER_EMU\selftest.py   (funciona desde cualquier carpeta)
Falla con AssertionError si algo se rompe; imprime OK al final. También muestra qué falta para usar p5250 o pcomm."""
import os
import sys
RAIZ = os.path.dirname(os.path.abspath(__file__))
os.chdir(RAIZ)
sys.path.insert(0, RAIZ)
from src.test.library.terminal import TerminalError, crear_sesion, normalizar_tecla, parsear_url
from src.test.library.util_ter import UTIL_TER

# url de inicio
d = parsear_url("tn5250://as400.empresa.com")
assert (d.host, d.puerto, d.tls) == ("as400.empresa.com", 23, False), d
d = parsear_url("tn5250s://host:9999?device=QPADEV0001&codepage=cp284")
assert (d.puerto, d.tls, d.dispositivo, d.codepage) == (9999, True, "QPADEV0001", "cp284"), d
assert parsear_url("tn5250s://h").puerto == 992
assert parsear_url("miservidor:2323").puerto == 2323
assert parsear_url("pcomm://a").host == "a"
for malo in ("", "ftp://x", "tn5250://"):
    try:
        parsear_url(malo)
        raise SystemExit(f"debía fallar: {malo!r}")
    except TerminalError:
        pass

# teclas
assert normalizar_tecla("[pf3]") == "F3" and normalizar_tecla("enter") == "ENTER" and normalizar_tecla("F24") == "F24"
try:
    normalizar_tecla("F25")
    raise SystemExit("F25 debía fallar")
except TerminalError:
    pass

# secretos
os.environ["CLAVE_PRUEBA"] = "secreta"
assert UTIL_TER.resolver_secreto("%ENV:CLAVE_PRUEBA%") == "secreta"
assert UTIL_TER.resolver_secreto("DEMOPASS") == "DEMOPASS"
try:
    UTIL_TER.resolver_secreto("%ENV:NO_EXISTE_XYZ%")
    raise SystemExit("debía fallar")
except KeyError:
    pass

# sesión simulada: errores claros
s = crear_sesion({"emulator": "fake", "timeout": 1})
s.desconectar()  # seguro aunque no se haya conectado
try:
    s.pantalla()
    raise SystemExit("sin conexión debía fallar")
except TerminalError:
    pass
try:
    s.conectar("tn5250://host")
    raise SystemExit("fake no debe aceptar un host real")
except TerminalError as error:
    assert "fake://" in str(error)
s.conectar("fake://X")
s.campo(6, 53, "usuario-muy-largo-123")
assert s.leer(6, 53, 10) == "usuario-mu"
try:
    s.escribir("x", 1, 1)  # fuera de un campo: teclado bloqueado
    raise SystemExit("debía bloquearse")
except TerminalError:
    pass
try:
    s.esperar_texto("no existe", segundos=0.3)
    raise SystemExit("debía agotar el tiempo")
except TerminalError as error:
    assert "Pantalla actual" in str(error)
s.escribir("", 6, 53)
s.tecla("TAB")
assert s.pantalla().cursor == (7, 53)
s.campo(7, 53, "demopass")
s.campo(6, 53, "demousr")
s.enter()
assert s.contiene("IBM i Main Menu")
s.tecla("F3")
assert s.contiene("Sign On")
s.desconectar()
assert not s.conectada

# emuladores reales: mensaje claro si falta lo necesario
for nombre, url in (("p5250", "tn5250://host"), ("pcomm", "pcomm://A")):
    sesion = crear_sesion({"emulator": nombre})
    try:
        sesion.conectar(url)
        print(f"{nombre}: conectó (hay emulador instalado)")
    except TerminalError as error:
        print(f"{nombre}: {str(error)[:110]}")
try:
    crear_sesion({"emulator": "otro"})
    raise SystemExit("emulador desconocido debía fallar")
except TerminalError:
    pass
print("OK")
