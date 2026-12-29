import os
import configparser
import sys
from pathlib import Path

for root in (Path(__file__).resolve().parents[4], Path(__file__).resolve().parents[3]):
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))

from behave import *
from datetime import datetime
from src.test.library.terminal import crear_sesion
import src.test.library.word_generate as generateWord
from src.test.library.utils import *
from src.test.library.variables import *
from src.test.library.db_connection import *
from evidence_pdf import convert_report_words_to_pdf


def leer_configuracion():
    """terminal.properties como diccionario plano (General, Emulator y JT400). TER_EMU_EMULATOR cambia el emulador sin editar el archivo."""
    config = configparser.ConfigParser()
    config.read('terminal.properties')
    valores = {}
    for seccion in ('General', 'Emulator'):
        valores.update(dict(config.items(seccion)) if config.has_section(seccion) else {})
    if config.has_section('JT400'):
        valores['jt400_jar'] = config.get('JT400', 'jar', fallback='')
    if os.environ.get('TER_EMU_EMULATOR'):
        valores['emulator'] = os.environ['TER_EMU_EMULATOR']
    return valores


def before_all(context):
    context.newNames = []
    context.hostname = os.environ.get('COMPUTERNAME', '')
    context.step_img = []
    context.terminal_config = leer_configuracion()
    context.log = context.terminal_config.get('log', 'false')
    # En un terminal no hay video: la evidencia son las pantallas (imágenes en el Word y el reporte).
    if context.log.lower() == 'true':
        context.test_results, context.connection_string = get_db_connection()


def after_all(context):
    generate_report(context)


def generate_report(context):
    modify_json_behave(context.step_img, json_behave_path, json_new_path, context.newNames)

    # Generate the HTML report
    data_json_path = os.path.join(os.getcwd(), "New.pretty.output")
    data = process_data_json(data_json_path)
    total_scenarios, total_steps, scenarios_information = count_total_scenarios_and_steps(data)
    report_folder = create_report_folder(template_folder_path, report_folder_path, source_files, source_directories, source_dir_path, word_path1)

    delete_screenshots_folder(source_directories)

    generate_html_for_all_features(html_features_template, report_folder, data, total_scenarios, total_steps, scenarios_information)
    generate_html_for_each_feature(html_for_each_feature_template, report_folder, data)
    json_to_junit('json.pretty.output', 'output.xml')
    try:
        convert_report_words_to_pdf(report_folder)
    except Exception as e:
        # Los Word se conservan aunque no haya Microsoft Word o pywin32 para generar los PDF.
        print(f"Advertencia: no se pudieron generar los PDF de evidencia: {e}")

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


@fixture
def terminal(context):
    """Sesión de terminal del escenario: se crea aquí (sin conectar) y siempre se cierra al terminar. Se conecta en el paso inicial
    con la url de inicio de la aplicación que trae el Excel."""
    context.terminal = crear_sesion(context.terminal_config)
    try:
        yield context.terminal
    finally:
        try:
            context.terminal.desconectar()
        except Exception as e:
            print(f"Advertencia: no se pudo cerrar la sesión del terminal: {e}")


def before_scenario(context, scenario):
    print("Inicializando el terminal...")
    use_fixture(terminal, context)
    context.start_time = datetime.now()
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
        if log.lower() == 'true':
            try:
                context.end_time = datetime.now()
                context.timer = context.end_time - context.start_time
                context.estado = str(scenario.status).split('.')[-1].capitalize()

                save_to_db(context, scenario)
            except Exception as e:
                print(f"Error al guardar datos del escenario en la base de datos: {e}")


def before_step(context, step):
    context.nameImg = []


def after_step(context, step):
    print(context.state)
    if context.state is None:
        if hasattr(context, "nameImg"):
            step_img = {
                'scenario_name': context.name_scenario,
                'step_name': step.name,
                'imagen': context.nameImg
            }
            context.step_img.append(step_img)
    else:
        step_img = {
                'scenario_name': context.name_scenario,
                'step_name': step.name,
                'imagen': context.nameImg
            }
        context.step_img.append(step_img)
