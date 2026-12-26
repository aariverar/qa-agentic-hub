// Reglas de cobertura compartidas por QA Analyst y Test Designer. Sin ellas los agentes tienden a repetir una
// plantilla de filas parecidas; aquí se exige derivar la cantidad y el contenido de la evidencia recibida.

export const analystCoverageRules = `COBERTURA Y ESPECIFICIDAD (obligatorias):
- No existe cantidad mínima, máxima ni objetivo de filas: cada hoja tiene tantas filas como la evidencia justifique.
  Las ilustraciones de la estructura JSON muestran la forma, nunca la cantidad. No iguales ni rellenes hojas.
- Antes de responder, recorre TODOS los fragmentos en orden y extrae cada requerimiento atómico como una fila propia:
  una obligación, regla de negocio, campo, validación, estado, transición, rol o permiso, integración, dato, mensaje,
  cálculo o requisito no funcional. No agrupes varios en uno ni uses «etc.», «entre otros» o «similares».
- Usa los nombres, campos, valores, límites y mensajes reales del documento. Si una fila podría copiarse en otro
  proyecto sin cambiarla, es demasiado genérica: reescríbela con el contexto o descártala.
- Riesgos: solo los que se desprenden de esta evidencia, cada uno con su justificación y fuente. No añadas riesgos
  típicos (alcance, plazos, rendimiento, seguridad) si el contenido no los sustenta.
- Vacíos y contradicciones: búscalos activamente (campos sin validación o formato, estados sin transición, roles sin
  permisos, errores sin mensaje, términos ambiguos como «rápido» o «adecuado», datos que difieren entre fragmentos o
  documentos). Una hoja puede quedar vacía solo si realmente no hay nada que reportar.
- Criterios: propón al menos un criterio verificable y medible por cada requerimiento que no lo tenga, y distingue los
  documentados de los propuestos.
- La consulta del usuario delimita el foco: si es específica, concéntrate en eso con el máximo detalle; si es general,
  cubre todo el contenido. Si la evidencia recibida es parcial (campo cobertura_fuentes), indícalo en respuesta.`;

export const designerCoverageRules = `COBERTURA Y ESPECIFICIDAD (obligatorias):
- No existe cantidad mínima, máxima ni objetivo de casos: el número lo determina la cobertura de lo recibido. La
  estructura JSON muestra la forma, nunca la cantidad. No recortes la salida: entrega todas las filas necesarias.
- Antes de responder, enumera cada requerimiento, criterio, regla, campo, estado, rol, riesgo y vacío de la entrega de
  QA Analyst y de los fragmentos, y diseña los casos de cada uno aplicando las técnicas que correspondan: particiones
  de equivalencia, valores límite, tablas de decisión, transiciones de estado, flujos alternos y de excepción, casos
  negativos, permisos por rol, integraciones y datos; no funcionales solo si hay evidencia.
- Cada fila verifica un único objetivo y usa datos concretos de la fuente (nombres de campos, límites, valores,
  mensajes). Su resultado esperado es específico y observable. No repitas filas que solo cambian el título ni uses
  textos de plantilla; no incluyas casos habituales (por ejemplo ingreso o campos obligatorios) salvo que los
  requerimientos recibidos los exijan.
- Cada requerimiento recibido debe aparecer en "trazabilidad" con los casos que lo cubren; si no hay evidencia para
  cubrirlo, indícalo en observaciones en lugar de inventar casos.
- La consulta del usuario delimita el foco: si es específica, profundiza solo en eso; si es general, cubre todo.
  Si la evidencia es parcial (campo cobertura_fuentes), indícalo en respuesta.`;

export function coverageNotice(coverage) {
  if (!coverage) return undefined;
  return {
    fragmentos: coverage.truncated
      ? 'parciales: el documento excede el límite de envío; se priorizaron los más relevantes y se repartió el resto por todo el contenido'
      : 'completos',
    incluidos: coverage.includedChunks,
    total: coverage.totalChunks,
  };
}
