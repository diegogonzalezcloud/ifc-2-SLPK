// ifc-reader.js · reads an IFC file in the browser with web-ifc.
// Output: one feature per IFC product with geometry, in local engineering coordinates (metres, Z up),
// plus its attributes and property sets, and the model georeferencing if the file has one.
import * as WebIFC from 'web-ifc';
import { Georef, ensureEpsg } from './geo.js';

let api = null;
async function getApi() {
  if (api) return api;
  api = new WebIFC.IfcAPI();
  api.SetWasmPath(new URL('../vendor/web-ifc/', import.meta.url).href, true);
  await api.Init();
  return api;
}

const val = x => (x && typeof x === 'object' && 'value' in x ? x.value : x);

/** STEP files sometimes carry raw UTF-8 bytes; web-ifc then returns them as Latin-1 characters. */
export function fixText(s) {
  if (typeof s !== 'string' || !/[À-ÿ][\u0080-¿]/.test(s)) return s;
  try { return decodeURIComponent(escape(s)); } catch { return s; }
}

function firstLine(id, type) {
  const ids = api.GetLineIDsWithType(id, type);
  return ids.size() ? api.GetLine(id, ids.get(0)) : null;
}

function parseEpsg(crs) {
  const text = [crs?.Name, crs?.Description, crs?.GeodeticDatum, crs?.MapProjection, crs?.MapZone].map(val).filter(Boolean).join(' ');
  const m = text.match(/EPSG\s*[:/ ]\s*(\d{4,6})/i) || text.match(/\b(258\d{2}|326\d{2}|327\d{2}|3857|4326|27700|2157)\b/);
  return m ? +m[1] : null;
}

function dms(v) {
  const a = Array.isArray(v) ? v.map(val).map(Number) : null;
  if (!a || !a.length) return null;
  const sign = a[0] < 0 || a.slice(1).some(x => x < 0) ? -1 : 1;
  return sign * (Math.abs(a[0]) + Math.abs(a[1] || 0) / 60 + Math.abs(a[2] || 0) / 3600 + Math.abs(a[3] || 0) / 3.6e9);
}

async function readGeoref(id) {
  const crs = firstLine(id, WebIFC.IFCPROJECTEDCRS), map = firstLine(id, WebIFC.IFCMAPCONVERSION);
  const epsg = parseEpsg(crs);
  if (!crs || !map || !epsg) return null;
  await ensureEpsg(epsg);
  const num = (x, d) => (Number.isFinite(+val(x)) && val(x) !== null ? +val(x) : d);
  return new Georef({
    epsg, crsName: fixText(val(crs.Name)) || `EPSG:${epsg}`, source: 'IfcMapConversion',
    eastings: num(map.Eastings, 0), northings: num(map.Northings, 0), height: num(map.OrthogonalHeight, 0),
    xAxisAbscissa: num(map.XAxisAbscissa, 1), xAxisOrdinate: num(map.XAxisOrdinate, 0), scale: num(map.Scale, 1) || 1,
  });
}

function readSite(id) {
  const site = firstLine(id, WebIFC.IFCSITE);
  const lat = dms(site?.RefLatitude), lon = dms(site?.RefLongitude);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, elevation: +val(site.RefElevation) || 0 } : null;
}

/** Property sets per product: { productExpressId: { 'Pset.Prop': value } }. */
function readProperties(id) {
  const out = new Map(), psetCache = new Map();
  const rels = api.GetLineIDsWithType(id, WebIFC.IFCRELDEFINESBYPROPERTIES);
  for (let i = 0; i < rels.size(); i++) {
    const rel = api.GetLine(id, rels.get(i));
    const defId = val(rel.RelatingPropertyDefinition);
    let props = psetCache.get(defId);
    if (!props) {
      props = {};
      try {
        const pset = api.GetLine(id, defId);
        const psetName = fixText(val(pset.Name)) || 'Pset';
        for (const ref of pset.HasProperties || []) {
          const p = api.GetLine(id, val(ref));
          if (!p || !('NominalValue' in p)) continue;
          const v = val(p.NominalValue);
          props[`${psetName}.${fixText(val(p.Name))}`] = typeof v === 'string' ? fixText(v) : v;
        }
      } catch { /* quantity sets and unsupported definitions are skipped */ }
      psetCache.set(defId, props);
    }
    for (const o of rel.RelatedObjects || []) {
      const oid = val(o);
      out.set(oid, Object.assign(out.get(oid) || {}, props));
    }
  }
  return out;
}

/** Reads the IFC. onProgress(text) is called with short status messages. */
export async function readIfc(buffer, onProgress = () => {}) {
  onProgress('Loading web-ifc…');
  await getApi();
  onProgress('Opening model…');
  const id = api.OpenModel(new Uint8Array(buffer), { COORDINATE_TO_ORIGIN: false });
  try {
    const schema = api.GetModelSchema(id);
    const georef = await readGeoref(id);
    const site = readSite(id);
    onProgress('Reading properties…');
    const props = readProperties(id);

    onProgress('Reading geometry…');
    const features = [];
    api.StreamAllMeshes(id, flat => {
      const pos = [], nor = [], col = [], idx = [];
      for (let g = 0; g < flat.geometries.size(); g++) {
        const pg = flat.geometries.get(g), m = pg.flatTransformation, c = pg.color;
        const geom = api.GetGeometry(id, pg.geometryExpressID);
        const v = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
        const ix = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
        const base = pos.length / 3;
        for (let k = 0; k < v.length; k += 6) {
          const x = v[k], y = v[k + 1], z = v[k + 2], nx = v[k + 3], ny = v[k + 4], nz = v[k + 5];
          // web-ifc returns Y-up world coordinates: IFC (X, Y, Z) = (x', -z', y')
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          const qx = m[0] * nx + m[4] * ny + m[8] * nz, qy = m[1] * nx + m[5] * ny + m[9] * nz, qz = m[2] * nx + m[6] * ny + m[10] * nz;
          const ql = Math.hypot(qx, qy, qz) || 1;
          pos.push(wx, -wz, wy);
          nor.push(qx / ql, -qz / ql, qy / ql);
          col.push(c.x, c.y, c.z, c.w);
        }
        for (let k = 0; k < ix.length; k++) idx.push(base + ix[k]);
        geom.delete?.();
      }
      if (!idx.length) return;
      const line = api.GetLine(id, flat.expressID);
      features.push({
        expressId: flat.expressID,
        globalId: val(line.GlobalId) || '',
        name: fixText(val(line.Name)) || '',
        description: fixText(val(line.Description)) || '',
        tag: val(line.Tag) || '',
        ifcClass: line.constructor?.name?.startsWith('Ifc') ? line.constructor.name : api.GetNameFromTypeCode(line.type),
        props: props.get(flat.expressID) || {},
        positions: new Float32Array(pos), normals: new Float32Array(nor), colors: new Float32Array(col),
        indices: pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx),
      });
    });
    onProgress(`${features.length} objects read`);
    return { schema, georef, site, features };
  } finally {
    api.CloseModel(id);
  }
}
