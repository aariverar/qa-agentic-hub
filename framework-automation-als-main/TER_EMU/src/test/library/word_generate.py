import os
import shutil
from docx import Document
from docx.shared import Inches
from docx.shared import Pt
from docx.enum.text import WD_PARAGRAPH_ALIGNMENT
import datetime
import configparser
import platform
import psutil
from docxtpl import DocxTemplate
from uuid import uuid4

from src.test.library import screen_image

PATH_RELATIVE_WORD = os.path.join(os.getcwd(), "src", "test", "resources", "template", "Plantilla2.docx")
TEMPLATE = 'template.png'
WORD_NAME_STANDAR = 'nombre_estandar_archivo_word.docx'
WORD_EXTENSION = '.docx'


def generate_word_from_table(nombre, apellido, correo, telefono):
    """Los cuatro datos aparecen en la tabla «Datos de Prueba» de la plantilla (Sistema, Usuario, Perfil, Ambiente)."""
    config = configparser.ConfigParser()
    config.read('terminal.properties')
    browser = config.get('General', 'emulator')
    hostname = platform.node()
    username = psutil.users()[0].name
    os_info = platform.platform()
    cpu_info = platform.processor()
    cpu_cores = psutil.cpu_count(logical=False)
    total_memory = psutil.virtual_memory().total
    timezone_info = generar_hora()
    current_datetimex = generar_fecha()

    doc = DocxTemplate(temp_word_file)
    context = {
        'hostname': hostname,
        'username': username,
        'os_info': os_info,
        'cpu_info': cpu_info,
        'cpu_cores': cpu_cores,
        'total_memory': total_memory,
        'timezone_info': timezone_info,
        'current_datetimex': current_datetimex,
        'browser': browser,
        'nombre': nombre,
        'apellido': apellido,
        'correo': correo,
        'telefono': telefono
    }
    doc.render(context)
    doc.save(os.path.join(temp_word_file))


def start_up_word(name):
    carpeta = 'Evidencias'
    os.makedirs(carpeta, exist_ok=True)

    global temp_word_file
    temp_word_file = os.path.join(carpeta, f'{name}-{generar_secuencia()}{WORD_EXTENSION}')
    copy_existent_word(PATH_RELATIVE_WORD)
    global document
    document = Document(os.path.join(os.getcwd(), temp_word_file))
    paragraph = document.add_paragraph()
    paragraph.add_run()
    document.save(os.path.join(os.getcwd(), temp_word_file))
    print("[LOG] Word generado")


def copy_existent_word(file):
    copy_file = os.path.join(os.getcwd(), temp_word_file)
    shutil.copyfile(file, copy_file)


def add_image_to_word(terminal):
    """Agrega al Word la imagen de la pantalla actual del terminal y devuelve el nombre del archivo (carpeta screenshots)."""
    document = Document(os.path.join(os.getcwd(), temp_word_file))
    paragraph = document.add_paragraph()
    run = paragraph.add_run()
    os.makedirs('screenshots', exist_ok=True)
    nombreImg = f"{generar_secuencia()}-{uuid4().hex}.png"
    filepath = os.path.join('screenshots', nombreImg)
    screen_image.dibujar(terminal.pantalla(), filepath, terminal.resaltados)
    run.add_picture(filepath, width=Inches(6))
    paragraph.alignment = WD_PARAGRAPH_ALIGNMENT.CENTER
    run.add_break()
    document.save(os.path.join(os.getcwd(), temp_word_file))
    print("[LOG] Imagen agregada a Word")
    return nombreImg


def send_text(texto):
    document = Document(os.path.join(os.getcwd(), temp_word_file))
    paragraph = document.add_paragraph()
    run = paragraph.add_run()
    run.text = f"Fecha : {generar_fecha()}, Hora : {generar_hora()} | {texto}"
    run.add_tab()
    run.font.name = "Century Gothic"
    run.font.size = Pt(9)
    document.save(os.path.join(os.getcwd(), temp_word_file))


def borrar_word():
    os.remove(os.path.join(os.getcwd(), temp_word_file))
    print("[LOG] Word Eliminado")


def end_to_word(status):
    file_with_new_name = f"{temp_word_file.split('.docx')[0]}-{status.upper()}{WORD_EXTENSION}"
    os.rename(temp_word_file, file_with_new_name)
    print("[LOG] Word cerrado")


def generar_secuencia():
    now = datetime.datetime.now()
    return now.strftime("%d-%m-%Y_%H-%M-%S")


def generar_fecha():
    now = datetime.datetime.now()
    return now.strftime("%d/%m/%Y")


def generar_hora():
    now = datetime.datetime.now()
    return now.strftime("%H:%M:%S")