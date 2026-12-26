import { auditCsv } from '../auditLog.js';
import { httpError, invalid } from '../http/context.js';

// Consulta, exportación y verificación del registro de auditoría.
export function registerAuditRoutes(app, ctx) {
  const { audit } = ctx;

  const filters = (query) => {
    const text = (value) => (typeof value === 'string' && value && value.length <= 80 ? value : undefined);
    const limit = Number(query.limit);
    if (query.limit !== undefined && (!Number.isInteger(limit) || limit < 1)) invalid('El límite debe ser un número entero positivo.');
    return { agent: text(query.agent), projectId: text(query.projectId), event: text(query.event), runId: text(query.runId),
      from: text(query.from), to: text(query.to), ...(query.limit !== undefined && { limit }) };
  };

  app.get('/api/audit', async (req, res) => {
    const { total, entries } = await audit.list(filters(req.query));
    if (req.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="auditoria-qa-hub.csv"');
      return res.send(`\uFEFF${auditCsv(entries)}`);
    }
    res.set('Cache-Control', 'no-store').json({ total, entries });
  });

  app.get('/api/audit/verify', async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await audit.verify());
  });

  // Archiva el registro actual y empieza una cadena nueva que deja constancia de la limpieza (no se pierde la evidencia).
  app.post('/api/audit/reset', async (req, res) => {
    if (req.body?.confirm !== true || req.body?.reconfirm !== true) invalid('Confirma dos veces el archivado de la auditoría.');
    if (!audit.archiveAndReset) throw httpError('La auditoría no está configurada.', 503);
    const { entries, file } = await audit.archiveAndReset({ detail: 'Registro archivado y reiniciado a petición de un administrador' });
    res.json({ archivedEntries: entries, archiveFile: file });
  });
}
