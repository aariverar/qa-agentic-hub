// Alcances de las herramientas de lectura: cada tarea ofrece solo los recursos que ya tiene permitidos.
const overlap = 200;

// Reconstruye el texto de un documento quitando el solapamiento entre fragmentos consecutivos de una misma ubicación.
export function documentText(document) {
  let text = '';
  let location = null;
  for (const chunk of document.chunks) {
    if (chunk.location === location) text += chunk.text.slice(overlap);
    else {
      text += `${text ? '\n\n' : ''}${chunk.location ? `[${chunk.location}]\n` : ''}${chunk.text}`;
      location = chunk.location;
    }
  }
  return text;
}

export function documentsScope(documents, ids) {
  const selected = documents.filter((document) => ids.includes(document.id));
  const texts = new Map();
  const read = async (id) => {
    if (!texts.has(id)) texts.set(id, documentText(selected.find((document) => document.id === id)));
    return texts.get(id);
  };
  return {
    ids: selected.map((document) => document.id),
    list: async () => Promise.all(selected.map(async ({ id, name }) => ({ id, nombre: name, caracteres: (await read(id)).length }))),
    read,
  };
}

export const frameworkScope = (context) => ({ files: context.files.map(({ ruta, contenido }) => ({ ruta, contenido })) });

export const excelScope = (context) => ({ sheets: (context.workbook?.sheets ?? []).map(({ name, headers, nextIndex }) => ({ hoja: name, cabeceras: headers, siguienteIndice: nextIndex })) });

// `executions`: { [id]: { summary, read } } con solo las ejecuciones que la tarea puede consultar.
export const reportsScope = (executions) => ({ executions });
