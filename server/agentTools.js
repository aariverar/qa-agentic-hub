import { defineTool } from '@microsoft/copilot-sdk';

// Permisos explícitos: cada agente declara cuáles necesita y solo recibe las herramientas que los cubren, acotadas al alcance
// de la tarea (documentos elegidos, archivos del framework permitidos, ejecuciones del proyecto). Son de solo lectura.
export const permissionCatalog = {
  'documents:read': 'Leer los documentos seleccionados para la tarea (lista, lectura por tramos y búsqueda de texto)',
  'framework:read': 'Leer features, steps, pages y Objects del framework WEB que la tarea ya tiene permitidos',
  'excel:headers': 'Ver las hojas y cabeceras del Excel de datos (nunca sus filas)',
  'reports:read': 'Leer el resultado y los pasos fallidos de las ejecuciones del proyecto',
};

export const toolsByPermission = {
  'documents:read': ['list_documents', 'read_document', 'find_in_documents'],
  'framework:read': ['list_framework_files', 'read_framework_file'],
  'excel:headers': ['get_excel_structure'],
  'reports:read': ['list_executions', 'read_execution_report'],
};

export const limits = { maxCalls: 80, maxBytes: 500_000, maxPerCall: 8000 };

const clip = (text, size) => (text.length > size ? `${text.slice(0, size)}\n[…recortado; pide el siguiente tramo con offset=${size}]` : text);
const json = (value) => JSON.stringify(value, null, 1);

function definitions(scope) {
  const tools = {};
  if (scope.documents) {
    tools.list_documents = {
      description: 'Lista los documentos seleccionados para esta tarea (id, nombre y tamaño en caracteres).',
      parameters: { type: 'object', properties: {} },
      run: async () => json(await scope.documents.list()),
    };
    tools.read_document = {
      description: 'Lee un tramo de un documento seleccionado. Usa offset para continuar (máximo 6000 caracteres por llamada).',
      parameters: { type: 'object', properties: { documentId: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, required: ['documentId'] },
      run: async ({ documentId, offset = 0 }) => {
        if (!scope.documents.ids.includes(documentId)) throw new Error('Ese documento no está entre los seleccionados para la tarea.');
        const text = await scope.documents.read(documentId);
        const start = Math.max(0, Number(offset) || 0);
        return json({ documentId, offset: start, total: text.length, texto: text.slice(start, start + 6000), hayMas: start + 6000 < text.length });
      },
    };
    tools.find_in_documents = {
      description: 'Busca un texto (sin distinguir mayúsculas) en los documentos seleccionados y devuelve hasta 8 fragmentos con su contexto.',
      parameters: { type: 'object', properties: { texto: { type: 'string', minLength: 2, maxLength: 120 } }, required: ['texto'] },
      run: async ({ texto }) => {
        const needle = String(texto).toLowerCase();
        const found = [];
        for (const id of scope.documents.ids) {
          const content = await scope.documents.read(id);
          const lower = content.toLowerCase();
          for (let index = lower.indexOf(needle); index >= 0 && found.length < 8; index = lower.indexOf(needle, index + needle.length)) {
            found.push({ documentId: id, posicion: index, contexto: content.slice(Math.max(0, index - 150), index + needle.length + 150) });
          }
        }
        return json({ coincidencias: found });
      },
    };
  }
  if (scope.framework) {
    tools.list_framework_files = {
      description: 'Lista los archivos del framework WEB que puedes leer (ruta y tamaño).',
      parameters: { type: 'object', properties: {} },
      run: async () => json(scope.framework.files.map(({ ruta, contenido }) => ({ ruta, bytes: contenido.length }))),
    };
    tools.read_framework_file = {
      description: 'Lee un archivo del framework WEB por su ruta exacta de list_framework_files, por tramos de 6000 caracteres.',
      parameters: { type: 'object', properties: { ruta: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, required: ['ruta'] },
      run: async ({ ruta, offset = 0 }) => {
        const file = scope.framework.files.find((item) => item.ruta === ruta);
        if (!file) throw new Error('Esa ruta no está entre los archivos permitidos.');
        const start = Math.max(0, Number(offset) || 0);
        return json({ ruta, offset: start, total: file.contenido.length, contenido: file.contenido.slice(start, start + 6000), hayMas: start + 6000 < file.contenido.length });
      },
    };
  }
  if (scope.excel) {
    tools.get_excel_structure = {
      description: 'Devuelve las hojas del Excel de datos con sus cabeceras y el siguiente índice de datos. No incluye filas.',
      parameters: { type: 'object', properties: {} },
      run: async () => json(scope.excel.sheets),
    };
  }
  if (scope.reports) {
    tools.list_executions = {
      description: 'Lista las ejecuciones de pruebas del proyecto que puedes consultar.',
      parameters: { type: 'object', properties: {} },
      run: async () => json(Object.entries(scope.reports.executions).map(([id, item]) => ({ id, ...item.summary }))),
    };
    tools.read_execution_report = {
      description: 'Lee el veredicto, los conteos y los pasos fallidos con su mensaje de una ejecución del proyecto.',
      parameters: { type: 'object', properties: { executionId: { type: 'string' } }, required: ['executionId'] },
      run: async ({ executionId }) => {
        const item = scope.reports.executions[executionId];
        if (!item) throw new Error('Esa ejecución no está disponible para esta tarea.');
        return json(await item.read());
      },
    };
  }
  return tools;
}

// Construye las herramientas efectivas: permisos del agente ∩ recursos que la tarea ofrece. `onCall` audita cada uso.
export function buildTools({ permissions = [], scope = {}, onCall = () => {} }) {
  const all = definitions(scope);
  const granted = permissions.filter((permission) => toolsByPermission[permission]);
  const names = granted.flatMap((permission) => toolsByPermission[permission]).filter((name) => all[name]);
  const budget = { calls: 0, bytes: 0 };
  const tools = names.map((name) => defineTool(name, {
    description: all[name].description,
    parameters: all[name].parameters,
    skipPermission: true,
    idempotent: true,
    handler: async (args) => {
      budget.calls += 1;
      if (budget.calls > limits.maxCalls || budget.bytes > limits.maxBytes) {
        onCall({ tool: name, args, denied: 'límite de la tarea' });
        return 'Se alcanzó el límite de lecturas de esta tarea. Responde con lo que ya tienes.';
      }
      try {
        const output = clip(await all[name].run(args ?? {}), limits.maxPerCall + 200);
        budget.bytes += output.length;
        onCall({ tool: name, args, bytes: output.length });
        return output;
      } catch (error) {
        onCall({ tool: name, args, denied: error.message });
        return `Error: ${error.message}`;
      }
    },
  }));
  return { tools, names, budget };
}

export const toolsNotice = (names) => `

HERRAMIENTAS DE LECTURA (solo lectura): ${names.join(', ')}.
No se te envió todo el contenido: usa estas herramientas para leer únicamente lo que necesites y cita lo que leíste. No inventes
contenido de archivos o documentos que no leíste.`;
