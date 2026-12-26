import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import readExcelFile from 'read-excel-file/node';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import yauzl from 'yauzl';

const mainNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
const contentNs = 'http://schemas.openxmlformats.org/package/2006/content-types';
const extendedNs = 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties';
const valueNs = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';
const unsupported = /<(?:\w+:)?(?:mergeCells|tableParts|autoFilter|sheetProtection|extLst|conditionalFormatting|dataValidations|drawing|legacyDrawing)\b/;

function parseXml(xml) {
  const errors = [];
  const document = new DOMParser({ errorHandler: {
    warning: (message) => errors.push(message),
    error: (message) => errors.push(message),
    fatalError: (message) => errors.push(message),
  } }).parseFromString(xml, 'application/xml');
  if (errors.length || !document.documentElement) throw new Error('El Excel contiene XML inválido.');
  return document;
}

function elements(node, namespace, name) {
  return Array.from(node.getElementsByTagNameNS(namespace, name));
}

function columnName(number) {
  let result = '';
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(65 + (n - 1) % 26) + result;
  }
  return result;
}

function columnNumber(name) {
  return [...name].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
}

function xmlText(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function checkZipSize(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, archive) => {
      if (error) return reject(new Error('El Excel no es un archivo XLSX válido.'));
      let total = 0;
      const names = new Set();
      archive.on('error', () => reject(new Error('No se pudo leer el contenido del Excel.')));
      archive.on('entry', (entry) => {
        total += entry.uncompressedSize;
        if (total > 40 * 1024 * 1024 || names.size >= 1000 || names.has(entry.fileName)) {
          archive.close();
          reject(new Error('El contenido del Excel supera los límites o contiene archivos duplicados.'));
          return;
        }
        names.add(entry.fileName);
        archive.readEntry();
      });
      archive.on('end', resolve);
      archive.readEntry();
    });
  });
}

export async function inspectWorkbook(buffer) {
  if (buffer.length > 10 * 1024 * 1024) throw new Error('El Excel supera el límite de 10 MB.');
  await checkZipSize(buffer);
  let entries;
  try { entries = unzipSync(buffer); } catch { throw new Error('El Excel no es un archivo XLSX válido.'); }
  if (Object.values(entries).reduce((sum, entry) => sum + entry.length, 0) > 40 * 1024 * 1024) {
    throw new Error('El contenido descomprimido del Excel supera el límite permitido.');
  }
  const get = (name) => {
    if (!entries[name]) throw new Error('El Excel no contiene la estructura esperada.');
    return strFromU8(entries[name]);
  };
  const workbook = parseXml(get('xl/workbook.xml'));
  const relationships = parseXml(get('xl/_rels/workbook.xml.rels'));
  const links = new Map(elements(relationships, packageNs, 'Relationship').map((item) => [
    item.getAttribute('Id'), item.getAttribute('Target'),
  ]));
  const rowsBySheet = await readExcelFile(buffer);
  const sheets = [];
  for (const sheet of elements(workbook, mainNs, 'sheet')) {
    const name = sheet.getAttribute('name');
    const target = links.get(sheet.getAttributeNS(relNs, 'id'));
    if (!/^worksheets\/sheet[0-9]+\.xml$/.test(target || '')) throw new Error('La ubicación de una hoja no está soportada.');
    const file = `xl/${target}`;
    const xml = get(file);
    const document = parseXml(xml);
    const rowElements = elements(document, mainNs, 'row');
    const numbers = rowElements.map((row) => Number(row.getAttribute('r')));
    const dimension = elements(document, mainNs, 'dimension');
    const reference = dimension.length === 1 ? dimension[0].getAttribute('ref') : '';
    const match = /^A1(?::([A-Z]+)([1-9][0-9]*))?$/.exec(reference);
    const data = rowsBySheet.find((item) => item.sheet === name);
    const headers = data?.data[0];
    if (!match || !Array.isArray(headers) || !headers.length || headers.length > 100
      || headers.some((header) => typeof header !== 'string' || !header.trim() || header.trim() !== header)
      || new Set(headers).size !== headers.length
      || numbers.some((number) => !Number.isInteger(number) || number < 1)
      || new Set(numbers).size !== numbers.length) {
      throw new Error(`La estructura de la hoja "${name}" no está soportada para agregar filas.`);
    }
    const maxRow = Math.max(1, Number(match[2] || 1), ...numbers);
    const supported = !unsupported.test(xml) && (xml.match(/<dimension\s+ref="[^"]+"\s*\/>/g) || []).length === 1
      && (xml.match(/<sheetData(?:\s[^>]*)?>/g) || []).length === 1
      && (xml.match(/<\/sheetData>/g) || []).length === 1;
    sheets.push({ name, headers, nextIndex: maxRow, supported, file, xml, reference, maxRow });
  }
  return { entries, sheets };
}

export function appendWorkbookRows(workbook, additions) {
  for (const addition of additions) {
    const sheet = workbook.sheets.find((item) => item.name === addition.hoja);
    if (!sheet || !sheet.supported) throw new Error(`No se puede agregar filas a la hoja "${addition.hoja}".`);
    if (sheet.maxRow + addition.filas.length > 1048576) throw new Error('La hoja excedería el límite de filas de Excel.');
    const rows = addition.filas.map((row, index) => {
      const number = sheet.maxRow + index + 1;
      const cells = sheet.headers.map((header, column) => {
        const value = row[header] ?? '';
        return `<c r="${columnName(column + 1)}${number}" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
      }).join('');
      return `<row r="${number}">${cells}</row>`;
    }).join('');
    const endRow = sheet.maxRow + addition.filas.length;
    const lastColumn = sheet.reference.includes(':') ? sheet.reference.match(/:([A-Z]+)/)[1] : 'A';
    const headerColumn = columnName(sheet.headers.length);
    const endColumn = columnNumber(lastColumn) > columnNumber(headerColumn) ? lastColumn : headerColumn;
    let xml = sheet.xml.replace('</sheetData>', `${rows}</sheetData>`);
    const dimension = `<dimension ref="A1:${endColumn}${endRow}"/>`;
    xml = xml.replace(/<dimension\s+ref="[^"]+"\s*\/>/, dimension);
    if (xml === sheet.xml || !xml.includes(dimension)) {
      throw new Error('No se pudo actualizar la dimensión de la hoja de forma segura.');
    }
    workbook.entries[sheet.file] = strToU8(xml);
  }
  return Buffer.from(zipSync(workbook.entries));
}

export function createWorkbookSheet(workbook, name) {
  if (workbook.sheets.some((sheet) => sheet.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('La hoja ya existe en el Excel.');
  }
  const entries = workbook.entries;
  const document = parseXml(strFromU8(entries['xl/workbook.xml']));
  const relationships = parseXml(strFromU8(entries['xl/_rels/workbook.xml.rels']));
  const types = parseXml(strFromU8(entries['[Content_Types].xml']));
  const sheets = elements(document, mainNs, 'sheets');
  if (sheets.length !== 1) throw new Error('El Excel no contiene una lista de hojas compatible.');
  const existingSheets = elements(document, mainNs, 'sheet');
  const sheetIds = existingSheets.map((sheet) => Number(sheet.getAttribute('sheetId')));
  if (sheetIds.some((id) => !Number.isSafeInteger(id) || id < 1)) throw new Error('Los identificadores de hojas no son válidos.');
  const existingRelationships = elements(relationships, packageNs, 'Relationship');
  const relationshipIds = new Set(existingRelationships.map((item) => item.getAttribute('Id')));
  const targets = new Set(existingRelationships.map((item) => item.getAttribute('Target')));
  const parts = new Set(elements(types, contentNs, 'Override').map((item) => item.getAttribute('PartName')));
  let number = 1;
  while (entries[`xl/worksheets/sheet${number}.xml`] || targets.has(`worksheets/sheet${number}.xml`)
    || parts.has(`/xl/worksheets/sheet${number}.xml`)) number++;
  let relNumber = 1;
  while (relationshipIds.has(`rId${relNumber}`)) relNumber++;
  const relId = `rId${relNumber}`;
  const sheet = document.createElementNS(mainNs, 'sheet');
  sheet.setAttribute('name', name);
  sheet.setAttribute('sheetId', String(Math.max(0, ...sheetIds) + 1));
  sheet.setAttributeNS(relNs, 'r:id', relId);
  sheets[0].appendChild(sheet);
  const relation = relationships.createElementNS(packageNs, 'Relationship');
  relation.setAttribute('Id', relId);
  relation.setAttribute('Type', `${relNs}/worksheet`);
  relation.setAttribute('Target', `worksheets/sheet${number}.xml`);
  relationships.documentElement.appendChild(relation);
  const override = types.createElementNS(contentNs, 'Override');
  override.setAttribute('PartName', `/xl/worksheets/sheet${number}.xml`);
  override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
  types.documentElement.appendChild(override);
  const serializer = new XMLSerializer();
  if (entries['docProps/app.xml']) {
    const properties = parseXml(strFromU8(entries['docProps/app.xml']));
    const heading = elements(properties, extendedNs, 'HeadingPairs');
    const titles = elements(properties, extendedNs, 'TitlesOfParts');
    if (heading.length || titles.length) {
      const headingVectors = heading.length === 1 ? elements(heading[0], valueNs, 'vector') : [];
      const titleVectors = titles.length === 1 ? elements(titles[0], valueNs, 'vector') : [];
      const variants = headingVectors.length === 1 ? elements(headingVectors[0], valueNs, 'variant') : [];
      const counts = variants.length === 2 ? elements(variants[1], valueNs, 'i4') : [];
      const titleValues = titleVectors.length === 1 ? elements(titleVectors[0], valueNs, 'lpstr') : [];
      if (counts.length !== 1 || Number(counts[0].textContent) !== existingSheets.length
        || Number(titleVectors[0]?.getAttribute('size')) !== existingSheets.length
        || titleValues.length !== existingSheets.length
        || titleValues.some((title, index) => title.textContent !== existingSheets[index].getAttribute('name'))) {
        throw new Error('Los metadatos de hojas del Excel no son compatibles con la creación segura.');
      }
      counts[0].textContent = String(existingSheets.length + 1);
      titleVectors[0].setAttribute('size', String(existingSheets.length + 1));
      const title = properties.createElementNS(valueNs, 'vt:lpstr');
      title.appendChild(properties.createTextNode(name));
      titleVectors[0].appendChild(title);
      entries['docProps/app.xml'] = strToU8(serializer.serializeToString(properties));
    }
  }
  entries['xl/workbook.xml'] = strToU8(serializer.serializeToString(document));
  entries['xl/_rels/workbook.xml.rels'] = strToU8(serializer.serializeToString(relationships));
  entries['[Content_Types].xml'] = strToU8(serializer.serializeToString(types));
  entries[`xl/worksheets/sheet${number}.xml`] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${mainNs}"><dimension ref="A1"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Ejecutar</t></is></c></row></sheetData></worksheet>`,
  );
  return Buffer.from(zipSync(entries));
}

export function deleteWorkbookSheet(workbook, name) {
  const index = workbook.sheets.findIndex((sheet) => sheet.name === name);
  if (index < 0) throw new Error('La hoja no existe en el Excel.');
  if (workbook.sheets.length < 2) throw new Error('No se puede eliminar la única hoja del Excel.');
  const entries = workbook.entries;
  const document = parseXml(strFromU8(entries['xl/workbook.xml']));
  const relationships = parseXml(strFromU8(entries['xl/_rels/workbook.xml.rels']));
  const types = parseXml(strFromU8(entries['[Content_Types].xml']));
  if (elements(document, mainNs, 'definedName').length) {
    throw new Error('El Excel tiene nombres definidos; no se puede eliminar una hoja de forma segura.');
  }
  const existingSheets = elements(document, mainNs, 'sheet');
  const sheet = existingSheets.find((item) => item.getAttribute('name') === name);
  const relId = sheet?.getAttributeNS(relNs, 'id');
  const relation = elements(relationships, packageNs, 'Relationship').find((item) => item.getAttribute('Id') === relId);
  const target = relation?.getAttribute('Target');
  if (!sheet || !/^worksheets\/sheet[0-9]+\.xml$/.test(target || '')) throw new Error('La ubicación de la hoja no está soportada.');
  const part = `xl/${target}`;
  const sheetRels = `xl/worksheets/_rels/${target.split('/').pop()}.rels`;
  if (entries[sheetRels]) {
    if (elements(parseXml(strFromU8(entries[sheetRels])), packageNs, 'Relationship').length) {
      throw new Error('La hoja tiene relaciones externas; no se puede eliminar de forma segura.');
    }
    delete entries[sheetRels];
  }
  const override = elements(types, contentNs, 'Override').find((item) => item.getAttribute('PartName') === `/${part}`);
  const serializer = new XMLSerializer();
  if (entries['docProps/app.xml']) {
    const properties = parseXml(strFromU8(entries['docProps/app.xml']));
    const heading = elements(properties, extendedNs, 'HeadingPairs');
    const titles = elements(properties, extendedNs, 'TitlesOfParts');
    if (heading.length || titles.length) {
      const headingVectors = heading.length === 1 ? elements(heading[0], valueNs, 'vector') : [];
      const titleVectors = titles.length === 1 ? elements(titles[0], valueNs, 'vector') : [];
      const variants = headingVectors.length === 1 ? elements(headingVectors[0], valueNs, 'variant') : [];
      const counts = variants.length === 2 ? elements(variants[1], valueNs, 'i4') : [];
      const titleValues = titleVectors.length === 1 ? elements(titleVectors[0], valueNs, 'lpstr') : [];
      if (counts.length !== 1 || Number(counts[0].textContent) !== existingSheets.length
        || Number(titleVectors[0]?.getAttribute('size')) !== existingSheets.length
        || titleValues.length !== existingSheets.length
        || titleValues.some((title, position) => title.textContent !== existingSheets[position].getAttribute('name'))) {
        throw new Error('Los metadatos de hojas del Excel no son compatibles con la eliminación segura.');
      }
      counts[0].textContent = String(existingSheets.length - 1);
      titleVectors[0].setAttribute('size', String(existingSheets.length - 1));
      titleVectors[0].removeChild(titleValues[index]);
      entries['docProps/app.xml'] = strToU8(serializer.serializeToString(properties));
    }
  }
  sheet.parentNode.removeChild(sheet);
  relation.parentNode.removeChild(relation);
  if (override) override.parentNode.removeChild(override);
  for (const view of elements(document, mainNs, 'workbookView')) {
    for (const attribute of ['activeTab', 'firstSheet']) if (view.hasAttribute(attribute)) view.setAttribute(attribute, '0');
  }
  delete entries[part];
  entries['xl/workbook.xml'] = strToU8(serializer.serializeToString(document));
  entries['xl/_rels/workbook.xml.rels'] = strToU8(serializer.serializeToString(relationships));
  entries['[Content_Types].xml'] = strToU8(serializer.serializeToString(types));
  return Buffer.from(zipSync(entries));
}

export function appendWorkbookColumn(workbook, sheetName, header) {
  const sheet = workbook.sheets.find((item) => item.name === sheetName);
  if (!sheet || !sheet.supported) throw new Error(`No se puede modificar la hoja "${sheetName}".`);
  if (sheet.headers.length >= 100) throw new Error('La hoja ya tiene el máximo de 100 columnas admitidas.');
  if (sheet.headers.some((item) => item.toLowerCase() === header.toLowerCase())) throw new Error('La columna ya existe.');
  const document = parseXml(sheet.xml);
  const rows = elements(document, mainNs, 'row').filter((row) => row.getAttribute('r') === '1');
  const dimensions = elements(document, mainNs, 'dimension');
  const cells = elements(document, mainNs, 'c');
  const dimensionColumn = sheet.reference.includes(':') ? sheet.reference.match(/:([A-Z]+)/)?.[1] : 'A';
  if (!dimensionColumn || columnNumber(dimensionColumn) > sheet.headers.length
    || rows.length !== 1 || dimensions.length !== 1 || cells.some((cell) => {
    const match = /^([A-Z]+)[1-9][0-9]*$/.exec(cell.getAttribute('r'));
    return !match || columnNumber(match[1]) > sheet.headers.length;
  })) throw new Error(`La hoja "${sheetName}" tiene celdas fuera de las columnas existentes.`);
  const cell = document.createElementNS(mainNs, 'c');
  cell.setAttribute('r', `${columnName(sheet.headers.length + 1)}1`);
  cell.setAttribute('t', 'inlineStr');
  const inline = document.createElementNS(mainNs, 'is');
  const text = document.createElementNS(mainNs, 't');
  text.appendChild(document.createTextNode(header));
  inline.appendChild(text);
  cell.appendChild(inline);
  rows[0].appendChild(cell);
  dimensions[0].setAttribute('ref', `A1:${columnName(sheet.headers.length + 1)}${sheet.maxRow}`);
  workbook.entries[sheet.file] = strToU8(new XMLSerializer().serializeToString(document));
  return Buffer.from(zipSync(workbook.entries));
}
