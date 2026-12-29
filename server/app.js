import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { AgentRuntime } from './agentRuntime.js';
import { createAuth } from './http/auth.js';
import { createContext } from './http/context.js';
import { listWebCases, listWebScenarios, proposeWebCases, runWebCases, runWebScenario, runWebTag } from './webFramework.js';
import { startWebRecording } from './webRecorder.js';
import { startWebReplay } from './webReplay.js';
import { registerAnalystRoutes } from './routes/analyst.js';
import { registerAuditRoutes } from './routes/audit.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAutomationRoutes } from './routes/automation.js';
import { registerDesignerRoutes } from './routes/designer.js';
import { registerDocumentRoutes } from './routes/documents.js';
import { registerEvidenceRoutes } from './routes/executorEvidence.js';
import { registerExecutorRoutes } from './routes/executor.js';
import { registerIntelligenceRoutes } from './routes/intelligence.js';
import { registerRecordingRoutes } from './routes/recordings.js';
import { registerReplayRoutes } from './routes/replays.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerTraceRoutes } from './routes/trace.js';

const defaultOrigins = ['http://127.0.0.1:5173', 'http://localhost:5173'];

// Ensambla el servidor: seguridad local, límites de tamaño y un módulo de rutas por agente (ver server/routes).
// En la versión instalable `staticDirectory` sirve la interfaz compilada desde el mismo servidor (sin Vite).
export function createApp({
  store, activityStore, audit, checkpoints, traceStore, reportDirectory, askAgent, askDesigner, askIntelligence, askAutomation, askFrameworkReview,
  frameworkDirectory, executeWeb = runWebTag, listScenarios = listWebScenarios, executeScenario = runWebScenario, listCases = listWebCases,
  executeCases = runWebCases, proposeCases = proposeWebCases, validateWebChange, startRecording = startWebRecording, startReplay = startWebReplay, accessToken,
  agentRunner, skillStore, runtime = new AgentRuntime({ runner: agentRunner, skills: skillStore }), askCritic,
  authStore = null, github = null, staticDirectory = null, allowedOrigins: extraOrigins = [],
}) {
  if (typeof accessToken !== 'string' || accessToken.length < 24) {
    throw new Error('El servidor necesita un código de acceso de al menos 24 caracteres.');
  }
  const allowedOrigins = new Set([...defaultOrigins, ...extraOrigins]);
  const auth = createAuth({ accessToken, authStore, activityStore, traceStore });
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const hostname = req.hostname;
    if (!['localhost', '127.0.0.1'].includes(hostname)) {
      return res.status(403).json({ error: 'Acceso permitido solo desde esta computadora.' });
    }
    if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {
      return res.status(403).json({ error: 'Origen no autorizado.' });
    }
    if (req.method !== 'GET' && !allowedOrigins.has(req.headers.origin)) {
      return res.status(403).json({ error: 'La solicitud necesita un origen local autorizado.' });
    }
    next();
  });
  if (staticDirectory) {
    // La interfaz es pública dentro de esta computadora (sin datos); la API sigue exigiendo el código de acceso.
    app.use(express.static(staticDirectory));
    app.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api/') ? res.sendFile(path.join(staticDirectory, 'index.html')) : next()));
  }
  // Identifica a la persona antes de leer el cuerpo; los permisos se comprueban después, cuando ya se conoce el proyecto.
  app.use(auth.authenticate);
  app.use('/api/designer', express.json({ limit: '1mb' }));
  app.use('/api/automation', express.json({ limit: '600kb' }));
  app.use('/api/intelligence', express.json({ limit: '512kb' }));
  app.use(express.json({ limit: '32kb' }));
  app.use(auth.authorize);

  const ctx = createContext({
    store, activityStore, audit, checkpoints, traceStore, runtime, reportDirectory, frameworkDirectory,
    askAgent, askDesigner, askIntelligence, askAutomation, askFrameworkReview, askCritic, authStore, github, owner: auth.owner,
    executeWeb, listScenarios, executeScenario, listCases, executeCases, proposeCases, validateWebChange, startRecording, startReplay,
  });
  registerAuthRoutes(app, ctx);
  registerSystemRoutes(app, ctx);
  registerAuditRoutes(app, ctx);
  registerTraceRoutes(app, ctx);
  registerDocumentRoutes(app, ctx);
  registerAnalystRoutes(app, ctx);
  registerDesignerRoutes(app, ctx);
  registerIntelligenceRoutes(app, ctx);
  registerRecordingRoutes(app, ctx);
  registerReplayRoutes(app, ctx);
  registerAutomationRoutes(app, ctx);
  registerExecutorRoutes(app, ctx);
  registerEvidenceRoutes(app, ctx);

  app.use((error, req, res, _next) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'El archivo supera el límite de 10 MB.' });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: req.path === '/api/intelligence'
        ? 'La conversación supera el tamaño permitido. Inicia un chat nuevo.'
        : 'La solicitud supera el tamaño permitido. Reduce la entrega de QA Analyst.' });
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: error.message, ...(error.code === 'task_cancelled' && { code: error.code }) });
    }
    console.error('Error en el servidor local:', error.message);
    res.status(500).json({ error: `No se pudo completar la solicitud: ${error.message}` });
  });
  return app;
}
