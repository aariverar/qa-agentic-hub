import path from 'node:path';
import multer from 'multer';
import { publicDocument } from '../documents.js';
import { uuid } from '../http/context.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

// Biblioteca de documentos de la computadora.
export function registerDocumentRoutes(app, ctx) {
  const { store, record } = ctx;

  app.get('/api/documents', async (_req, res) => {
    res.json((await store.list()).map(publicDocument));
  });

  app.post('/api/documents', upload.single('document'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Selecciona un documento.' });
    try {
      const document = await store.add(req.file.buffer, req.file.originalname);
      await record('document.uploaded', { detail: document.name, documentId: document.id, size: req.file.size });
      res.status(201).json(publicDocument(document));
    } catch (error) {
      res.status(400).json({ error: `No se pudo procesar el documento: ${error.message}` });
    }
  });

  app.get('/api/documents/:id/download', async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Identificador de documento inválido.' });
    const document = await store.find(req.params.id);
    if (!document) return res.status(404).json({ error: 'Documento no encontrado.' });
    res.download(path.join(store.directory, `${document.id}${document.extension}`), document.name);
  });

  app.delete('/api/documents/:id', async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Identificador de documento inválido.' });
    if (!await store.remove(req.params.id)) return res.status(404).json({ error: 'Documento no encontrado.' });
    await record('document.deleted', { documentId: req.params.id });
    res.status(204).end();
  });
}
