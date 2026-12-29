"""Validaciones por detrás de la pantalla con JT400 (IBM Toolbox for Java): comandos CL, consultas DB2 for i y más.

Sirve para comprobar lo que una pantalla no muestra (por ejemplo, que el registro quedó en la tabla) y para preparar datos.
Requisitos: Java (JRE 8+), `pip install JPype1` (ver requirements-5250.txt) y el `jt400.jar` (ruta en `terminal.properties`, `jt400_jar=`).
Las credenciales salen de variables de entorno (AS400_USER / AS400_PASSWORD), nunca del código ni del repositorio.
No se pudo validar contra un IBM i real en este entorno.
"""
import os


class JT400Error(Exception):
    pass


def _iniciar_jvm(jar):
    try:
        import jpype
    except ImportError as error:
        raise JT400Error("Falta JPype1: pip install -r requirements-5250.txt") from error
    if not jar or not os.path.isfile(jar):
        raise JT400Error(f"No se encontró jt400.jar en {jar!r}. Indica su ruta en terminal.properties (jt400_jar=).")
    if not jpype.isJVMStarted():
        jpype.startJVM(classpath=[jar])
    return jpype


class AS400Host:
    def __init__(self, sistema, usuario=None, clave=None, jar=None):
        self.sistema = sistema
        self.usuario = usuario or os.environ.get("AS400_USER", "")
        self._clave = clave or os.environ.get("AS400_PASSWORD", "")
        if not self.usuario or not self._clave:
            raise JT400Error("Define AS400_USER y AS400_PASSWORD (variables de entorno) para usar JT400.")
        self._jpype = _iniciar_jvm(jar or os.environ.get("JT400_JAR", ""))
        from com.ibm.as400.access import AS400
        self._as400 = AS400(self.sistema, self.usuario, self._clave)

    def comando(self, cl):
        """Ejecuta un comando CL. Devuelve (ok, [mensajes]); no lanza error si el comando falla: revisa `ok`."""
        from com.ibm.as400.access import CommandCall
        llamada = CommandCall(self._as400)
        ok = bool(llamada.run(cl))
        return ok, [f"{mensaje.getID()} {mensaje.getText()}" for mensaje in llamada.getMessageList()]

    def consulta(self, sql):
        """Ejecuta un SELECT (DB2 for i por JDBC) y devuelve una lista de diccionarios {columna: valor}."""
        from java.sql import DriverManager
        conexion = DriverManager.getConnection(f"jdbc:as400://{self.sistema};naming=sql;errors=full", self.usuario, self._clave)
        try:
            sentencia = conexion.createStatement()
            resultado = sentencia.executeQuery(sql)
            meta = resultado.getMetaData()
            columnas = [str(meta.getColumnLabel(indice)) for indice in range(1, meta.getColumnCount() + 1)]
            filas = []
            while resultado.next():
                filas.append({nombre: (None if resultado.getObject(indice) is None else str(resultado.getObject(indice)))
                              for indice, nombre in enumerate(columnas, 1)})
            return filas
        finally:
            conexion.close()

    def cerrar(self):
        self._as400.disconnectAllServices()
