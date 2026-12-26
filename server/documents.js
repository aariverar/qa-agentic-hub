import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';
import MiniSearch from 'minisearch';
import readExcelFile from 'read-excel-file/node';
import yauzl from 'yauzl';

const supported = new Set(['.pdf', '.docx', '.txt', '.md', '.xlsx']);
const maxExtractedCharacters = 2_000_000;

function validateOfficeArchive(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) {
        reject(new Error('El archivo Office no es un archivo válido.'));
        return;
      }
      let total = 0;
      let count = 0;
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entry) => {
        total += entry.uncompressedSize;
        count += 1;
        if (total > 40 * 1024 * 1024 || count > 2000) {
          zip.close();
          reject(new Error('El archivo Office descomprimido supera el límite permitido.'));
          return;
        }
        zip.readEntry();
      });
      zip.readEntry();
    });
  });
}

function splitText(text, location) {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  const pieces = [];
  for (let start = 0; start < cleaned.length; start += 1000) {
    pieces.push({ id: randomUUID(), location, text: cleaned.slice(start, start + 1200) });
  }
  return pieces;
}

export async function extractDocument(buffer, filename) {
  const extension = path.extname(filename).toLowerCase();
  if (!supported.has(extension)) throw new Error('Formato no admitido. Usa PDF, DOCX, TXT, MD o XLSX.');
  if (extension === '.docx' || extension === '.xlsx') await validateOfficeArchive(buffer);

  let sections;
  if (extension === '.pdf') {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true });
    try {
      const pdf = await loadingTask.promise;
      if (pdf.numPages > 200) throw new Error('El PDF supera el límite de 200 páginas.');
      sections = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        sections.push({
          location: `Página ${pageNumber}`,
          text: content.items.map((item) => item.str || '').join(' '),
        });
        page.cleanup();
      }
    } finally {
      await loadingTask.destroy();
    }
  } else if (extension === '.docx') {
    const result = await mammoth.extractRawText({ buffer });
    sections = [{ location: 'Documento', text: result.value }];
  } else if (extension === '.xlsx') {
    const sheets = await readExcelFile(buffer);
    sections = sheets.map(({ sheet, data }) => ({
      location: `Hoja ${sheet}`,
      text: data.map((row, index) => `Fila ${index + 1}: ${row.map((cell) => cell ?? '').join(' | ')}`).join('\n'),
    }));
  } else {
    sections = [{ location: 'Documento', text: buffer.toString('utf8') }];
  }

  if (sections.reduce((length, section) => length + section.text.length, 0) > maxExtractedCharacters) {
    throw new Error('El texto extraído supera el límite permitido.');
  }
  const chunks = sections.flatMap((section) => splitText(section.text, section.location));
  if (!chunks.length) throw new Error('No se encontró texto. Los PDF escaneados requieren OCR previo.');
  return { extension, chunks };
}

function normalize(term) {
  return term.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Presupuesto de evidencia enviada al agente. Antes solo se enviaban 8 fragmentos (~10 000 caracteres) sin importar
// el tamaño de los documentos, lo que hacía que cualquier entrada produjera filas parecidas.
export const evidenceBudget = 80_000;

function chunkEntry(document, chunk, position) {
  return {
    id: chunk.id, documentId: document.id, name: document.name, uploadedAt: document.uploadedAt,
    location: chunk.location, text: chunk.text, position,
  };
}

// Elige los fragmentos que caben en el presupuesto: si todo cabe, se envía completo y en orden; si no, se reparte
// entre los documentos, se priorizan los más relevantes para la consulta y se completa con fragmentos repartidos
// uniformemente para que ninguna parte del documento quede sin evidencia. El resultado conserva el orden original.
export function retrieveEvidence(documents, query, selectedIds, budget = evidenceBudget) {
  const selected = documents.filter((document) => selectedIds.includes(document.id));
  const byDocument = selected.map((document) => document.chunks.map((chunk, position) => chunkEntry(document, chunk, position)));
  const all = byDocument.flat();
  const coverage = { totalChunks: all.length, includedChunks: 0, totalCharacters: all.reduce((sum, entry) => sum + entry.text.length, 0), truncated: false };
  if (!all.length) return { fragments: [], coverage };

  let chosen = all;
  if (coverage.totalCharacters > budget) {
    coverage.truncated = true;
    const index = new MiniSearch({ fields: ['text', 'name'], storeFields: ['id'], processTerm: normalize });
    index.addAll(all);
    const ranked = index.search(query, { combineWith: 'OR', prefix: true, fuzzy: 0.15 }).map((match) => match.id);
    const rank = new Map(ranked.map((id, position) => [id, position]));
    const picked = new Set();
    const used = new Map(selected.map((document) => [document.id, 0]));
    const share = budget / selected.length;
    const take = (entry, limit) => {
      if (picked.has(entry.id) || used.get(entry.documentId) + entry.text.length > limit) return false;
      picked.add(entry.id);
      used.set(entry.documentId, used.get(entry.documentId) + entry.text.length);
      return true;
    };
    // 1) relevantes por documento (60 % de su cuota); 2) uniformes por documento; 3) sobrante hacia lo más relevante.
    for (const entries of byDocument) {
      if (!entries.length) continue;
      entries.filter((entry) => rank.has(entry.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id))
        .forEach((entry) => take(entry, share * 0.6));
      const missing = entries.filter((entry) => !picked.has(entry.id));
      const room = Math.floor((share - used.get(entries[0].documentId)) / 1000);
      if (room > 0 && missing.length) {
        const step = Math.max(1, missing.length / room);
        for (let cursor = 0; cursor < missing.length; cursor += step) take(missing[Math.floor(cursor)], share);
      }
    }
    let total = [...used.values()].reduce((sum, value) => sum + value, 0);
    const entryById = new Map(all.map((entry) => [entry.id, entry]));
    for (const entry of ranked.map((id) => entryById.get(id))) {
      if (total + entry.text.length > budget) continue;
      if (!picked.has(entry.id)) { picked.add(entry.id); total += entry.text.length; }
    }
    chosen = all.filter((entry) => picked.has(entry.id));
  }
  coverage.includedChunks = chosen.length;
  return {
    fragments: chosen.map(({ documentId, name, uploadedAt, location, text }) => ({ documentId, name, uploadedAt, location, text })),
    coverage,
  };
}

export function retrieveChunks(documents, query, selectedIds, budget = evidenceBudget) {
  return retrieveEvidence(documents, query, selectedIds, budget).fragments;
}

// Una fuente por documento y ubicación, sin repetir por cada fragmento.
export function uniqueSources(fragments) {
  const seen = new Set();
  return fragments.filter(({ documentId, location }) => {
    const key = `${documentId}|${location}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({ documentId, name, location, uploadedAt }) => ({ documentId, name, location, uploadedAt }));
}

export class DocumentStore {
  constructor(directory) {
    this.directory = directory;
    this.manifest = path.join(directory, 'documents.json');
    this.pendingWrite = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true });
    try {
      await readFile(this.manifest, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await writeFile(this.manifest, '[]', { flag: 'wx' });
    }
  }

  async list() {
    return JSON.parse(await readFile(this.manifest, 'utf8'));
  }

  async add(buffer, originalName) {
    const name = path.basename(originalName.replace(/\\/g, '/')).replace(/[\x00-\x1f]/g, '').slice(0, 180);
    if (!name) throw new Error('El archivo necesita un nombre válido.');
    const { extension, chunks } = await extractDocument(buffer, name);
    const document = { id: randomUUID(), name, extension, size: buffer.length, uploadedAt: new Date().toISOString(), chunks };
    const update = this.pendingWrite.then(async () => {
      const documents = await this.list();
      const file = path.join(this.directory, `${document.id}${extension}`);
      await writeFile(file, buffer, { flag: 'wx' });
      try {
        const temporary = `${this.manifest}.${document.id}.tmp`;
        await writeFile(temporary, JSON.stringify([...documents, document]));
        await rename(temporary, this.manifest);
      } catch (error) {
        await unlink(file);
        throw error;
      }
      return document;
    });
    this.pendingWrite = update.catch(() => {});
    return update;
  }

  async remove(id) {
    const update = this.pendingWrite.then(async () => {
      const documents = await this.list();
      const document = documents.find((item) => item.id === id);
      if (!document) return false;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
        || !supported.has(document.extension)) {
        throw new Error('El documento almacenado tiene una ruta inválida.');
      }

      const file = path.join(this.directory, `${id}${document.extension}`);
      const temporary = `${this.manifest}.${randomUUID()}.tmp`;
      const stagedFile = `${file}.${randomUUID()}.deleting`;
      try {
        await rename(file, stagedFile);
      } catch (error) {
        if (error.code === 'ENOENT') throw new Error('No se encontró la copia local; el documento sigue en la biblioteca.');
        throw error;
      }
      let temporaryCreated = false;
      try {
        const handle = await open(temporary, 'wx');
        temporaryCreated = true;
        try {
          await handle.writeFile(JSON.stringify(documents.filter((item) => item.id !== id)));
        } finally {
          await handle.close();
        }
        await rename(temporary, this.manifest);
      } catch (error) {
        try {
          await rename(stagedFile, file);
          if (temporaryCreated) await unlink(temporary);
        } catch (restoreError) {
          throw new Error(`No se pudo eliminar ni restaurar el documento: ${error.message}; ${restoreError.message}`);
        }
        throw error;
      }

      try {
        await unlink(stagedFile);
      } catch (error) {
        try {
          await writeFile(temporary, JSON.stringify(documents), { flag: 'wx' });
          await rename(stagedFile, file);
          await rename(temporary, this.manifest);
        } catch (restoreError) {
          throw new Error(`No se pudo borrar ni restaurar el documento: ${error.message}; ${restoreError.message}`);
        }
        throw new Error(`No se pudo eliminar el documento; la biblioteca se restauró: ${error.message}`);
      }
      return true;
    });
    this.pendingWrite = update.catch(() => {});
    return update;
  }

  async find(id) {
    return (await this.list()).find((document) => document.id === id);
  }
}

export function publicDocument({ id, name, size, uploadedAt, chunks }) {
  return { id, name, size, uploadedAt, fragments: chunks.length };
}
