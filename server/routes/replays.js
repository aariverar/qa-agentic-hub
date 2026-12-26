import { httpError, invalid, uuid } from '../http/context.js';
import { replayReport } from '../replayReport.js';
import { publicReplay } from '../webReplay.js';
import { validateRecordedSteps } from '../webRecorder.js';

const auditStatus = { passed: 'completed', failed: 'failed', cancelled: 'cancelled' };

// Reproducción del flujo grabado en una ventana limpia: resultado por paso, capturas e informe HTML.
export function registerReplayRoutes(app, ctx) {
  const { activityStore, frameworkDirectory, startReplay, state, record } = ctx;

  app.post('/api/automation/replays', async (req, res) => {
    if (!frameworkDirectory || !startReplay) throw httpError('Framework WEB no configurado.', 503);
    const { projectId, steps, confirm, secrets = {}, headless } = req.body || {};
    if (!projectId || confirm !== true || !(await activityStore.list()).projects.some((project) => project.id === projectId)) {
      invalid('Selecciona un proyecto y confirma que puedes ejecutar el flujo en el ambiente.');
    }
    const validated = validateRecordedSteps(steps);
    if (!validated.some((step) => step.action !== 'navigate' && !step.skip)) invalid('Hay que dejar al menos una acción o validación sin omitir.');
    if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets) || Object.keys(secrets).length > 50) invalid('Los valores protegidos no son válidos.');
    for (const [key, value] of Object.entries(secrets)) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= validated.length || validated[index].value !== '[PROTEGIDO]'
        || typeof value !== 'string' || value.length > 1000) invalid('Los valores protegidos no corresponden a pasos protegidos.');
    }
    if (state.recording?.status === 'recording') throw httpError('Termina la grabación abierta antes de reproducir.', 409);
    if (state.replay?.status === 'running') throw httpError('Ya hay una reproducción en curso.', 409);
    clearTimeout(state.replayExpiry);
    const origin = (() => { try { return new URL(validated[0].page).origin; } catch { return ''; } })();
    const replay = await startReplay(frameworkDirectory, validated, {
      secrets, headless: headless === true,
      onFinish: (result) => {
        const count = (status) => result.results.filter((item) => item.status === status).length;
        record('replay.finished', {
          agent: 'automation', projectId, status: auditStatus[result.status] ?? 'failed', durationMs: Date.parse(result.finishedAt) - Date.parse(result.startedAt),
          detail: `${count('passed') + count('warning')} correcto(s), ${count('failed')} fallido(s), ${count('skipped')} omitido(s), ${count('not_run')} sin ejecutar`,
        }).catch(() => {});
      },
    });
    replay.projectId = projectId;
    replay.steps = validated;
    replay.origin = origin;
    state.replay = replay;
    state.replayExpiry = setTimeout(() => {
      replay.stop().finally(() => { if (state.replay === replay) state.replay = null; });
    }, 30 * 60 * 1000);
    state.replayExpiry.unref();
    await record('replay.started', { agent: 'automation', projectId, detail: `${validated.length} paso(s) en ${origin}` });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json(publicReplay(replay));
  });

  function getReplay(req) {
    const { replay } = state;
    if (!uuid.test(req.params.id) || !replay || replay.id !== req.params.id || replay.projectId !== (req.query.projectId || req.body?.projectId)) {
      throw httpError('La reproducción no existe o no pertenece a este proyecto.', 404);
    }
    return replay;
  }

  app.get('/api/automation/replays/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(publicReplay(getReplay(req)));
  });

  app.get('/api/automation/replays/:id/steps/:index/screenshot', (req, res) => {
    const replay = getReplay(req);
    const image = replay.screens.get(Number(req.params.index));
    if (!image) throw httpError('Ese paso no tiene captura.', 404);
    res.setHeader('Cache-Control', 'no-store');
    res.type('image/jpeg').send(image);
  });

  app.get('/api/automation/replays/:id/report', (req, res) => {
    const replay = getReplay(req);
    if (replay.status === 'running') throw httpError('La reproducción sigue en curso.', 409);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="informe-reproduccion.html"');
    res.send(replayReport(replay, { projectName: (req.query.projectName || '').toString().slice(0, 80) }));
  });

  app.delete('/api/automation/replays/:id', async (req, res) => {
    const replay = getReplay(req);
    await replay.stop();
    if (state.replay === replay) {
      state.replay = null;
      clearTimeout(state.replayExpiry);
    }
    res.status(204).end();
  });
}
