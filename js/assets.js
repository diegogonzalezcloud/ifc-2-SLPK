// assets.js · Autodesk Forma Build Assets export (.xlsx / .csv): reading, column detection and join with IFC objects.
// XLSX is a global from vendor/misc/xlsx.full.min.js (SheetJS).

/** Forma module links, in the order they appear in the SLPK. Asset is per item; the rest point to the module. */
export const FORMA_MODULES = [
  { field: 'FORMA_ASSET', label: 'Asset', url: (p, id) => `https://acc.autodesk.com/build/assets/projects/${p}/assets?assetId=${encodeURIComponent(id)}` },
  { field: 'FORMA_FILES', label: 'Files', url: p => `https://acc.autodesk.com/build/files/projects/${p}` },
  { field: 'FORMA_PACKAGES', label: 'Packages', url: p => `https://acc.autodesk.com/build/files/projects/${p}?viewModel=detail&moduleId=packages` },
  { field: 'FORMA_PHOTOS', label: 'Photos', url: p => `https://acc.autodesk.com/build/photos/projects/${p}/photos` },
  { field: 'FORMA_SHEETS', label: 'Sheets', url: p => `https://acc.autodesk.com/build/sheets/projects/${p}` },
  { field: 'FORMA_FORMS', label: 'Forms', url: p => `https://acc.autodesk.com/build/forms/projects/${p}` },
  { field: 'FORMA_CORRESPONDENCE', label: 'Correspondence', url: p => `https://acc.autodesk.com/build/correspondence/projects/${p}` },
  { field: 'FORMA_ISSUES', label: 'Issues', url: p => `https://acc.autodesk.com/build/issues/projects/${p}` },
];

/** Status colours (sRGB 0..255). Known Forma-style statuses first; others get the fallback palette in order. */
const STATUS_COLORS = {
  'surveyed': [140, 140, 140], 'specified': [80, 80, 80], 'operational': [122, 176, 48], 'operative': [6, 150, 215],
  'inspection required': [245, 158, 11], 'under maintenance': [6, 150, 215], 'out of service': [215, 78, 38],
  'decommissioned': [135, 90, 200], 'closed': [135, 90, 200], 'work in progress': [80, 80, 80],
};
const FALLBACK = [[0, 150, 136], [233, 30, 99], [121, 85, 72], [63, 81, 181], [205, 220, 57], [255, 87, 34], [96, 125, 139]];
export const NON_ASSET_COLOR = [236, 236, 236];
export const ASSET_NO_STATUS_COLOR = [255, 194, 14];

export function statusPalette(statuses) {
  const out = new Map(); let k = 0;
  for (const s of statuses) out.set(s, STATUS_COLORS[String(s).trim().toLowerCase()] || FALLBACK[k++ % FALLBACK.length]);
  return out;
}

const norm = s => String(s ?? '').trim().toLowerCase().replace(/[\s_\-/()]+/g, '');

/** Reads the first sheet (or the one named "Assets"). Returns { headers, rows } with rows as arrays. */
export function readAssetTable(buffer, fileName = '') {
  const wb = XLSX.read(buffer, { type: 'array', raw: /\.csv$/i.test(fileName), codepage: 65001 });
  const name = wb.SheetNames.find(n => /^assets?$/i.test(n.trim())) || wb.SheetNames[0];
  const grid = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true, blankrows: false });
  const headerRow = grid.findIndex(r => r.some(c => /b3f\s*id|asset\s*id|^name$/i.test(String(c))));
  const h = headerRow >= 0 ? headerRow : 0;
  const headers = grid[h].map((c, i) => String(c).trim() || `Column ${i + 1}`);
  const rows = grid.slice(h + 1).filter(r => r.some(c => c !== '' && c != null)).map(r => headers.map((_, i) => (r[i] ?? '')));
  return { sheet: name, headers, rows };
}

/** Finds the standard columns by name. Missing ones are -1. */
export function detectColumns(headers) {
  const find = (...names) => { for (const n of names) { const i = headers.findIndex(h => norm(h) === norm(n)); if (i >= 0) return i; } return -1; };
  return {
    id: find('B3F ID', 'B3FID', 'Id', 'Asset UUID'),
    name: find('Name', 'Asset Name'),
    category: find('Category', 'Asset Category'),
    status: find('Status', 'Asset Status'),
    description: find('Description'),
    lat: find('Latitude', 'Lat'),
    lon: find('Longitude', 'Lon', 'Long', 'Lng'),
    join: find('GlobalId', 'IFCguid', 'IfcGlobalId', 'IFC GUID', 'IfcGUID', 'Global Id', 'GUID'),
  };
}

/** Columns that carry data in at least one row. */
export function filledColumns(table) {
  return table.headers.map((_, i) => i).filter(i => table.rows.some(r => String(r[i]).trim() !== ''));
}

export const IFC_BASE_FIELDS = ['GlobalId', 'Tag', 'Name', 'Description'];
export function ifcFieldValue(f, field) {
  switch (field) {
    case 'GlobalId': return f.globalId; case 'Tag': return f.tag; case 'Name': return f.name; case 'Description': return f.description;
    default: return f.props[field];
  }
}
export function ifcFieldList(features) {
  const props = new Set();
  for (const f of features) for (const k of Object.keys(f.props)) props.add(k);
  return [...IFC_BASE_FIELDS, ...[...props].sort()];
}

// GlobalId is case-sensitive (IFC base64); other keys are compared trimmed and case-insensitive.
const keyOf = (v, field) => { const s = String(v ?? '').trim(); return field === 'GlobalId' ? s : s.toLowerCase(); };

function indexIfc(features, field) {
  const map = new Map();
  features.forEach((f, i) => {
    const v = ifcFieldValue(f, field);
    if (v === undefined || v === null || String(v).trim() === '') return;
    const k = keyOf(v, field);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  });
  return map;
}

/** Tries every filled Excel column against every IFC field and returns the pair with most matches. */
export function suggestJoin(table, features, preferredCol = -1) {
  const fields = ifcFieldList(features), cols = filledColumns(table);
  const order = preferredCol >= 0 ? [preferredCol, ...cols.filter(c => c !== preferredCol)] : cols;
  let best = { col: -1, field: 'GlobalId', matches: 0 };
  const indexes = new Map();
  for (const field of fields) {
    const idx = indexIfc(features, field);
    if (!idx.size) continue;
    indexes.set(field, idx);
  }
  for (const col of order) {
    for (const [field, idx] of indexes) {
      let n = 0;
      for (const r of table.rows) if (idx.has(keyOf(r[col], field))) n++;
      if (n > best.matches) best = { col, field, matches: n };
    }
    if (col === preferredCol && best.matches === table.rows.length) break;
  }
  return best;
}

export function parseCoord(v) {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Joins rows to features. Returns { byFeature: Map(featureIndex -> rowIndex), unlinked: [rowIndex], duplicates, ambiguous }. */
export function joinAssets(table, features, col, field) {
  const idx = indexIfc(features, field), byFeature = new Map(), unlinked = [];
  let duplicates = 0, ambiguous = 0;
  table.rows.forEach((r, ri) => {
    const hits = idx.get(keyOf(r[col], field));
    if (!hits) { unlinked.push(ri); return; }
    if (hits.length > 1) ambiguous++;
    for (const fi of hits) {
      if (byFeature.has(fi)) { duplicates++; continue; }
      byFeature.set(fi, ri);
    }
  });
  return { byFeature, unlinked, duplicates, ambiguous };
}

/** Accepts a project id or any Forma/ACC URL that contains /projects/{id}. */
export function parseProjectId(text) {
  const s = String(text || '').trim();
  const m = s.match(/projects\/(?:b\.)?([0-9a-f-]{36})/i) || s.match(/^(?:b\.)?([0-9a-f-]{36})$/i);
  return m ? m[1].toLowerCase() : '';
}

/** ArcGIS-safe field names: A-Z, 0-9, _; no leading digit; max 31 chars; unique against `taken`. */
export function sanitizeField(name, taken) {
  let s = String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'FIELD';
  if (/^\d/.test(s)) s = 'F_' + s;
  s = s.slice(0, 31);
  let out = s, k = 2;
  while (taken.has(out)) { const suf = '_' + k++; out = s.slice(0, 31 - suf.length) + suf; }
  taken.add(out);
  return out;
}
