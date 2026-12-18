// main.js · UI wiring
import { readIfc } from './ifc-reader.js';
import { Viewer } from './viewer.js';
import { ensureEpsg, manualGeoref, loadManualGeoref, saveManualGeoref, georefFromPoints, parseLatLon, utmFor } from './geo.js';
import { pickOnMap } from './map-picker.js';
import { t, setLang, getLang, onLangChange } from './i18n.js';
import { readAssetTable, detectColumns, filledColumns, suggestJoin, joinAssets, ifcFieldList, parseProjectId, parseCoord } from './assets.js';
import { buildScene } from './scene-data.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;

/** App state. assets is null when no Forma export is loaded: the SLPK can still be exported from the IFC alone. */
export const state = { fileName: '', model: null, georef: null, assets: null, scene: null, selected: null };
window.ifc2slpk = state; // handy for debugging in the console

const viewer = new Viewer($('view3d'), { onPick: f => { state.selected = f; renderProps(); } });
window.ifc2slpkViewer = viewer; // for debugging and for the README screenshots

// ---------- language ----------
$('lang').value = getLang();
$('lang').addEventListener('change', e => setLang(e.target.value));
$('aboutBtn').addEventListener('click', () => $('aboutDlg').showModal());
onLangChange(() => { renderIfcStatus(); renderGeo(); renderAssets(); renderProps(); renderLegend(); renderExport(); });
setLang(getLang());

// ---------- drag & drop ----------
function dropZone(label, input, onFile) {
  input.addEventListener('change', e => { if (e.target.files[0]) onFile(e.target.files[0]); e.target.value = ''; });
  label.addEventListener('dragover', e => { e.preventDefault(); label.classList.add('over'); });
  label.addEventListener('dragleave', () => label.classList.remove('over'));
  label.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); label.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) onFile(f); });
}
dropZone($('ifcDrop'), $('ifcFile'), loadIfc);
dropZone($('assetDrop'), $('assetFile'), loadAssets);
// Dropping anywhere on the window works too: IFC or spreadsheet by extension.
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  for (const f of e.dataTransfer.files) { if (/\.ifc$/i.test(f.name)) loadIfc(f); else if (/\.(xlsx|xls|csv)$/i.test(f.name)) loadAssets(f); }
});

// ---------- scene refresh ----------
function refresh({ fit = false } = {}) {
  if (!state.model) return;
  state.scene = buildScene(state);
  const again = viewer.setFeatures(state.scene.features, { fit });
  state.selected = again;
  renderProps(); renderLegend(); renderAssets(); renderExport();
}

// ---------- step 1: IFC ----------
async function loadIfc(file) {
  Object.assign(state, { fileName: file.name, model: null, georef: null, selected: null, edits: new Map() });
  $('ifcStatus').textContent = t('reading', { name: file.name });
  renderProps();
  try {
    const model = await readIfc(await file.arrayBuffer(), msg => { $('ifcStatus').textContent = msg; });
    state.model = model;
    state.georef = model.georef;
    $('emptyView').classList.add('hidden');
    $('stepAssets').classList.remove('disabled');
    $('layerName').value = file.name.replace(/\.ifc$/i, '');
    $('exportStatus').dataset.done = '';
    state.pointsResult = null;
    initGeoMode();
    if (state.assets) relink();
    refresh({ fit: true });
    renderIfcStatus(); renderGeo();
  } catch (err) {
    console.error(err);
    $('ifcStatus').innerHTML = `<span class="bad">${esc(t('failed', { msg: err.message || err }))}</span>`;
  }
}

function renderIfcStatus() {
  const m = state.model;
  if (!m) return;
  const classes = {};
  m.features.forEach(f => { classes[f.ifcClass] = (classes[f.ifcClass] || 0) + 1; });
  const list = Object.entries(classes).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${esc(c)} (${n})`).join(', ');
  $('ifcStatus').innerHTML = `<span class="ok">${esc(state.fileName)}</span><dl>
    <dt>${t('objects')}</dt><dd>${t('loaded', { n: m.features.length, schema: esc(m.schema) })}</dd>
    <dt>${t('classes')}</dt><dd>${list}</dd></dl>`;
}

// ---------- step 2: georeferencing ----------
// Three methods: the IFC's own IfcMapConversion, reference points picked on the model, or the origin typed in.
const PTS_KEY = name => 'ifc2slpk-points-' + name;

function initGeoMode() {
  const m = state.model;
  state.refPoints = [null, null];
  $('pt1LL').value = ''; $('pt2LL').value = ''; $('pt1H').value = ''; $('ptRot').value = 0; $('ptStatus').textContent = '';
  // Reference points used before with this file name are restored.
  try {
    const saved = JSON.parse(localStorage.getItem(PTS_KEY(state.fileName)) || 'null');
    if (saved) {
      state.refPoints = saved.points; $('pt1LL').value = saved.ll1 || ''; $('pt2LL').value = saved.ll2 || '';
      $('pt1H').value = saved.h ?? ''; $('ptRot').value = saved.rot ?? 0;
    }
  } catch { /* ignore */ }
  $('geoMode').querySelector('[value=ifc]').disabled = !m.georef;
  state.geoMode = m.georef ? 'ifc' : 'points';
  $('geoMode').value = state.geoMode;
  fillGeoForm(loadManualGeoref() || (m.site ? siteToProjectedGuess(m.site) : null));
  viewer.setPointMarkers(state.refPoints);
}

$('geoMode').addEventListener('change', e => {
  state.geoMode = e.target.value;
  if (state.geoMode === 'ifc') { state.georef = state.model.georef; refresh(); }
  renderGeo();
});

function siteToProjectedGuess(site) {
  const { epsg } = utmFor(site.lat, site.lon);
  return { epsg, lat: site.lat, lon: site.lon, height: site.elevation, rotationDeg: 0 };
}

async function fillGeoForm(v) {
  if (!v) return;
  if (v.lat != null && v.eastings == null) {
    await ensureEpsg(v.epsg);
    const [e, n] = proj4('EPSG:4326', 'EPSG:' + v.epsg, [v.lon, v.lat]);
    v = { ...v, eastings: e, northings: n };
  }
  $('geoEpsg').value = v.epsg ?? ''; $('geoE').value = v.eastings != null ? (+v.eastings).toFixed(3) : '';
  $('geoN').value = v.northings != null ? (+v.northings).toFixed(3) : ''; $('geoH').value = v.height ?? 0; $('geoRot').value = v.rotationDeg ?? 0;
}

$('geoForm').addEventListener('submit', async e => {
  e.preventDefault();
  const v = { epsg: +$('geoEpsg').value, eastings: +$('geoE').value, northings: +$('geoN').value, height: +$('geoH').value || 0, rotationDeg: +$('geoRot').value || 0 };
  try {
    await ensureEpsg(v.epsg);
    state.georef = manualGeoref(v);
    saveManualGeoref(v);
    renderGeo(); refresh();
  } catch (err) {
    $('geoStatus').innerHTML = `<span class="bad">${esc(err.message)}</span>`;
  }
});

// Reference points
for (const i of [0, 1]) {
  $(`pick${i + 1}`).addEventListener('click', async () => {
    const btn = $(`pick${i + 1}`);
    btn.classList.add('on'); btn.textContent = t('clickModel');
    const p = await viewer.pickPoint();
    btn.classList.remove('on'); btn.textContent = t('pickOnModel');
    if (!p) return;
    state.refPoints[i] = p;
    viewer.setPointMarkers(state.refPoints);
    renderGeo();
  });
  $(`map${i + 1}`).addEventListener('click', async () => {
    const value = parseLatLon($(`pt${i + 1}LL`).value), other = parseLatLon($(`pt${2 - i}LL`).value);
    const g = state.georef, m = state.model;
    // Centre the map on what we know: this point, the other point, the current georeferencing or the IfcSite reference.
    let center = value || other;
    if (!center && g) { const [cx, cy] = modelCentre(); center = g.toLatLon(cx, cy); }
    if (!center && m.site) center = m.site;
    const ll = await pickOnMap({ title: t(i ? 'mapTitle2' : 'mapTitle1'), value, center, footprint: g ? footprint(g) : null, others: [other] });
    if (ll) { $(`pt${i + 1}LL`).value = `${ll.lat.toFixed(7)}, ${ll.lon.toFixed(7)}`; renderGeo(); }
  });
  $(`pt${i + 1}LL`).addEventListener('input', () => renderGeo());
}

/** Model bounding box as a lon/lat ring, to show the current placement on the map. */
function footprint(g) {
  const fs = state.model.features;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of fs) for (let i = 0; i < f.positions.length; i += 3) {
    const x = f.positions[i], y = f.positions[i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => { const ll = g.toLatLon(x, y); return [ll.lon, ll.lat]; });
}

$('ptApply').addEventListener('click', async () => {
  const [a, b] = state.refPoints, ll1 = parseLatLon($('pt1LL').value), ll2 = parseLatLon($('pt2LL').value);
  try {
    if (!a) throw new Error(t('needPoint1'));
    if (!ll1) throw new Error(t('needCoords1'));
    const usePt2 = !!(b && ll2);
    const res = await georefFromPoints({ p1: { ...a, ...ll1 }, p2: usePt2 ? { ...b, ...ll2 } : null, rotationDeg: +$('ptRot').value || 0, elevation: $('pt1H').value });
    state.georef = res.georef;
    state.pointsResult = res;
    if (usePt2) $('ptRot').value = res.rotationDeg.toFixed(3);
    localStorage.setItem(PTS_KEY(state.fileName), JSON.stringify({ points: state.refPoints, ll1: $('pt1LL').value, ll2: $('pt2LL').value, h: $('pt1H').value, rot: $('ptRot').value }));
    renderGeo(); refresh();
  } catch (err) {
    $('ptStatus').innerHTML = `<span class="bad">${esc(err.message)}</span>`;
  }
});

function modelCentre() {
  const fs = state.model?.features || [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of fs) for (let i = 0; i < f.positions.length; i += 3) {
    const x = f.positions[i], y = f.positions[i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return fs.length ? [(x0 + x1) / 2, (y0 + y1) / 2] : [0, 0];
}

function renderGeo() {
  const m = state.model, g = state.georef, mode = state.geoMode;
  $('geoModeBox').classList.toggle('hidden', !m);
  $('geoForm').classList.toggle('hidden', !m || mode !== 'origin');
  $('geoPoints').classList.toggle('hidden', !m || mode !== 'points');
  if (!m) { $('geoStatus').textContent = t('geoWaiting'); return; }

  // Reference point panel
  const fmt = p => p ? `x ${p.x.toFixed(2)} · y ${p.y.toFixed(2)} · z ${p.z.toFixed(2)}` : t('notPicked');
  $('pt1Local').textContent = fmt(state.refPoints?.[0]); $('pt2Local').textContent = fmt(state.refPoints?.[1]);
  const two = !!(state.refPoints?.[1] && parseLatLon($('pt2LL').value));
  $('ptRot').disabled = two;
  const r = state.pointsResult;
  if (g?.source === 'points' && r) {
    const lines = [`<span class="ok">${esc(t('ptApplied', { rot: r.rotationDeg.toFixed(2) }))}</span>`];
    if (r.scaleRatio) {
      const dev = Math.abs(r.scaleRatio - 1) * 100;
      lines.push(`<span class="${dev > 2 ? 'bad' : dev > 0.5 ? 'warn' : 'ok'}">${esc(t('ptScale', { pct: ((r.scaleRatio - 1) * 100).toFixed(2) }))}</span>`);
      if (dev > 2) lines.push(esc(t('ptScaleBad')));
    }
    if ($('pt1H').value === '') lines.push(`<span class="warn">${esc(t('ptNoElevation'))}</span>`);
    $('ptStatus').innerHTML = lines.join('<br>');
  }

  if (!g) {
    const site = m.site ? `<br>${esc(t('geoSiteHint', { lat: m.site.lat.toFixed(6), lon: m.site.lon.toFixed(6) }))}` : '';
    $('geoStatus').innerHTML = `<span class="bad">${t('geoMissing')}</span>${site}`;
    return;
  }
  const [cx, cy] = modelCentre(), ll = g.toLatLon(cx, cy);
  const label = { IfcMapConversion: 'geoFound', points: 'geoFromPoints', manual: 'geoManual' }[g.source] || 'geoManual';
  $('geoStatus').innerHTML = `<span class="ok">${t(label)}</span><dl>
    <dt>${t('crs')}</dt><dd>EPSG:${g.epsg} · ${esc(g.crsName)}</dd>
    <dt>${t('origin')}</dt><dd>${g.eastings.toFixed(3)}, ${g.northings.toFixed(3)}, ${g.height.toFixed(3)}</dd>
    <dt>${t('rotation')}</dt><dd>${g.rotationDeg.toFixed(4)}°</dd>
    <dt>${t('scale')}</dt><dd>${g.scale}</dd>
    <dt>${t('centre')}</dt><dd>${ll.lat.toFixed(6)}, ${ll.lon.toFixed(6)}</dd></dl>`;
}

// ---------- step 3: Forma Build Assets (optional) ----------
async function loadAssets(file) {
  if (!state.model) { $('assetStatus').innerHTML = `<span class="bad">${t('assetsNeedIfc')}</span>`; return; }
  try {
    const table = readAssetTable(await file.arrayBuffer(), file.name);
    const cols = detectColumns(table.headers);
    const join = suggestJoin(table, state.model.features, cols.join);
    const core = new Set([cols.id, cols.name, cols.category, cols.status, cols.description]);
    state.assets = {
      fileName: file.name, table, cols, join: { col: join.col, field: join.field },
      projectId: parseProjectId(localStorage.getItem('ifc2slpk-project') || ''), links: localStorage.getItem('ifc2slpk-links') !== 'off',
      priority: 'ifc', fields: filledColumns(table).filter(i => !core.has(i)),
    };
    relink();
    fillAssetControls();
    refresh();
  } catch (err) {
    console.error(err);
    $('assetStatus').innerHTML = `<span class="bad">${esc(t('failed', { msg: err.message || err }))}</span>`;
  }
}

function relink() {
  const a = state.assets;
  dropMarkerEdits();
  a.link = a.join.col >= 0 ? joinAssets(a.table, state.model.features, a.join.col, a.join.field) : { byFeature: new Map(), unlinked: a.table.rows.map((_, i) => i), duplicates: 0, ambiguous: 0 };
}

function fillAssetControls() {
  const a = state.assets;
  $('assetConfig').classList.remove('hidden');
  const filled = new Set(filledColumns(a.table));
  $('joinCol').innerHTML = `<option value="-1">${esc(t('noJoin'))}</option>` +
    a.table.headers.map((h, i) => filled.has(i) ? `<option value="${i}">${esc(h)}</option>` : '').join('');
  $('joinCol').value = a.join.col;
  $('joinField').innerHTML = ifcFieldList(state.model.features).map(f => `<option>${esc(f)}</option>`).join('');
  $('joinField').value = a.join.field;
  $('priority').value = a.priority;
  $('linksOn').checked = a.links;
  $('projectId').value = a.projectId;
  const core = new Set([a.cols.id, a.cols.name, a.cols.category, a.cols.status, a.cols.description]);
  $('fieldList').innerHTML = a.table.headers.map((h, i) => filled.has(i) && !core.has(i)
    ? `<label class="check"><input type="checkbox" value="${i}" ${a.fields.includes(i) ? 'checked' : ''}> <span>${esc(h)}</span></label>` : '').join('');
}

$('joinCol').addEventListener('change', e => { state.assets.join.col = +e.target.value; relink(); refresh(); });
$('joinField').addEventListener('change', e => { state.assets.join.field = e.target.value; relink(); refresh(); });
$('priority').addEventListener('change', e => { state.assets.priority = e.target.value; refresh(); });
$('linksOn').addEventListener('change', e => { state.assets.links = e.target.checked; localStorage.setItem('ifc2slpk-links', e.target.checked ? 'on' : 'off'); refresh(); });
$('projectId').addEventListener('input', e => {
  const id = parseProjectId(e.target.value);
  state.assets.projectId = id;
  if (id) localStorage.setItem('ifc2slpk-project', id);
  refresh();
});
$('fieldList').addEventListener('change', () => {
  state.assets.fields = [...$('fieldList').querySelectorAll('input:checked')].map(i => +i.value); refresh();
});
$('fieldsAll').addEventListener('click', e => { e.preventDefault(); $('fieldList').querySelectorAll('input').forEach(i => { i.checked = true; }); $('fieldList').dispatchEvent(new Event('change')); });
$('fieldsNone').addEventListener('click', e => { e.preventDefault(); $('fieldList').querySelectorAll('input').forEach(i => { i.checked = false; }); $('fieldList').dispatchEvent(new Event('change')); });
// Edits of markers are keyed by Excel row: they do not survive a new link or a new Excel.
function dropMarkerEdits() { for (const k of [...state.edits.keys()]) if (k.startsWith('row:')) state.edits.delete(k); }
$('assetRemove').addEventListener('click', () => { state.assets = null; dropMarkerEdits(); $('assetConfig').classList.add('hidden'); refresh(); });

function renderAssets() {
  const a = state.assets;
  if (!a) { $('assetStatus').textContent = ''; return; }
  const s = state.scene?.stats || {}, total = a.table.rows.length;
  $('assetStatus').innerHTML = `<span class="ok">${esc(a.fileName)}</span><br>${esc(t('assetsLoaded', { n: total, sheet: a.table.sheet }))}`;
  const lines = [];
  if (s.linked) lines.push(`<span class="ok">${esc(t('joinResult', { linked: s.linked, total }))}</span>`);
  else lines.push(`<span class="bad">${esc(t('joinNone'))}</span>`);
  if (s.unlinked) lines.push(`<span class="warn">${esc(t('joinUnlinked', { n: s.unlinked, m: s.markers, k: s.unlinked - s.markers }))}</span>`);
  if (a.link?.duplicates) lines.push(`<span class="warn">${esc(t('joinDup', { n: a.link.duplicates }))}</span>`);
  if (s.linked < total) lines.push(`<span class="hint">${esc(t('joinHint'))}</span>`);
  $('joinStatus').innerHTML = lines.join('<br>');

  // Priority selector only makes sense when some linked assets carry coordinates.
  let withCoords = 0;
  if (a.cols.lat >= 0 && a.cols.lon >= 0) for (const ri of a.link.byFeature.values()) {
    const r = a.table.rows[ri];
    if (parseCoord(r[a.cols.lat]) !== null && parseCoord(r[a.cols.lon]) !== null) withCoords++;
  }
  $('priorityBox').classList.toggle('hidden', !withCoords || !state.georef);
  $('priorityStatus').innerHTML = esc(t('priorityInfo', { n: withCoords })) + (a.priority === 'asset' ? '<br>' + esc(t('priorityMoved', { n: s.moved || 0, d: (s.maxMove || 0).toFixed(1) })) : '');

  $('projectId').disabled = !a.links;
  $('projectStatus').innerHTML = !a.links ? '' : a.projectId ? `<span class="ok">${esc(t('projectOk', { id: a.projectId }))}</span>` : `<span class="warn">${esc(t('projectBad'))}</span>`;
}

// ---------- step 4: export ----------
function renderExport() {
  const ready = !!(state.model && state.georef);
  $('stepExport').classList.toggle('disabled', !state.model);
  $('exportBtn').disabled = !ready;
  $('onlyAssetsBox').classList.toggle('hidden', !state.assets);
  if (state.model && !state.georef) $('exportStatus').innerHTML = `<span class="warn">${esc(t('needGeo'))}</span>`;
  else if ($('exportStatus').dataset.done !== '1') $('exportStatus').textContent = '';
}

$('exportBtn').addEventListener('click', async () => {
  const btn = $('exportBtn'), status = $('exportStatus');
  btn.disabled = true; status.dataset.done = ''; status.textContent = t('exporting');
  await new Promise(r => setTimeout(r, 30)); // let the message paint before the heavy work
  try {
    const { writeSlpk } = await import('./slpk-writer.js');
    const name = ($('layerName').value.trim() || state.fileName.replace(/\.ifc$/i, '')).slice(0, 120);
    const res = await writeSlpk(state.scene, state.georef, { name, crsMode: $('crsMode').value, onlyAssets: !!state.assets && $('onlyAssets').checked });
    const file = name.replace(/[\\/:*?"<>|]+/g, '_') + '.slpk';
    const url = URL.createObjectURL(res.blob), link = document.createElement('a');
    link.href = url; link.download = file; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    state.lastExport = res;
    status.dataset.done = '1';
    status.innerHTML = `<span class="ok">${esc(t('exported', { file, mb: (res.blob.size / 1048576).toFixed(1), n: res.features, t: res.triangles.toLocaleString(), epsg: res.epsg }))}</span>`;
  } catch (err) {
    console.error(err);
    status.innerHTML = `<span class="bad">${esc(err.message || err)}</span>`;
  } finally { btn.disabled = !(state.model && state.georef); }
});

// ---------- legend and properties ----------
function renderLegend() {
  const box = $('legend'), items = state.scene?.legend || [];
  if (!items.length || viewer.colorMode === 'original') { box.classList.add('hidden'); return; }
  box.innerHTML = `<strong>${esc(t('legendTitle'))}</strong>` + items.map(it =>
    `<div><i class="${it.key === 'nonAsset' ? 'box' : ''}" style="background:${rgb(it.color)}"></i>${esc(it.key ? t(it.key) : it.label)}</div>`).join('');
  box.classList.remove('hidden');
}

// View mode: asset status colours (what the SLPK carries) or the original IFC colours.
$('viewMode').addEventListener('click', e => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  viewer.colorMode = b.dataset.mode;
  $('viewMode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  if (state.scene) state.selected = viewer.setFeatures(state.scene.features);
  renderLegend();
});

// Attribute editing: values typed in the properties panel override the IFC/Excel values in the SLPK.
state.edits = new Map();
state.unlocked = false;
function setEdit(key, field, value) {
  const e = state.edits.get(key) || {};
  e[field] = value;
  state.edits.set(key, e);
  refresh();
}

const cell = v => /^https?:\/\//.test(String(v)) ? `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(String(v).replace(/^https:\/\/acc\.autodesk\.com\/build\//, '…/'))}</a>` : esc(v);
const rows = obj => Object.entries(obj).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${cell(v)}</td></tr>`).join('');

function renderProps() {
  const f = state.selected, box = $('props');
  $('viewMode').classList.toggle('hidden', !state.scene?.legend.length);
  if (!f) { box.classList.add('hidden'); return; }
  const mine = state.edits.get(f.key) || {};
  const editRows = state.scene.fields.filter(k => f.attrs[k] !== undefined).map(k => {
    const v = f.attrs[k], edited = k in mine;
    const value = state.unlocked && k !== 'OBJECTID'
      ? `<input class="edit" data-field="${esc(k)}" value="${esc(v)}">` : cell(v);
    return `<tr class="${edited ? 'edited' : ''}"><td>${esc(k)}</td><td>${value}</td></tr>`;
  }).join('');
  const nEdits = Object.keys(mine).length;
  let html = `<div class="head"><h3>${esc(f.attrs.NAME)}</h3>
      <button type="button" class="lock ${state.unlocked ? 'open' : ''}" id="lockBtn" title="${esc(t('lockHint'))}">${state.unlocked ? '🔓 ' + esc(t('lockOn')) : '🔒 ' + esc(t('lockOff'))}</button></div>
    <h4>${t('exportAttrs')}</h4><table>${editRows}</table>
    ${nEdits ? `<div class="undo">${esc(t('editedN', { n: nEdits }))} · <a href="#" id="undoEdits">${esc(t('discard'))}</a></div>` : ''}`;
  const src = f.source;
  if (src) {
    const groups = {};
    for (const [k, v] of Object.entries(src.props)) { const i = k.indexOf('.'); (groups[k.slice(0, i)] ||= {})[k.slice(i + 1)] = v; }
    html += `<h4>${t('attributes')}</h4><table>${rows({ GlobalId: src.globalId, Class: src.ifcClass, Name: src.name, Description: src.description, Tag: src.tag })}</table>` +
      Object.entries(groups).map(([g, p]) => `<h4>${esc(g)}</h4><table>${rows(p)}</table>`).join('');
  }
  box.innerHTML = html;
  box.classList.remove('hidden');
  $('lockBtn').onclick = () => { state.unlocked = !state.unlocked; renderProps(); };
  box.querySelectorAll('input.edit').forEach(inp => inp.addEventListener('change', () => setEdit(f.key, inp.dataset.field, inp.value)));
  const undo = $('undoEdits');
  if (undo) undo.onclick = e => { e.preventDefault(); state.edits.delete(f.key); refresh(); };
}

// ?ifc=relative/path.ifc&assets=relative/path.xlsx loads sample files served next to the app (demos and tests).
// &project=<Forma project id> adds the Forma links; &geo=EPSG,E,N,H,rotation applies an origin georeference.
// ?sample=1 and ?sample=2 are shortcuts for the two examples in the repository.
const SAMPLES = {
  1: { ifc: 'examples/madrid-urban-forma-assets/urban_S500_forma_assets.ifc', assets: 'examples/madrid-urban-forma-assets/forma_assets_urban_building.xlsx',
    project: 'b0f201d9-20b1-4c1e-878e-d5d6b1cd9b3f' },
  2: { ifc: 'examples/valencia-revit-sample/rac_basic_sample_project.ifc', geo: '25830,727555.56,4370205.41,5,25' },
};
const params = new URLSearchParams(location.search);
for (const [k, v] of Object.entries(SAMPLES[params.get('sample')] || {})) if (!params.has(k)) params.set(k, v);
async function applyGeoParam(text) {
  const [epsg, e, n, h, rot] = String(text || '').split(',').map(Number);
  if (!(epsg > 0) || !Number.isFinite(e) || !Number.isFinite(n)) return;
  $('geoMode').value = 'origin'; $('geoMode').dispatchEvent(new Event('change'));
  await fillGeoForm({ epsg, eastings: e, northings: n, height: h || 0, rotationDeg: rot || 0 });
  $('geoForm').requestSubmit();
}
async function loadSample(path, loader) {
  if (!path || /^[a-z]+:|^\/\//i.test(path)) return;
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  await loader(new File([await r.blob()], decodeURIComponent(path.split('/').pop())));
}
(async () => {
  try {
    await loadSample(params.get('ifc'), loadIfc);
    if (params.get('geo') && state.model) await applyGeoParam(params.get('geo'));
    if (params.get('project')) localStorage.setItem('ifc2slpk-project', parseProjectId(params.get('project')) || '');
    await loadSample(params.get('assets'), loadAssets);
  }
  catch (err) { $('ifcStatus').textContent = t('failed', { msg: err.message }); }
})();
