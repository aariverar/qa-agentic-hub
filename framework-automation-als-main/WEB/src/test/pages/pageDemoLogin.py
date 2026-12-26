from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from src.test.library.util_web import UTIL_WEB
import src.test.library.word_generate as generateWord
import src.test.pages.Objects.excelObjects as excelObjects
from src.test.library.excel_reader import data


class demoLogin:
    screenshot_counter = 0

    def __init__(self, context):
        self.context = context

    def get_data(self):
        return data(excelObjects.nombreExcel, excelObjects.nombreLogin)

    def inicializarWord(self, datos):
        correo = self.get_data()[int(datos)-1][excelObjects.columnCorreo]
        generateWord.generate_word_from_table(None, None, correo, None)

    def lecturaexcel(self, datos):
        return self.get_data()[int(datos)-1][excelObjects.columnEjecucion]

    def lecturaexcel_escenario(self, datos):
        return self.get_data()[int(datos)-1][excelObjects.columnEscenario]

    def abrir_URL(self, datos):
        URL = self.get_data()[int(datos)-1][excelObjects.columnURL]
        self.context.page.goto(URL)
        generateWord.send_text("Se ingresa a la URL")
        img_name = generateWord.add_image_to_word(self.context.page)
        self.context.nameImg.append(img_name)
        print("Se abre correctamente la URL: " + URL)

    def click_Login(self):
        boton = UTIL_WEB.resaltar(self.context.page.locator("input[type='submit'][value='Login']"))
        generateWord.send_text("Se da click a Login")
        img_name = generateWord.add_image_to_word(self.context.page)
        self.context.nameImg.append(img_name)
        boton.click()

    def ingresaEmail(self, datos):
        correo = self.get_data()[int(datos)-1][excelObjects.columnCorreo]
        UTIL_WEB.resaltar(self.context.page.locator("#input-email")).fill(correo)
        generateWord.send_text("Se ingresa email")
        img_name = generateWord.add_image_to_word(self.context.page)
        self.context.nameImg.append(img_name)
        print("Se escribe correctamente el correo: " + correo)

    def ingresaClave(self, datos):
        password = self.get_data()[int(datos)-1][excelObjects.columnPassword]
        UTIL_WEB.resaltar(self.context.page.locator("#input-password")).fill(password)
        generateWord.send_text("Se ingresa Clave")
        img_name = generateWord.add_image_to_word(self.context.page)
        self.context.nameImg.append(img_name)

    def verificarLogueo(self):
        try:
            label = self.context.page.locator("xpath=//*[@id='content']/h2[1]")
            label.wait_for(state="attached", timeout=10000)
            textoOutput = label.inner_text()
            UTIL_WEB.resaltar(label)
            textoEsperado = "My Account"
            if textoOutput != textoEsperado:
                raise AssertionError("La verificación falló: el texto obtenido no coincide con el texto esperado.")
            generateWord.send_text("Se logueo correctamente!")
            img_name = generateWord.add_image_to_word(self.context.page)
            self.context.nameImg.append(img_name)
        except (AssertionError, PlaywrightTimeoutError):
            generateWord.send_text("NO se logueo correctamente!")
            img_name = generateWord.add_image_to_word(self.context.page)
            self.context.nameImg.append(img_name)
            raise
