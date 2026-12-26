// QA Intelligence: chat con Copilot sin acceso a archivos ni herramientas.
export function registerIntelligenceRoutes(app, ctx) {
  const { runtime, askIntelligence, tracked } = ctx;

  app.post('/api/intelligence', (req, res) => tracked('intelligence', req, res, async (run) => {
    const { messages } = runtime.validateInput('intelligence', req.body);
    const conversation = messages.map(({ role, content }) => ({ role, content }));
    run.progress(20, 'Consultando a Copilot');
    const answer = await askIntelligence(conversation, run.agentRun);
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 12000) {
      throw new Error('La respuesta de Copilot está vacía o supera 12000 caracteres. Intenta pedir una respuesta más breve.');
    }
    return { answer };
  }));
}
