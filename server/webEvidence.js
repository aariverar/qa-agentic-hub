import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const reportPattern = /^report-\d{2}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
const idFor = (name) => createHash('sha256').update(name).digest('hex');
const missing = (message) => Object.assign(new Error(message), { status: 404 });

async function safeDirectory(directory) {
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('La carpeta de reportes no es segura.');
}

export async function listReportDirectories(root) {
  const base = path.join(root, 'WEB', 'src', 'test', 'reports');
  try {
    await safeDirectory(base);
    return (await readdir(base, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && reportPattern.test(entry.name))
      .map((entry) => entry.name);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function listEvidence(root, report) {
  if (typeof report !== 'string' || !reportPattern.test(report)) throw missing('Reporte no disponible.');
  const base = path.join(root, 'WEB', 'src', 'test', 'reports');
  const directory = path.join(base, report);
  try {
    await safeDirectory(base);
    await safeDirectory(directory);
    const files = [];
    const add = async (folder, extension, kind) => {
      const location = folder ? path.join(directory, folder) : directory;
      try {
        await safeDirectory(location);
        const entries = await readdir(location, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.toLowerCase().endsWith(extension)) continue;
          if (kind === 'html' && entry.name !== 'overview-features.html') continue;
          const relative = folder ? path.join(folder, entry.name) : entry.name;
          files.push({ id: idFor(relative), name: entry.name, kind, file: path.join(location, entry.name) });
          if (files.length > 500) throw new Error('El reporte contiene demasiados archivos de evidencia.');
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    };
    await add('', '.html', 'html');
    await add('Evidencias_PDF', '.pdf', 'pdf');
    await add('Evidencia_Video', '.webm', 'video');
    return files.sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    if (error.code === 'ENOENT') throw missing('El reporte ya no está disponible.');
    throw error;
  }
}

export async function listReportAssets(root, report) {
  if (typeof report !== 'string' || !reportPattern.test(report)) throw missing('Reporte no disponible.');
  const base = path.join(root, 'WEB', 'src', 'test', 'reports');
  const directory = path.join(base, report);
  await safeDirectory(base);
  await safeDirectory(directory);
  const files = [];
  let totalSize = 0;
  const add = async (location, folder, allowed) => {
    try {
      await safeDirectory(location);
      for (const entry of await readdir(location, { withFileTypes: true })) {
        if (!entry.isFile() || entry.isSymbolicLink() || !allowed(entry.name)) continue;
        const file = path.join(location, entry.name);
        const info = await lstat(file);
        if (!info.isFile() || info.isSymbolicLink()) continue;
        totalSize += info.size;
        if (info.size > 25 * 1024 * 1024 || totalSize > 200 * 1024 * 1024 || files.length >= 1000) {
          throw Object.assign(new Error('El informe supera el límite de recursos permitido.'), { status: 413 });
        }
        const name = folder ? `${folder}/${entry.name}` : entry.name;
        files.push({ id: idFor(name), name, file });
      }
    } catch (error) {
      if (error.code !== 'ENOENT' || !folder) throw error;
    }
  };
  await add(directory, '', (name) => /^(overview-features\.html|report-feature-\d+\.html|main\.js|style\.css|icon\.ico|logo_tsoft\.png)$/.test(name));
  await add(path.join(directory, 'screenshots'), 'screenshots', (name) => /\.(png|jpe?g)$/i.test(name));
  const main = files.find((item) => item.name === 'main.js');
  if (main) {
    const template = path.join(root, 'WEB', 'src', 'test', 'resources', 'template_html', 'main.js');
    if (!(await readFile(main.file)).equals(await readFile(template))) {
      throw new Error('El script del reporte no coincide con la plantilla local del framework.');
    }
  }
  if (!files.some((item) => item.name === 'overview-features.html')) throw missing('No se encontró el informe HTML.');
  return files;
}

export async function evidenceForExecution(files, run) {
  const started = Date.parse(run.startedAt);
  const finished = run.finishedAt ? Date.parse(run.finishedAt) : Date.now();
  const wordDirectories = new Map();
  const filtered = [];
  let omittedPdfs = 0;
  for (const file of files) {
    if (file.kind !== 'pdf') {
      filtered.push(file);
      continue;
    }
    let belongsToRun = false;
    if (Number.isFinite(started) && Number.isFinite(finished) && started <= finished) {
      const directory = path.join(path.dirname(path.dirname(file.file)), 'Evidencias_Word');
      if (!wordDirectories.has(directory)) {
        try {
          await safeDirectory(directory);
          wordDirectories.set(directory, true);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          wordDirectories.set(directory, false);
        }
      }
      if (wordDirectories.get(directory)) {
        const wordFile = path.join(directory, `${path.parse(file.name).name}.docx`);
        try {
          const info = await lstat(wordFile);
          belongsToRun = info.isFile() && !info.isSymbolicLink()
            && info.mtimeMs >= started && info.mtimeMs <= finished;
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
    }
    if (belongsToRun) filtered.push(file);
    else omittedPdfs += 1;
  }
  return { files: filtered, omittedPdfs };
}
