// slpk-writer.js · writes an Esri Scene Layer Package (I3S 1.7, layer type 3DObject, MeshPyramids profile).
// Based on the I3S writer of Open Federation Viewer (OGV3 · js/io/export-slpk.js), reduced to what this app needs.
// One node holds every feature; each feature has its own colour per vertex and a row in the attribute buffers.
// JSZip and pako are globals from vendor/misc.

const gzip = data => pako.gzip(typeof data === 'string' ? new TextEncoder().encode(data) : data);
const uuid = () => crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });

/** Output CRS options. 'webmerc' (EPSG:3857) opens in global scenes in ArcGIS Online; 'project' keeps the IFC CRS (local scene). */
export function outputCrs(mode, georef) {
  return mode === 'project' ? { epsg: georef.epsg, name: georef.crsName } : { epsg: 3857, name: 'WGS 84 / Pseudo-Mercator' };
}

/** Converts the scene features (IFC local coordinates + offset) into a triangle soup in the output CRS. */
function buildGeometry(features, georef, out) {
  const conv = out.epsg === georef.epsg ? null : proj4('EPSG:' + georef.epsg, 'EPSG:' + out.epsg);
  let vertexCount = 0;
  for (const f of features) vertexCount += f.indices.length;
  const pos = new Float64Array(vertexCount * 3), nor = new Float32Array(vertexCount * 3), col = new Uint8Array(vertexCount * 4);
  const ranges = [];
  let v = 0;
  const { a, b } = georef;
  for (const f of features) {
    const p = f.positions, n = f.normals, ix = f.indices, [ox, oy] = f.offset;
    const fixed = f.color ? [f.color[0], f.color[1], f.color[2], 255] : null;
    // Project each distinct vertex once, then expand the index list into a triangle soup.
    const count = p.length / 3, proj = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) {
      let [e, nn, h] = georef.toProjected(p[i * 3] + ox, p[i * 3 + 1] + oy, p[i * 3 + 2]);
      if (conv) [e, nn] = conv.forward([e, nn]);
      proj[i * 3] = e; proj[i * 3 + 1] = nn; proj[i * 3 + 2] = h;
    }
    const start = v / 3;
    for (let k = 0; k < ix.length; k++) {
      const i = ix[k];
      pos[v * 3] = proj[i * 3]; pos[v * 3 + 1] = proj[i * 3 + 1]; pos[v * 3 + 2] = proj[i * 3 + 2];
      const nx = n[i * 3], ny = n[i * 3 + 1];
      nor[v * 3] = a * nx - b * ny; nor[v * 3 + 1] = b * nx + a * ny; nor[v * 3 + 2] = n[i * 3 + 2];
      if (fixed) col.set(fixed, v * 4);
      else {
        const c = f.ifcColors;
        col[v * 4] = Math.round(c[i * 4] * 255); col[v * 4 + 1] = Math.round(c[i * 4 + 1] * 255);
        col[v * 4 + 2] = Math.round(c[i * 4 + 2] * 255); col[v * 4 + 3] = Math.round(Math.min(1, Math.max(0, c[i * 4 + 3])) * 255);
      }
      v++;
    }
    ranges.push([start, v / 3 - 1]); // first and last triangle of the feature (inclusive)
  }
  let xmin = Infinity, ymin = Infinity, zmin = Infinity, xmax = -Infinity, ymax = -Infinity, zmax = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y; if (y > ymax) ymax = y; if (z < zmin) zmin = z; if (z > zmax) zmax = z;
  }
  const bounds = { xmin, ymin, zmin, xmax, ymax, zmax,
    center: [(xmin + xmax) / 2, (ymin + ymax) / 2, (zmin + zmax) / 2],
    halfSize: [Math.max(0.01, (xmax - xmin) / 2), Math.max(0.01, (ymax - ymin) / 2), Math.max(0.01, (zmax - zmin) / 2)] };
  return { pos, nor, col, ranges, vertexCount, bounds };
}

/** Geometry buffer: header, positions (relative to the node centre), normals, colours, feature ids, face ranges. */
function encodeGeometry(g, objectIds) {
  const vc = g.vertexCount, fc = objectIds.length, c = g.bounds.center;
  const buf = new ArrayBuffer(8 + vc * 12 + vc * 12 + vc * 4 + fc * 8 + fc * 8), dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, vc, true); dv.setUint32(o + 4, fc, true); o += 8;
  for (let i = 0; i < vc; i++) {
    dv.setFloat32(o, g.pos[i * 3] - c[0], true); dv.setFloat32(o + 4, g.pos[i * 3 + 1] - c[1], true); dv.setFloat32(o + 8, g.pos[i * 3 + 2] - c[2], true); o += 12;
  }
  for (let i = 0; i < vc * 3; i++) { dv.setFloat32(o, g.nor[i], true); o += 4; }
  new Uint8Array(buf, o, vc * 4).set(g.col); o += vc * 4;
  for (const id of objectIds) { dv.setBigUint64(o, BigInt(id), true); o += 8; }
  for (const [s, e] of g.ranges) { dv.setUint32(o, s, true); dv.setUint32(o + 4, e, true); o += 8; }
  return new Uint8Array(buf);
}

function stringAttribute(values) {
  const enc = new TextEncoder(), arr = values.map(v => enc.encode(String(v ?? ''))), sizes = arr.map(a => a.length + 1);
  const total = sizes.reduce((s, n) => s + n, 0), buf = new ArrayBuffer(8 + 4 * arr.length + total), dv = new DataView(buf), u = new Uint8Array(buf);
  dv.setUint32(0, arr.length, true); dv.setUint32(4, total, true);
  let o = 8;
  for (const n of sizes) { dv.setUint32(o, n, true); o += 4; }
  for (const a of arr) { u.set(a, o); o += a.length; u[o++] = 0; }
  return u;
}

function uint32Attribute(values) {
  const buf = new ArrayBuffer(4 + 4 * values.length), dv = new DataView(buf);
  dv.setUint32(0, values.length, true);
  values.forEach((v, i) => dv.setUint32(4 + i * 4, Number(v) >>> 0, true));
  return new Uint8Array(buf);
}

const FIELD_LENGTH = { NAME: 512, ASSET_DESCRIPTION: 2048 };

/**
 * scene: from scene-data.buildScene. options: { name, crsMode: 'webmerc' | 'project', onlyAssets }.
 * Returns { blob, features, vertices, triangles, epsg }.
 */
export async function writeSlpk(scene, georef, { name = 'IFC', crsMode = 'webmerc', onlyAssets = false, generator = 'ifc-2-SLPK' } = {}) {
  if (!georef) throw new Error('The model has no georeferencing');
  const features = scene.features.filter(f => !onlyAssets || f.isAsset);
  if (!features.length) throw new Error('There are no objects to export');
  const out = outputCrs(crsMode, georef);
  const geom = buildGeometry(features, georef, out);
  const objectIds = features.map((_, i) => i + 1);
  const b = geom.bounds, sr = { wkid: out.epsg, latestWkid: out.epsg }, crsUri = `http://www.opengis.net/def/crs/EPSG/0/${out.epsg}`;
  const fields = scene.fields;

  const fieldDefs = fields.map(n => n === 'OBJECTID'
    ? { name: n, type: 'esriFieldTypeOID', alias: n }
    : { name: n, type: 'esriFieldTypeString', alias: n, length: FIELD_LENGTH[n] || (n.startsWith('FORMA_') ? 512 : 255) });
  const attributeStorageInfo = fields.map((n, i) => n === 'OBJECTID'
    ? { key: `f_${i}`, name: n, header: [{ property: 'count', valueType: 'UInt32' }], ordering: ['attributeValues'], attributeValues: { valueType: 'UInt32', valuesPerElement: 1 } }
    : { key: `f_${i}`, name: n, header: [{ property: 'count', valueType: 'UInt32' }, { property: 'attributeValuesByteCount', valueType: 'UInt32' }],
        ordering: ['attributeByteCounts', 'attributeValues'], attributeByteCounts: { valueType: 'UInt32', valuesPerElement: 1 },
        attributeValues: { valueType: 'String', encoding: 'UTF-8', valuesPerElement: 1 } });

  const geometryBuffer = { offset: 8, position: { type: 'Float32', component: 3 }, normal: { type: 'Float32', component: 3 }, color: { type: 'UInt8', component: 4 },
    featureId: { type: 'UInt64', component: 1, binding: 'per-feature' }, faceRange: { type: 'UInt32', component: 2, binding: 'per-feature' } };
  const defaultGeometrySchema = { geometryType: 'triangles', header: [{ property: 'vertexCount', type: 'UInt32' }, { property: 'featureCount', type: 'UInt32' }],
    topology: 'PerAttributeArray', ordering: ['position', 'normal', 'color'],
    vertexAttributes: { position: { valueType: 'Float32', valuesPerElement: 3 }, normal: { valueType: 'Float32', valuesPerElement: 3 }, color: { valueType: 'UInt8', valuesPerElement: 4 } },
    featureAttributeOrder: ['id', 'faceRange'], featureAttributes: { id: { valueType: 'UInt64', valuesPerElement: 1 }, faceRange: { valueType: 'UInt32', valuesPerElement: 2 } } };
  const obb = { center: b.center, halfSize: b.halfSize, quaternion: [0, 0, 0, 1] };

  const layer = {
    // Same layer header as the OGV3 writer, which is known to publish in ArcGIS Online.
    id: 0, version: '1.7', name, alias: name, layerType: '3DObject',
    description: (fields.some(n => n.startsWith('ASSET_')) ? 'IFC objects with Autodesk Forma Build Assets data' : 'IFC objects') + ' · generated in the browser by ifc-2-SLPK',
    capabilities: ['View', 'Query'], spatialReference: sr,
    store: { id: uuid(), profile: 'meshpyramids', resourcePattern: ['Geometry', 'Attributes'], version: '1.7',
      extent: [b.xmin, b.ymin, b.xmax, b.ymax], indexCRS: crsUri, vertexCRS: crsUri, normalReferenceFrame: 'vertex-reference-frame',
      attributeEncoding: 'application/octet-stream; version=1.7', geometryEncoding: 'application/octet-stream; version=1.7',
      lodType: 'MeshPyramid', lodModel: 'node-switching', defaultGeometrySchema },
    nodePages: { nodesPerPage: 64, rootIndex: 0, lodSelectionMetricType: 'maxScreenThreshold' },
    materialDefinitions: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 }, alphaMode: 'opaque', doubleSided: true, cullFace: 'none' }],
    geometryDefinitions: [{ topology: 'triangle', geometryBuffers: [geometryBuffer] }],
    objectIdField: 'OBJECTID', fields: fieldDefs, attributeStorageInfo,
    popupInfo: { title: '{NAME}', fieldInfos: fieldDefs.map(f => ({ fieldName: f.name, label: f.alias, visible: true })) },
    fullExtent: { xmin: b.xmin, ymin: b.ymin, xmax: b.xmax, ymax: b.ymax, zmin: b.zmin, zmax: b.zmax, spatialReference: sr },
  };
  const nodePage = { nodes: [{ index: 0, lodThreshold: 0, obb,
    mesh: { material: { definition: 0 }, geometry: { definition: 0, resource: 0, vertexCount: geom.vertexCount, featureCount: features.length }, attribute: { resource: 0 } } }] };

  // createFolders:false → the archive holds only resource files, no empty directory entries.
  const zip = new JSZip(), put = (path, data) => zip.file(path, gzip(data), { binary: true, compression: 'STORE', createFolders: false });
  put('3dSceneLayer.json.gz', JSON.stringify(layer));
  put('nodepages/0.json.gz', JSON.stringify(nodePage));
  put('nodes/0/geometries/0.bin.gz', encodeGeometry(geom, objectIds));
  fields.forEach((n, i) => {
    const values = features.map((f, k) => (n === 'OBJECTID' ? objectIds[k] : f.attrs[n] ?? ''));
    put(`nodes/0/attributes/f_${i}/0.bin.gz`, n === 'OBJECTID' ? uint32Attribute(values) : stringAttribute(values));
  });
  zip.file('metadata.json', JSON.stringify({ folderPattern: 'basic', archiveCompressionType: 'STORE', resourceCompressionType: 'GZIP', I3SVersion: '1.7', nodeCount: 1,
    generator, created: new Date().toISOString() }), { compression: 'STORE', createFolders: false });

  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/octet-stream' });
  return { blob, features: features.length, vertices: geom.vertexCount, triangles: geom.vertexCount / 3, epsg: out.epsg };
}
