"""Dibuja la pantalla del terminal como imagen (la evidencia de un 5250 es una «foto» de la pantalla negra)."""
import os
from PIL import Image, ImageDraw, ImageFont

FONDO = (0, 0, 0)
TEXTO = (0, 255, 70)          # verde de fósforo, como un 5250 clásico
RESALTADO = (0, 200, 83)      # mismo verde #00C853 que el resaltado de WEB
CURSOR = (255, 255, 255)
MARGEN = 14
TAMANO = 18
FUENTES = [r"C:\Windows\Fonts\consola.ttf", r"C:\Windows\Fonts\cour.ttf", "DejaVuSansMono.ttf",
           "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", "/System/Library/Fonts/Menlo.ttc"]


def _fuente():
    for ruta in FUENTES:
        try:
            return ImageFont.truetype(ruta, TAMANO)
        except OSError:
            continue
    return ImageFont.load_default()


def dibujar(pantalla, ruta, resaltados=(), mostrar_cursor=True):
    """Guarda `pantalla` (terminal.Pantalla) como PNG en `ruta`. `resaltados`: (fila, columna, largo) con base 1."""
    fuente = _fuente()
    caja = fuente.getbbox("M")
    ancho_celda = max(1, fuente.getlength("M")) if hasattr(fuente, "getlength") else caja[2]
    try:
        ascenso, descenso = fuente.getmetrics()
        alto_celda = int(ascenso + descenso + 2)
    except AttributeError:
        alto_celda = int((caja[3] - caja[1]) * 1.6) or TAMANO
    ancho = int(MARGEN * 2 + ancho_celda * pantalla.columnas)
    alto = int(MARGEN * 2 + alto_celda * pantalla.filas)
    imagen = Image.new("RGB", (ancho, alto), FONDO)
    lienzo = ImageDraw.Draw(imagen)

    def origen(fila, columna):
        return MARGEN + (columna - 1) * ancho_celda, MARGEN + (fila - 1) * alto_celda

    for numero, linea in enumerate(pantalla.lineas, 1):
        if linea.strip():
            lienzo.text(origen(numero, 1), linea, font=fuente, fill=TEXTO)
    for fila, columna, largo in resaltados:
        izquierda, arriba = origen(fila, columna)
        lienzo.rectangle([izquierda - 3, arriba - 2, izquierda + ancho_celda * largo + 2, arriba + alto_celda], outline=RESALTADO, width=3)
    if mostrar_cursor and pantalla.cursor:
        izquierda, arriba = origen(*pantalla.cursor)
        lienzo.rectangle([izquierda, arriba + alto_celda - 4, izquierda + ancho_celda, arriba + alto_celda - 2], fill=CURSOR)
    carpeta = os.path.dirname(ruta)
    if carpeta:
        os.makedirs(carpeta, exist_ok=True)
    imagen.save(ruta)
    return ruta
