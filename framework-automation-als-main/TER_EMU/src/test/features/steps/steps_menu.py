from behave import given, when, then
from src.test.pages.pageDemoMenu import demoMenu


@given('Usuario inicia sesión en el AS400 con los datos "{datos}"')
def step_impl(context, datos):
    context.state = None
    context.pageMenu = demoMenu(context)
    ejecutar = context.pageMenu.lecturaexcel(datos)
    if ejecutar == "NO":
        context.state = "NO-EXECUTED"
        return
    if ejecutar != "SI":
        raise ValueError('Ejecutar debe ser SI o NO')
    context.pageMenu.inicializarWord(datos)
    context.pageMenu.iniciar_sesion(datos)


@when('Usuario elige la opción del menú "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageMenu.ejecutar_opcion(datos)


@then('Se muestra el menú esperado "{datos}"')
def step_impl(context, datos):
    if context.state == "NO-EXECUTED":
        return
    context.pageMenu.verificarPantalla(datos)
