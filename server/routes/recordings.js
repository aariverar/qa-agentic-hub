import { httpError, invalid, uuid } from '../http/context.js';
import { publicRecording, validateRecordingUrl } from '../webRecorder.js';

// Grabación de un flujo en el navegador para que Automation Engineer lo convierta en automatización.
export function registerRecordingRoutes(app, ctx) {
  const { activityStore, frameworkDirectory, startRecording, state, record } = ctx;

  app.post('/api/automation/recordings/start', async (req, res) => {
    if (!frameworkDirectory) throw httpError('Framework WEB no configurado.', 503);
    const { projectId, url, confirm } = req.body || {};
    if (!projectId || confirm !== true || !(await activityStore.list()).projects.some((project) => project.id === projectId)) {
      invalid('Selecciona un proyecto y confirma que puedes navegar en el ambiente.');
    }
    validateRecordingUrl(url);
    if (state.recordingStarting || state.recording?.status === 'recording') {
      throw httpError('Ya hay una grabación abierta. Termínala antes de iniciar otra.', 409);
    }
    state.recordingStarting = true;
    try {
      state.recording = await startRecording(frameworkDirectory, url);
      state.recording.projectId = projectId;
      clearTimeout(state.recordingExpiry);
      const current = state.recording;
      state.recordingExpiry = setTimeout(() => {
        current.stop().then(() => {
          if (state.recording === current) state.recording = null;
        }).catch((error) => console.error('No se pudo descartar la grabación vencida:', error.message));
      }, 60 * 60 * 1000);
      state.recordingExpiry.unref();
      await record('recording.started', { agent: 'automation', projectId, detail: new URL(url).origin });
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(publicRecording(state.recording));
    } finally {
      state.recordingStarting = false;
    }
  });

  function getRecording(req) {
    const { recording } = state;
    if (!uuid.test(req.params.id) || !recording || recording.id !== req.params.id
      || recording.projectId !== (req.query.projectId || req.body?.projectId)) {
      throw httpError('La grabación no existe o no pertenece a este proyecto.', 404);
    }
    return recording;
  }

  app.get('/api/automation/recordings/current', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { recording } = state;
    res.json(recording && recording.projectId === req.query.projectId ? publicRecording(recording) : null);
  });

  app.get('/api/automation/recordings/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(publicRecording(getRecording(req)));
  });

  app.post('/api/automation/recordings/:id/stop', async (req, res) => {
    const current = getRecording(req);
    await current.stop();
    res.setHeader('Cache-Control', 'no-store');
    res.json(publicRecording(current));
  });

  app.delete('/api/automation/recordings/:id', async (req, res) => {
    const current = getRecording(req);
    await current.stop();
    if (state.recording === current) {
      state.recording = null;
      clearTimeout(state.recordingExpiry);
    }
    res.status(204).end();
  });
}
