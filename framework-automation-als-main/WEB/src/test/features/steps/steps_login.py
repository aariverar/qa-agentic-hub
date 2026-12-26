from behave import given, when, then
from src.test.pages.pageDemoLogin import demoLogin
from src.test.pages.pageDemoRegistro import demoRegistro


@given('Usuario ingresa nuevamente a la web de OpenCart "{datos}"')
def step_impl(context, datos):
    context.state = None
    context.pageLogin = demoLogin(context)
    ejecutar = context.pageLogin.lecturaexcel(datos)
    if ejecutar == "NO":
        context.state = "NO-EXECUTED"
        return
    if ejecutar != "SI":
        raise ValueError('Ejecutar debe ser SI o NO')
    context.pageLogin.inicializarWord(datos)
    context.pageLogin.abrir_URL(datos)


@when('Usuario da click en la opcion Login')
def step_impl(context):
    if context.state == "NO-EXECUTED":
        return
    context.pageRegistro = demoRegistro(context)
    context.pageRegistro.click_MyAccount()
    context.pageRegistro.click_EnlaceLogin()


@when('Usuario ingesa su correo "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageLogin.ingresaEmail(datos)


@when('Usuario ingresa su contraseña "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageLogin.ingresaClave(datos)


@then('Se verifica el Login correcto')
def step_impl(context):
    if context.state == "NO-EXECUTED":
        return
    context.pageLogin.click_Login()
    context.pageLogin.verificarLogueo()
