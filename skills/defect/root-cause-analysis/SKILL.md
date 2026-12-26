---
name: root-cause-analysis
description: Método para encontrar la causa raíz de un defecto con evidencia (línea de tiempo, cinco porqués, hipótesis comprobables). Úsala cuando un fallo ya está confirmado como defecto o su causa no es evidente.
version: 1.0.0
---
# Análisis de causa raíz

## Método
1. **Hecho:** describe lo observado, sin interpretar: qué se hizo, qué se esperaba, qué ocurrió.
2. **Línea de tiempo:** cuándo empezó (última corrida buena, último cambio de código, datos o ambiente).
3. **Alcance:** a qué casos, datos, roles y ambientes afecta; y a cuáles no.
4. **Hipótesis:** lista las causas posibles y, para cada una, cómo comprobarla.
5. **Cinco porqués:** encadena causas hasta una que se pueda corregir; detente cuando la siguiente pregunta salga del control del equipo.
6. **Comprobación:** qué evidencia confirma o descarta cada hipótesis.

## Reglas
- Distingue **causa inmediata**, **causa raíz** y **factor contribuyente**.
- Marca cada afirmación como hecho, inferencia o suposición.
- Si no hay evidencia suficiente, entrega las hipótesis ordenadas por probabilidad y qué dato falta para decidir.
- No culpes a personas: describe el mecanismo (proceso, dato, regla, configuración).
- Propón acciones correctivas (arreglar) y preventivas (evitar que se repita), con responsable sugerido.

## Salida
Hecho, alcance, línea de tiempo, hipótesis con su comprobación, causa raíz probable (con nivel de certeza) y acciones.
