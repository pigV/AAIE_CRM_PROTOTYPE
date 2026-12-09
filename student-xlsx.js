'use strict';

const STU_XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const STU_XLSX_SHEET = '学生信息表';
const STU_XLSX_XMLNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const STU_XLSX_RELNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function stuDownloadFile(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stuZipStored(files) {
  const encoder = new TextEncoder();
  const parts = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = encoder.encode(content);
    let crc = 0xffffffff;
    for (const value of data) {
      crc ^= value;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = new DataView(new ArrayBuffer(30));
    const entry = new DataView(new ArrayBuffer(46));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    parts.push(local.buffer, name, data);
    directory.push(entry.buffer, name);
    offset += local.byteLength + name.length + data.length;
    directorySize += entry.byteLength + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, directory.length / 2, true);
  end.setUint16(10, directory.length / 2, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end.buffer], { type: STU_XLSX_TYPE });
}

function stuWorkbook(values = {}) {
  const contentTypes = 'http://schemas.openxmlformats.org/package/2006/content-types';
  const packageRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const rows = [
    ['AAIE 学生信息导入模板'],
    ['填写说明', '请只填写 E 列。日期使用 YYYY-MM-DD。'],
    ['分区', '中文字段', '系统字段', '必填', '家长/学生填写', '可选项'],
    ...Object.entries(STU_FIELD_MAP).map(([key, meta]) => [
      meta.sectionTitle, meta.label, key, meta.required ? '是' : '否',
      Array.isArray(values[key]) ? values[key].join('、') : values[key] || '',
      (meta.options || []).map((option) => option.split('|').at(-1)).join(' / '),
    ]),
  ];
  const sheetRows = rows.map((row, index) => {
    const rowNumber = index + 1;
    return '<row r="' + rowNumber + '">' + row.map((value, col) =>
      '<c t="inlineStr" r="' + 'ABCDEF'[col] + rowNumber + '"><is><t>' + esc(value) + '</t></is></c>').join('') + '</row>';
  }).join('');
  return stuZipStored({
    '[Content_Types].xml': '<Types xmlns="' + contentTypes + '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': '<Relationships xmlns="' + packageRels + '"><Relationship Id="rId1" Type="' + STU_XLSX_RELNS + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<workbook xmlns="' + STU_XLSX_XMLNS + '" xmlns:r="' + STU_XLSX_RELNS + '"><sheets><sheet name="' + STU_XLSX_SHEET + '" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="' + packageRels + '"><Relationship Id="rId1" Type="' + STU_XLSX_RELNS + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet xmlns="' + STU_XLSX_XMLNS + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="19" customWidth="1"/><col min="2" max="3" width="29" customWidth="1"/><col min="5" max="6" width="42" customWidth="1"/></cols><sheetData>' + sheetRows + '</sheetData></worksheet>',
  });
}

async function stuReadZipDirectory(file, bad) {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const decoder = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (end >= Math.max(0, buffer.byteLength - 65557)) {
    if (view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === buffer.byteLength) break;
    end--;
  }
  if (end < Math.max(0, buffer.byteLength - 65557)) throw bad();
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if (!count || count > 500 || offset >= end) throw bad();
  const entries = new Map();
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw bad();
    const nameLength = view.getUint16(offset + 28, true);
    const next = offset + 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    if (next > end) throw bad();
    const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameLength));
    entries.set(name, { method: view.getUint16(offset + 10, true), length: view.getUint32(offset + 20, true),
      size: view.getUint32(offset + 24, true), start: view.getUint32(offset + 42, true) });
    offset = next;
  }
  return { buffer, view, decoder, end, entries };
}

async function stuZipMemberBytes(zip,entry,limit,bad) {
  const {buffer,view,end} = zip;
  if (!entry || entry.size>limit || entry.start+30>end || view.getUint32(entry.start,true)!==0x04034b50) throw bad();
  const start=entry.start+30+view.getUint16(entry.start+26,true)+view.getUint16(entry.start+28,true);
  if (start+entry.length>end) throw bad();
  const content=new Uint8Array(buffer,start,entry.length);
  if (entry.method===0 && entry.length===entry.size) return content;
  if (entry.method!==8) throw bad();
  const reader=new Blob([content]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks=[];
  let bytes=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      bytes+=value.length;
      if (bytes>entry.size || bytes>limit) { await reader.cancel(); throw bad(); }
      chunks.push(value);
    }
  } catch { throw bad(); }
  if (bytes!==entry.size) throw bad();
  return new Blob(chunks);
}

async function stuReadWorkbook(file) {
  const limit = 4 * 1024 * 1024;
  if (!file || !/\.xlsx$/i.test(file.name) || file.size > limit) throw new Error('请选择不超过 4 MB 的 .xlsx 建档模板。');
  const bad = () => new Error('无法读取 Excel 文件。请检查文件是否为有效的 AAIE 建档模板。');
  const zip = await stuReadZipDirectory(file,bad);
  const {entries}=zip;
  const documentAt = async (name) => {
    const bytes = await stuZipMemberBytes(zip,zip.entries.get(name),limit,bad);
    const decoded = await new Blob([bytes]).text();
    const doc = new DOMParser().parseFromString(decoded, 'application/xml');
    if (doc.doctype || doc.querySelector('parsererror')) throw bad();
    return doc;
  };
  const workbook = await documentAt('xl/workbook.xml');
  const sheet = [...workbook.getElementsByTagNameNS('*', 'sheet')].find((node) => node.getAttribute('name') === STU_XLSX_SHEET);
  if (!sheet) throw new Error('模板中找不到“学生信息表”工作表。');
  const relationships = await documentAt('xl/_rels/workbook.xml.rels');
  const relationId = sheet.getAttributeNS(STU_XLSX_RELNS, 'id');
  const target = [...relationships.getElementsByTagNameNS('*', 'Relationship')]
    .find((node) => node.getAttribute('Id') === relationId && node.getAttribute('TargetMode') !== 'External')
    ?.getAttribute('Target') || '';
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  if (!/^xl\/worksheets\/[\w.-]+\.xml$/.test(path)) throw bad();

  const worksheet = await documentAt(path);
  const shared = entries.has('xl/sharedStrings.xml')
    ? [...(await documentAt('xl/sharedStrings.xml')).getElementsByTagNameNS('*', 'si')].map((node) =>
      [...node.getElementsByTagNameNS('*', 't')].map((text) => text.textContent).join('')) : [];
  const valueOf = (cell) => {
    if (!cell) return '';
    const type = cell.getAttribute('t');
    const value = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent || '';
    if (type === 's') return shared[Number(value)] || '';
    if (type === 'inlineStr') return [...cell.getElementsByTagNameNS('*', 't')].map((node) => node.textContent).join('');
    return value;
  };
  const values = new Map();
  for (const row of worksheet.getElementsByTagNameNS('*', 'row')) {
    const number = Number(row.getAttribute('r'));
    if (number < 4) continue;
    const cells = [...row.getElementsByTagNameNS('*', 'c')];
    const field = valueOf(cells.find((cell) => cell.getAttribute('r') === 'C' + number)).trim();
    if (Object.hasOwn(STU_FIELD_MAP, field)) values.set(field, valueOf(cells.find((cell) => cell.getAttribute('r') === 'E' + number)).trim());
  }
  if (values.size < Math.max(10, Math.floor(Object.keys(STU_FIELD_MAP).length / 2))) {
    throw new Error('模板的系统字段缺失或已被修改。');
  }
  const form = new FormData();
  for (const [key, text] of values) {
    const meta = STU_FIELD_MAP[key];
    const options = (meta.options || []).map((option) => option.split('|'));
    const optionValue = (raw) => options.find(([value, label]) => value === raw || label === raw)?.[0] || raw;
    if (meta.type === 'checkbox') {
      text.split(/[,，;；、\n]+/).map((part) => part.trim()).filter(Boolean).forEach((part) => form.append(key, optionValue(part)));
    } else if (meta.type === 'date' && /^\d{4,5}$/.test(text)) {
      const date = new Date(Date.UTC(1899, 11, 30) + Number(text) * 86400000);
      form.set(key, stuIsoToAu(date.toISOString()));
    } else {
      form.set(key, meta.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(text) ? stuIsoToAu(text) : optionValue(text));
    }
  }
  return form;
}
