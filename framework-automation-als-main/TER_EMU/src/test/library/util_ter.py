import json
import os
import re
from openpyxl import Workbook, load_workbook

from src.test.library import screen_image


class UTIL_TER:
    """Utilidades comunes de los pages de terminal (equivalente a UTIL_WEB)."""

    @staticmethod
    def resaltar(sesion, fila, columna, largo):
        """Marca una zona de la pantalla: aparece resaltada en la siguiente captura (evidencia) y se limpia al cambiar de pantalla."""
        sesion.resaltar(fila, columna, largo)

    @staticmethod
    def resaltar_texto(sesion, texto):
        """Resalta el texto si está en pantalla. Devuelve (fila, columna) o None."""
        return sesion.resaltar_texto(texto)

    @staticmethod
    def capture_screenshot(sesion, filename, directory='screenshots'):
        os.makedirs(directory, exist_ok=True)
        filepath = os.path.join(directory, filename)
        screen_image.dibujar(sesion.pantalla(), filepath, sesion.resaltados)
        return filepath

    @staticmethod
    def resolver_secreto(valor):
        """Las claves no se escriben en el Excel: usa `%ENV:NOMBRE%` y se toma de la variable de entorno NOMBRE.
        Un valor sin esa forma se usa tal cual (por ejemplo, claves de demostración)."""
        coincidencia = re.fullmatch(r"%ENV:([A-Za-z_][A-Za-z0-9_]*)%", str(valor).strip())
        if not coincidencia:
            return valor
        nombre = coincidencia.group(1)
        if nombre not in os.environ:
            raise KeyError(f"La variable de entorno {nombre} no está definida (el Excel pide %ENV:{nombre}%).")
        return os.environ[nombre]

    @staticmethod
    def obtener_contraseña_desde_json(ruta_json, perfil="credentials", clave="password"):
        with open(ruta_json, 'r', encoding='utf-8') as archivo_json:
            datos = json.load(archivo_json)
            return datos[perfil][clave]

    @staticmethod
    def save_excel_locally(file_path, row_data):
        if not os.path.exists(file_path):
            workbook = Workbook()
            sheet = workbook.active
            sheet.append(["ID", "SCENARIO", "FECHA", "HORA", "TIMER", "ESTADO", "FRAMEWORK", "HOSTNAME"])
        else:
            workbook = load_workbook(file_path)
            sheet = workbook.active

        sheet.append(row_data)
        workbook.save(filename=file_path)

    @staticmethod
    def get_next_id(file_path):
        if not os.path.exists(file_path):
            return 1  # Si el archivo no existe, empezamos desde el ID 1

        workbook = load_workbook(file_path)
        sheet = workbook.active
        return sheet.max_row  # El próximo ID es el número total de filas + 1
