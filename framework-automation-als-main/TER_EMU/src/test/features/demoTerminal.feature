Feature: Demo Terminal AS400 (host simulado)

  @PruebaTer1 @Signon @hoja_Signon
  Scenario Outline: Sign On
    Given Usuario abre la aplicación AS400 "<datos>"
    When Usuario ingresa su usuario "<datos>"
    And Usuario ingresa su clave "<datos>"
    And Usuario presiona Enter
    Then Se muestra la pantalla esperada "<datos>"

    Examples:
      | datos |
      |     1 |
      |     2 |

  @PruebaTer2 @Menu @hoja_Menu
  Scenario Outline: Navegar por el menú
    Given Usuario inicia sesión en el AS400 con los datos "<datos>"
    When Usuario elige la opción del menú "<datos>"
    Then Se muestra el menú esperado "<datos>"

    Examples:
      | datos |
      |     1 |
