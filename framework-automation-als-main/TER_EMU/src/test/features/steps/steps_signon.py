from behave import given, when, then
from src.test.pages.pageDemoSignon import demoSignon


@given('Usuario abre la aplicación AS400 "{datos}"')
def step_impl(context, datos):
    context.state = None
    context.pageSignon = demoSignon(context)
    ejecutar = context.pageSignon.lecturaexcel(datos)
    if ejecutar == "NO":
        context.state = "NO-EXECUTED"
        return
    if ejecutar != "SI":
        raise ValueError('Ejecutar debe ser SI o NO')
    context.pageSignon.inicializarWord(datos)
    context.pageSignon.abrir_URL(datos)


@when('Usuario ingresa su usuario "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageSignon.ingresaUsuario(datos)


@when('Usuario ingresa su clave "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageSignon.ingresaClave(datos)


@when('Usuario presiona Enter')
def step_impl(context):
    if context.state == "NO-EXECUTED":
        return
    context.pageSignon.presionaEnter()


@then('Se muestra la pantalla esperada "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageSignon.verificarPantalla(datos)
