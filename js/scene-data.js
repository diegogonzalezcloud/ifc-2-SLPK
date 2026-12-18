// scene-data.js · turns the IFC model + (optional) Forma assets into the list of features that are shown and exported.
// Each output feature has geometry in IFC local coordinates (metres, Z up), an XY offset, a colour and its attributes.
import { FORMA_MODULES, NON_ASSET_COLOR, ASSET_NO_STATUS_COLOR, statusPalette, parseCoord, sanitizeField } from './assets.js';

function bboxXY(f) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const p = f.positions;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return { x0, y0, z0, x1, y1, z1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/** Vertical cylinder used as a marker for assets that have coordinates but no IFC object. */
function markerGeometry(x, y, z, radius = 3, height = 40, seg = 16) {
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(x + c * radius, y + s * radius, z, x + c * radius, y + s * radius, z + height);
    nor.push(c, s, 0, c, s, 0);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const top = pos.length / 3; pos.push(x, y, z + height); nor.push(0, 0, 1);
  const ring = pos.length / 3;
  for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; pos.push(x + Math.cos(a) * radius, y + Math.sin(a) * radius, z + height); nor.push(0, 0, 1); }
  for (let i = 0; i < seg; i++) idx.push(top, ring + i, ring + i + 1);
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint16Array(idx) };
}

/**
 * state: { model, georef, assets: null | { table, cols, join, projectId, links, priority, fields: [colIndex] } }
 * Returns { features, fields, legend, stats }.
 */
export function buildScene(state) {
  const { model, georef } = state, a = state.assets;
  const taken = new Set();
  // TAG holds the IFC Tag when the model has one (Revit writes its ElementId there).
  const hasTag = model.features.some(f => f.tag);
  const core = ['OBJECTID', 'NAME', 'IFC_CLASS', 'GLOBALID', ...(hasTag ? ['TAG'] : []), 'SOURCE'];
  core.forEach(n => taken.add(n));
  const assetCore = a ? ['IS_ASSET', 'ASSET_ID', 'ASSET_NAME', 'ASSET_CATEGORY', 'ASSET_STATUS', 'ASSET_DESCRIPTION'] : [];
  assetCore.forEach(n => taken.add(n));
  const links = a && a.links && a.projectId ? FORMA_MODULES : [];
  links.forEach(m => taken.add(m.field));
  const coreCols = a ? new Set([a.cols.id, a.cols.name, a.cols.category, a.cols.status, a.cols.description].filter(i => i >= 0)) : new Set();
  // The join column repeats GLOBALID when the link is made on the IFC GlobalId.
  if (a && a.join.field === 'GlobalId') coreCols.add(a.join.col);
  const custom = a ? a.fields.filter(i => !coreCols.has(i)).map(i => ({ col: i, field: sanitizeField(a.table.headers[i], taken) })) : [];
  const fields = [...core, ...assetCore, ...custom.map(c => c.field), ...links.map(m => m.field)];

  const cell = (row, i) => (i >= 0 ? row[i] : '');
  // Values edited in the viewer: Map(featureKey -> { FIELD: value }). They win over the IFC and the Excel.
  const edits = state.edits || new Map();
  const editedStatuses = [...edits.values()].map(e => e.ASSET_STATUS).filter(v => v !== undefined);
  const statuses = a ? [...new Set([...a.table.rows.map(r => cell(r, a.cols.status)), ...editedStatuses].map(s => String(s).trim()).filter(Boolean))] : [];
  const palette = statusPalette(statuses);
  const colorOfStatus = s => palette.get(String(s ?? '').trim()) || ASSET_NO_STATUS_COLOR;
  const applyEdits = (key, attrs) => { const e = edits.get(key); if (e) for (const [k, v] of Object.entries(e)) if (k in attrs || fields.includes(k)) attrs[k] = v; return attrs; };

  const assetAttrs = row => {
    const id = String(cell(row, a.cols.id)).trim();
    const out = { IS_ASSET: 'Yes', ASSET_ID: id, ASSET_NAME: cell(row, a.cols.name), ASSET_CATEGORY: cell(row, a.cols.category),
      ASSET_STATUS: cell(row, a.cols.status), ASSET_DESCRIPTION: cell(row, a.cols.description) };
    for (const c of custom) out[c.field] = row[c.col];
    for (const m of links) out[m.field] = m === FORMA_MODULES[0] ? (id ? m.url(a.projectId, id) : '') : m.url(a.projectId);
    return out;
  };
  const latLonOf = row => {
    if (!a || a.cols.lat < 0 || a.cols.lon < 0) return null;
    const lat = parseCoord(row[a.cols.lat]), lon = parseCoord(row[a.cols.lon]);
    return lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0) ? { lat, lon } : null;
  };

  const stats = { objects: model.features.length, linked: 0, unlinked: 0, markers: 0, moved: 0, maxMove: 0, noCoords: 0 };
  const features = [];
  const boxes = model.features.map(bboxXY);
  let zMin = Infinity; boxes.forEach(b => { if (b.z0 < zMin) zMin = b.z0; });

  model.features.forEach((f, i) => {
    const ri = a?.link?.byFeature.get(i);
    const row = ri !== undefined ? a.table.rows[ri] : null;
    let dx = 0, dy = 0;
    if (row) {
      stats.linked++;
      const ll = latLonOf(row);
      if (ll && georef && a.priority === 'asset') {
        const [x, y] = georef.fromLatLon(ll.lat, ll.lon);
        dx = x - boxes[i].cx; dy = y - boxes[i].cy;
        const d = Math.hypot(dx, dy);
        // Below 0.5 m the difference is rounding of the asset coordinates, not a real relocation.
        if (d > 0.5) { stats.moved++; stats.maxMove = Math.max(stats.maxMove, d); } else { dx = dy = 0; }
      }
    }
    const key = 'ifc:' + f.expressId;
    const attrs = applyEdits(key, { NAME: f.name || f.ifcClass, IFC_CLASS: f.ifcClass, GLOBALID: f.globalId, ...(hasTag ? { TAG: f.tag } : {}), SOURCE: 'IFC', ...(a ? { IS_ASSET: 'No' } : {}), ...(row ? assetAttrs(row) : {}) });
    features.push({ key, source: f, positions: f.positions, normals: f.normals, indices: f.indices, ifcColors: f.colors,
      offset: [dx, dy], color: row ? colorOfStatus(attrs.ASSET_STATUS) : (a ? NON_ASSET_COLOR : null), isAsset: !!row, attrs });
  });

  if (a?.link) {
    for (const ri of a.link.unlinked) {
      const row = a.table.rows[ri], ll = latLonOf(row);
      stats.unlinked++;
      if (!ll || !georef) { stats.noCoords++; continue; }
      const [x, y] = georef.fromLatLon(ll.lat, ll.lon);
      const under = boxes.find(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
      const g = markerGeometry(x, y, under ? under.z0 : (Number.isFinite(zMin) ? zMin : 0));
      stats.markers++;
      const key = 'row:' + ri;
      const attrs = applyEdits(key, { NAME: cell(row, a.cols.name) || 'Asset', IFC_CLASS: '', GLOBALID: '', ...(hasTag ? { TAG: '' } : {}), SOURCE: 'Asset location', ...assetAttrs(row) });
      features.push({ key, source: null, ...g, ifcColors: null, offset: [0, 0], color: colorOfStatus(attrs.ASSET_STATUS), isAsset: true, isMarker: true, attrs });
    }
  }
  features.forEach((f, i) => { f.attrs.OBJECTID = i + 1; });
  const legend = a ? [...statuses.map(s => ({ label: s, color: palette.get(s) })), { label: 'Not an asset', color: NON_ASSET_COLOR, key: 'nonAsset' }] : [];
  return { features, fields, legend, stats };
}
