from behave import given, when, then
from src.test.pages.pageDemoRegistro import demoRegistro


@given('Usuario ingresa a la web de OpenCart2 "{datos}"')
def step_impl(context, datos):
    context.state = None
    context.pageRegistro = demoRegistro(context)
    ejecutar = context.pageRegistro.lecturaexcel(datos)
    if ejecutar == "NO":
        context.state = "NO-EXECUTED"
        return
    if ejecutar != "SI":
        raise ValueError('Ejecutar debe ser SI o NO')
    context.pageRegistro.inicializarWord(datos)
    context.pageRegistro.abrir_URL(datos)


@when('Usuario da click en la opción Registro')
def step_impl(context):
    if context.state == "NO-EXECUTED":
        return
    context.pageRegistro.click_MyAccount()
    context.pageRegistro.click_EnlaceLogin()
    context.pageRegistro.click_Continue()


@when('Usuario llena los datos de Registro con2 "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageRegistro.ingresaNombre(datos)
    context.pageRegistro.ingresaApellido(datos)
    context.pageRegistro.ingresaEmail(datos)
    context.pageRegistro.ingresaTelefono(datos)


@when('Usuario ingresa sus claves "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageRegistro.ingresaClave(datos)
    context.pageRegistro.ingresaConfirmación(datos)
    context.pageRegistro.click_Privacidad()


@then('Se verifica el registro correcto')
def step_impl(context):
    if context.state == "NO-EXECUTED":
        return
    context.pageRegistro.click_Continuar()
    context.pageRegistro.verificarRegistro()
