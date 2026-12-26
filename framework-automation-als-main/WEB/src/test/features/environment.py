import os
import configparser
import re
import sys
import tempfile
from pathlib import Path
from uuid import uuid4

for root in (Path(__file__).resolve().parents[4], Path(__file__).resolve().parents[3]):
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))

from playwright.sync_api import sync_playwright
from behave import *
from datetime import datetime
from src.test.library.util_web import UTIL_WEB
import src.test.library.word_generate as generateWord
from src.test.library.utils import *
from src.test.library.variables import *
from src.test.library.db_connection import *
from evidence_pdf import convert_report_words_to_pdf

def before_all(context):
    context.newNames = []
    context.hostname=os.environ.get('COMPUTERNAME','')
    context.step_img = []
    context.playwright = sync_playwright().start()
    
    # Configuración de la conexión a la base de datos
    config = configparser.ConfigParser()
    config.read('browser.properties')
    context.log = config.get('General', 'log')
    context.record_video = config.getboolean('General', 'record_video', fallback=True)
    if context.record_video:
        context.video_dir = tempfile.TemporaryDirectory(prefix="web-evidencia-video-")
        (Path(context.video_dir.name) / "videos").mkdir()
    log = context.log
    if log.lower()=='true':
        context.test_results, context.connection_string = get_db_connection()

def after_all(context):
    try:
        generate_report(context)
    finally:
        context.playwright.stop()

def generate_report(context):
    modify_json_behave(context.step_img, json_behave_path, json_new_path,context.newNames)
    
    # Generate the HTML report
    data_json_path= os.path.join(os.getcwd(), "New.pretty.output")
    data = process_data_json(data_json_path)
    total_scenarios, total_steps, scenarios_information= count_total_scenarios_and_steps(data)
    report_folder = create_report_folder(template_folder_path, report_folder_path, source_files, source_directories, source_dir_path, word_path1)
    
    delete_screenshots_folder(source_directories)
    
    generate_html_for_all_features(html_features_template, report_folder, data, total_scenarios, total_steps, scenarios_information)
    generate_html_for_each_feature(html_for_each_feature_template, report_folder, data)
    json_to_junit('json.pretty.output', 'output.xml')
    if context.record_video:
        video_output = Path(context.video_dir.name) / "videos"
        shutil.copytree(video_output, os.path.join(report_folder, "Evidencia_Video"))
        context.video_dir.cleanup()
    convert_report_words_to_pdf(report_folder)
    
    # Borrar la carpeta de evidencias
    if os.path.exists(word_path1):
        try:
            import stat
            def handle_remove_error(func, path, exc):
                if not os.access(path, os.W_OK):
                    os.chmod(path, stat.S_IWUSR | stat.S_IREAD)
                    func(path)
                else:
                    raise

            shutil.rmtree(word_path1, onerror=handle_remove_error)
            print(f"La carpeta '{word_path1}' ha sido borrada.")
        except Exception as e:
            print(f"Advertencia: No se pudo borrar la carpeta '{word_path1}': {e}")
    else:
        print(f"La carpeta '{word_path1}' no existe.")

# Navegador configurado -> (motor de Playwright, canal del navegador instalado)
NAVEGADORES = {
    "chrome": ("chromium", "chrome"),
    "edge": ("chromium", "msedge"),
    "chromium": ("chromium", None),
    "firefox": ("firefox", None),
    "safari": ("webkit", None),
    "webkit": ("webkit", None),
}


@fixture
def navegador(context):
    config = configparser.ConfigParser()
    config.read('browser.properties')
    browser = config.get('General', 'browser')
    headless = config.get('General', 'headless').lower() == 'true'

    if browser.lower() not in NAVEGADORES:
        raise ValueError(f"Unsupported browser: {browser}")
    engine_name, channel = NAVEGADORES[browser.lower()]
    engine = getattr(context.playwright, engine_name)

    launch_args = {"headless": headless}
    maximizar = engine_name == "chromium" and not headless
    if maximizar:
        launch_args["args"] = ["--start-maximized"]

    try:
        if channel:
            context.pw_browser = engine.launch(channel=channel, **launch_args)
        else:
            context.pw_browser = engine.launch(**launch_args)
    except Exception as e:
        if not channel:
            raise
        print(f"No se pudo abrir '{channel}' ({e}). Se usa Chromium de Playwright.")
        context.pw_browser = engine.launch(**launch_args)

    context_args = {"ignore_https_errors": True}
    if context.record_video:
        context_args["record_video_dir"] = str(Path(context.video_dir.name) / "raw")
    if maximizar:
        context_args["no_viewport"] = True
    else:
        context_args["viewport"] = {"width": 1920, "height": 1080}
    try:
        context.pw_context = context.pw_browser.new_context(**context_args)
        pages = []
        context.pw_context.on("page", lambda page: pages.append(page))
        scenario_name = context.scenario.name
        context.pw_context.set_default_timeout(10000)
        context.pw_context.set_default_navigation_timeout(30000)
        page_started = False
        try:
            context.page = context.pw_context.new_page()
            page_started = True
            yield context.page
        finally:
            context.pw_context.close()
            if context.record_video and page_started:
                video_output = Path(context.video_dir.name) / "videos"
                video_output.mkdir(exist_ok=True)
                name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", scenario_name).strip(" .")
                name = name[:80] or "escenario"
                for index, page in enumerate(pages, 1):
                    if page.video is not None:
                        page.video.save_as(str(video_output / f"{name}-{uuid4().hex[:8]}-{index}.webm"))
    finally:
        context.pw_browser.close()


def before_scenario(context, scenario):
    print("Inicializando el navegador...")
    use_fixture(navegador, context)
    context.start_time=datetime.now()
    generateWord.start_up_word(scenario.name)
    context.name_scenario = scenario.name

def after_scenario(context, scenario):
    if context.state is not None:
        generateWord.borrar_word()
        scenario.set_status("skipped")

        scenario_NewName = {
            'scenario_name': scenario.name,
            'scenario_new_name': "Escenario Skipeado"
        }
        context.newNames.append(scenario_NewName)

    else:
        if hasattr(context, 'nameEscenario'):
            scenario_NewName = {
                'scenario_name': scenario.name,
                'scenario_new_name': context.nameEscenario
            }
            context.newNames.append(scenario_NewName)

        generateWord.end_to_word(scenario.status.name)
        
        # Guardar los resultados del escenario en la base de datos
        log = context.log
        if log.lower()=='true':
            try:
                context.end_time = datetime.now()
                context.timer = context.end_time - context.start_time
                context.estado = str(scenario.status).split('.')[-1].capitalize()

                save_to_db(context, scenario)
            except Exception as e:
                print(f"Error al guardar datos del escenario en la base de datos: {e}")

def before_step(context, step):
    context.nameImg=[]

def after_step(context, step):
    print(context.state)
    if context.state is None:
        if hasattr(context,"nameImg"):
            step_img={
                'scenario_name': context.name_scenario,
                'step_name': step.name,
                'imagen': context.nameImg
            }
            context.step_img.append(step_img)
    else:
        step_img={
                'scenario_name': context.name_scenario,
                'step_name': step.name,
                'imagen': context.nameImg
            }
        context.step_img.append(step_img)