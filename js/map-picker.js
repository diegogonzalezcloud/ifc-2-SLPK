// map-picker.js · map dialog to choose the real location of a reference point.
// MapLibre is loaded only when the map is opened; base map tiles come from OpenStreetMap or Esri World Imagery.
// Only map tiles are requested from the internet: the model and the spreadsheet never leave the browser.
import { t } from './i18n.js';

let loading = null;
function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = new URL('../vendor/maplibre/maplibre-gl.css', import.meta.url).href;
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = new URL('../vendor/maplibre/maplibre-gl.js', import.meta.url).href;
    s.onload = () => resolve(); s.onerror = () => { loading = null; reject(new Error('MapLibre could not be loaded')); };
    document.head.appendChild(s);
  });
  return loading;
}

const STYLE = {
  version: 8,
  sources: {
    osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors' },
    sat: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
  },
  layers: [
    { id: 'osm', type: 'raster', source: 'osm' },
    { id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } },
  ],
};

let dlg = null, map = null, marker = null, current = null, resolver = null;

function buildDialog() {
  dlg = document.createElement('dialog');
  dlg.className = 'mapdlg';
  dlg.innerHTML = `<div class="maphead"><strong id="mapTitle"></strong>
      <div class="viewmode inline"><button type="button" data-base="osm" class="on"></button><button type="button" data-base="sat"></button></div></div>
    <div id="mapBox"></div>
    <div class="mapfoot"><span id="mapCoords" class="hint"></span>
      <span><button type="button" class="btn ghost" id="mapCancel"></button> <button type="button" class="btn" id="mapOk" disabled></button></span></div>`;
  document.body.appendChild(dlg);
  dlg.querySelector('#mapCancel').onclick = () => close(null);
  dlg.querySelector('#mapOk').onclick = () => close(current);
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
  dlg.querySelector('.viewmode').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    dlg.querySelectorAll('.viewmode button').forEach(x => x.classList.toggle('on', x === b));
    map.setLayoutProperty('osm', 'visibility', b.dataset.base === 'osm' ? 'visible' : 'none');
    map.setLayoutProperty('sat', 'visibility', b.dataset.base === 'sat' ? 'visible' : 'none');
  };
}

function close(value) { dlg.close(); const r = resolver; resolver = null; r?.(value); }

function setPoint(ll) {
  current = ll;
  if (!marker) marker = new maplibregl.Marker({ color: '#d74e26', draggable: true }).setLngLat([ll.lon, ll.lat]).addTo(map)
    .on('dragend', () => { const p = marker.getLngLat(); setPoint({ lat: p.lat, lon: p.lng }); });
  else marker.setLngLat([ll.lon, ll.lat]);
  dlg.querySelector('#mapCoords').textContent = `${ll.lat.toFixed(7)}, ${ll.lon.toFixed(7)}`;
  dlg.querySelector('#mapOk').disabled = false;
}

/**
 * Opens the map. options: { title, value: {lat, lon} | null, center: {lat, lon} | null, footprint: [[lon, lat], ...] | null, others: [{lat, lon}] }
 * Resolves with {lat, lon} or null when cancelled.
 */
export async function pickOnMap({ title = '', value = null, center = null, footprint = null, others = [] } = {}) {
  await loadMapLibre();
  if (!dlg) buildDialog();
  dlg.querySelector('#mapTitle').textContent = title;
  dlg.querySelector('[data-base=osm]').textContent = t('mapStreets');
  dlg.querySelector('[data-base=sat]').textContent = t('mapImagery');
  dlg.querySelector('#mapCancel').textContent = t('cancel');
  dlg.querySelector('#mapOk').textContent = t('usePoint');
  dlg.querySelector('#mapCoords').textContent = t('mapHint');
  dlg.querySelector('#mapOk').disabled = true;
  dlg.showModal();
  const start = value || center;
  if (!map) {
    map = new maplibregl.Map({ container: dlg.querySelector('#mapBox'), style: STYLE, center: start ? [start.lon, start.lat] : [-3.7, 40.4], zoom: start ? 17 : 3, attributionControl: { compact: false } });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
    map.on('click', e => setPoint({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
    await new Promise(r => map.once('load', r));
    map.addSource('footprint', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'footprint-fill', type: 'fill', source: 'footprint', paint: { 'fill-color': '#0696d7', 'fill-opacity': 0.12 } });
    map.addLayer({ id: 'footprint-line', type: 'line', source: 'footprint', paint: { 'line-color': '#0696d7', 'line-width': 2 } });
    map.addSource('others', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'others', type: 'circle', source: 'others', paint: { 'circle-radius': 6, 'circle-color': '#0696d7', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  } else {
    map.resize();
    if (start) map.jumpTo({ center: [start.lon, start.lat], zoom: Math.max(map.getZoom(), 16) });
  }
  map.getSource('footprint').setData({ type: 'FeatureCollection', features: footprint ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [footprint] } }] : [] });
  map.getSource('others').setData({ type: 'FeatureCollection', features: others.filter(Boolean).map(o => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [o.lon, o.lat] } })) });
  current = null;
  if (marker) { marker.remove(); marker = null; }
  if (value) setPoint(value);
  return new Promise(r => { resolver = r; });
}
