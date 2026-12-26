import { runAgent } from './copilot.js';

export async function askIntelligence(messages, run = runAgent) {
  return run(
    'Eres QA Intelligence, un asistente conversacional útil y claro. Puedes responder preguntas generales y ayudar especialmente con calidad de software.',
    `Responde al último mensaje usando los anteriores como contexto. Usa Markdown cuando sea útil.
No tienes acceso a archivos, documentos, Internet ni herramientas en esta conversación; no afirmes haberlos consultado o modificado.
Si falta información, dilo. Responde en el idioma del usuario y no excedas 12000 caracteres.`,
    { conversacion: messages },
  );
}
