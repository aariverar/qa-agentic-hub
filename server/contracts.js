import Ajv from 'ajv';

export const contractVersion = 1;

const text = { type: 'string' };
const id = { type: 'string', minLength: 1, maxLength: 120 };
const row = (required) => ({ type: 'object', required, properties: Object.fromEntries(required.map((key) => [key, text])) });

// Contratos de las entregas entre agentes (JSON Schema). Cada entrega lleva `contractVersion` para poder evolucionar sin romper las anteriores.
export const schemas = {
  'analyst-handoff': {
    $id: 'analyst-handoff/v1', type: 'object',
    required: ['contractVersion', 'respuesta', 'requerimientos', 'riesgos', 'vacios_contradicciones', 'criterios_propuestos'],
    properties: {
      contractVersion: { const: contractVersion },
      respuesta: text,
      requerimientos: { type: 'array', maxItems: 5000, items: { ...row(['id', 'descripcion', 'tipo', 'fuente', 'estado']), properties: { id, descripcion: text, tipo: text, fuente: text, estado: text } } },
      riesgos: { type: 'array', items: row(['id', 'riesgo', 'probabilidad', 'impacto', 'justificacion', 'fuente']) },
      vacios_contradicciones: { type: 'array', items: row(['id', 'tipo', 'descripcion', 'fuente', 'pregunta_pendiente']) },
      criterios_propuestos: { type: 'array', items: row(['id', 'requerimiento_relacionado', 'criterio_verificable', 'origen', 'fuente', 'estado_aprobacion']) },
      sources: { type: 'array' },
    },
  },
  'designer-handoff': {
    $id: 'designer-handoff/v1', type: 'object',
    required: ['contractVersion', 'respuesta', 'formato', 'casos', 'trace'],
    properties: {
      contractVersion: { const: contractVersion },
      respuesta: text,
      formato: { type: 'object', required: ['hoja', 'columnas'], properties: { hoja: text, columnas: { type: 'array', minItems: 2, items: text } } },
      casos: { type: 'array', maxItems: 5000, items: { type: 'object', required: ['id', 'titulo'], properties: { id, titulo: text } } },
      trace: {
        type: 'object', required: ['analystRunId', 'requirements'],
        properties: {
          analystRunId: { type: ['string', 'null'] },
          requirements: { type: 'array', items: {
            type: 'object', required: ['id', 'cases', 'cobertura'],
            properties: { id, cases: { type: 'array', items: text }, cobertura: { enum: ['completa', 'sin_cobertura'] } },
          } },
        },
      },
    },
  },
  'critic-report': {
    $id: 'critic-report/v1', type: 'object',
    required: ['contractVersion', 'veredicto', 'resumen', 'objeciones'],
    properties: {
      contractVersion: { const: contractVersion },
      veredicto: { enum: ['aprobable', 'con_objeciones', 'rechazar'] },
      resumen: text,
      objeciones: { type: 'array', maxItems: 200, items: {
        type: 'object', required: ['id', 'severidad', 'tipo', 'referencia', 'problema', 'sugerencia'],
        properties: { id, severidad: { enum: ['alta', 'media', 'baja'] }, tipo: text, referencia: text, problema: text, sugerencia: text },
      } },
    },
  },
};

const ajv = new Ajv({ allErrors: true, strict: false });
const validators = Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, ajv.compile(schema)]));

const describeErrors = (errors) => errors.slice(0, 5).map((error) => `${error.instancePath || '/'} ${error.message}`).join('; ');

// Controles que JSON Schema no expresa. Los errores (identificadores repetidos, trazabilidad hacia casos que no existen)
// impiden la entrega; las advertencias (un criterio que cita un requerimiento que el modelo no listó) se informan sin
// perder el trabajo, porque son inconsistencias del propio modelo y no hacen inusable el resto de la entrega.
function semanticProblems(name, data) {
  const problems = [];
  const warnings = [];
  const dup = (items, label) => {
    const seen = new Set();
    for (const item of items ?? []) {
      if (seen.has(item.id)) problems.push(`${label} duplicado: ${item.id}`);
      seen.add(item.id);
    }
    return seen;
  };
  if (name === 'analyst-handoff') {
    const ids = dup(data.requerimientos, 'requerimiento');
    const orphans = (data.criterios_propuestos ?? []).filter((item) => item.requerimiento_relacionado && !ids.has(item.requerimiento_relacionado)
      && !/^(n\/a|—|-)$/i.test(item.requerimiento_relacionado));
    if (orphans.length) {
      const missing = [...new Set(orphans.map((item) => item.requerimiento_relacionado))];
      warnings.push(`${orphans.length} criterio(s) citan requerimientos que no están en la tabla de requerimientos (${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}): revisa si faltan o si son identificadores provisionales`);
    }
  }
  if (name === 'designer-handoff') {
    const ids = dup(data.casos, 'caso');
    for (const link of data.trace?.requirements ?? []) {
      for (const caseId of link.cases) if (!ids.has(caseId)) problems.push(`la trazabilidad de ${link.id} cita un caso inexistente (${caseId})`);
    }
  }
  return { problems, warnings };
}

export function validateContract(name, data) {
  const validate = validators[name];
  if (!validate) throw new Error(`Contrato desconocido: ${name}`);
  if (!validate(data)) return { ok: false, errors: [describeErrors(validate.errors)], warnings: [] };
  const { problems, warnings } = semanticProblems(name, data);
  return problems.length ? { ok: false, errors: problems.slice(0, 5), warnings } : { ok: true, errors: [], warnings };
}

export function assertContract(name, data, label) {
  const { ok, errors } = validateContract(name, data);
  if (!ok) throw Object.assign(new Error(`${label} no cumple el contrato ${name}/v${contractVersion}: ${errors.join('; ')}`), { status: 422 });
  return data;
}

// Las entregas guardadas antes de los contratos no llevan versión: se aceptan tal cual (compatibilidad), no se revalidan.
export const isLegacyHandoff = (handoff) => handoff && handoff.contractVersion === undefined;
