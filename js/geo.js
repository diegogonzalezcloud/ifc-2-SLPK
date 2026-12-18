// geo.js · coordinate reference systems and IFC georeferencing (proj4 is a global from vendor/misc/proj4.js)

const BUILTIN = {
  4326: '+proj=longlat +datum=WGS84 +no_defs',
  4258: '+proj=longlat +ellps=GRS80 +no_defs',
  3857: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs',
  27700: '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.15,0.247,0.842,-20.489 +units=m +no_defs',
  2157: '+proj=tmerc +lat_0=53.5 +lon_0=-8 +k=0.99982 +x_0=600000 +y_0=750000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs',
};

/** Registers an EPSG code in proj4. UTM zones (258xx, 326xx, 327xx) are built locally;
 *  other codes are fetched once from epsg.io and cached in localStorage. */
export async function ensureEpsg(epsg) {
  epsg = Math.trunc(+epsg);
  if (!Number.isFinite(epsg) || epsg <= 0) throw new Error('Invalid EPSG code');
  const key = 'EPSG:' + epsg;
  if (proj4.defs(key)) return true;
  if (BUILTIN[epsg]) { proj4.defs(key, BUILTIN[epsg]); return true; }
  const m = String(epsg).match(/^(258|326|327)(\d{2})$/);
  if (m) {
    const zone = +m[2], south = m[1] === '327', datum = m[1] === '258' ? '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0' : '+datum=WGS84';
    proj4.defs(key, `+proj=utm +zone=${zone} ${south ? '+south ' : ''}${datum} +units=m +no_defs`);
    return true;
  }
  const cacheKey = 'ifc2slpk-epsg-' + epsg, cached = localStorage.getItem(cacheKey);
  if (cached) { proj4.defs(key, cached); return true; }
  const r = await fetch(`https://epsg.io/${epsg}.proj4`);
  if (!r.ok) throw new Error(`EPSG:${epsg} definition not available (HTTP ${r.status})`);
  const def = (await r.text()).trim();
  if (!def.startsWith('+')) throw new Error(`EPSG:${epsg} has no PROJ4 definition`);
  proj4.defs(key, def); localStorage.setItem(cacheKey, def);
  return true;
}

/** Georeferencing of an IFC model: local engineering coordinates (metres, Z up) -> projected CRS.
 *  Follows IfcMapConversion: E = E0 + s(a·x − b·y), N = N0 + s(b·x + a·y), H = H0 + z. */
export class Georef {
  constructor({ epsg, eastings = 0, northings = 0, height = 0, xAxisAbscissa = 1, xAxisOrdinate = 0, scale = 1, crsName = '', source = 'manual' }) {
    const len = Math.hypot(xAxisAbscissa, xAxisOrdinate) || 1;
    Object.assign(this, { epsg: +epsg, eastings: +eastings, northings: +northings, height: +height,
      a: xAxisAbscissa / len, b: xAxisOrdinate / len, scale: +scale || 1, crsName: crsName || `EPSG:${epsg}`, source });
  }
  get rotationDeg() { return Math.atan2(this.b, this.a) * 180 / Math.PI; }
  toProjected(x, y, z) {
    const s = this.scale;
    return [this.eastings + s * (this.a * x - this.b * y), this.northings + s * (this.b * x + this.a * y), this.height + z];
  }
  /** Inverse of toProjected (for placing lat/lon points in the model). */
  fromProjected(e, n, h = this.height) {
    const dx = (e - this.eastings) / this.scale, dy = (n - this.northings) / this.scale;
    return [this.a * dx + this.b * dy, -this.b * dx + this.a * dy, h - this.height];
  }
  toLatLon(x, y) {
    const [e, n] = this.toProjected(x, y, 0);
    const [lon, lat] = proj4('EPSG:' + this.epsg, 'EPSG:4326', [e, n]);
    return { lat, lon };
  }
  fromLatLon(lat, lon) {
    const [e, n] = proj4('EPSG:4326', 'EPSG:' + this.epsg, [+lon, +lat]);
    return this.fromProjected(e, n);
  }
  snapshot() {
    return { epsg: this.epsg, eastings: this.eastings, northings: this.northings, height: this.height,
      xAxisAbscissa: this.a, xAxisOrdinate: this.b, scale: this.scale, crsName: this.crsName, source: this.source };
  }
}

/** Builds a manual georef from origin and rotation in degrees (counter-clockwise from east). */
export function manualGeoref({ epsg, eastings, northings, height = 0, rotationDeg = 0 }) {
  const r = (+rotationDeg || 0) * Math.PI / 180;
  return new Georef({ epsg, eastings, northings, height, xAxisAbscissa: Math.cos(r), xAxisOrdinate: Math.sin(r), source: 'manual' });
}

/** UTM zone for a lat/lon: ETRS89 (EPSG:258xx) in Europe, WGS 84 (326xx/327xx) elsewhere. */
export function utmFor(lat, lon) {
  const zone = Math.max(1, Math.min(60, Math.floor((+lon + 180) / 6) + 1));
  const europe = lat >= 32 && lat <= 84 && lon >= -25 && lon <= 45 && zone >= 28 && zone <= 38;
  const epsg = europe ? 25800 + zone : (lat >= 0 ? 32600 : 32700) + zone;
  return { epsg, name: `${europe ? 'ETRS89' : 'WGS 84'} / UTM zone ${zone}${lat >= 0 ? 'N' : 'S'}` };
}

/** Parses "40.4301, -3.6995" (also with ; or spaces, as copied from Google Maps). Returns {lat, lon} or null. */
export function parseLatLon(text) {
  const m = String(text || '').trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = +m[1], lon = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/**
 * Georeferencing from points picked on the model (IFC local x, y, z) with their real lat/lon.
 * p1 is required; p2 (optional) fixes the rotation. Without p2 the rotation (degrees, counter-clockwise from east) is used.
 * elevation (optional) is the height above sea level of p1; without it the model keeps its own heights.
 * Returns { georef, rotationDeg, scaleRatio } where scaleRatio compares map and model distances between p1 and p2.
 */
export async function georefFromPoints({ p1, p2 = null, rotationDeg = 0, elevation = null }) {
  const { epsg, name } = utmFor(p1.lat, p1.lon);
  await ensureEpsg(epsg);
  const [E1, N1] = proj4('EPSG:4326', 'EPSG:' + epsg, [p1.lon, p1.lat]);
  let theta = (+rotationDeg || 0) * Math.PI / 180, scaleRatio = null;
  if (p2) {
    const [E2, N2] = proj4('EPSG:4326', 'EPSG:' + epsg, [p2.lon, p2.lat]);
    const dx = p2.x - p1.x, dy = p2.y - p1.y, dE = E2 - E1, dN = N2 - N1;
    const dl = Math.hypot(dx, dy), dm = Math.hypot(dE, dN);
    if (dl < 0.5 || dm < 0.5) throw new Error('The two points are too close together');
    theta = Math.atan2(dN, dE) - Math.atan2(dy, dx);
    scaleRatio = dm / dl;
  }
  const a = Math.cos(theta), b = Math.sin(theta);
  const height = elevation === null || elevation === '' || !Number.isFinite(+elevation) ? 0 : +elevation - p1.z;
  const georef = new Georef({ epsg, crsName: name, source: 'points', eastings: E1 - (a * p1.x - b * p1.y), northings: N1 - (b * p1.x + a * p1.y),
    height, xAxisAbscissa: a, xAxisOrdinate: b, scale: 1 });
  let deg = theta * 180 / Math.PI; deg = ((deg + 540) % 360) - 180;
  return { georef, rotationDeg: deg, scaleRatio };
}

const MANUAL_KEY = 'ifc2slpk-manual-georef';
export function loadManualGeoref() { try { return JSON.parse(localStorage.getItem(MANUAL_KEY) || 'null'); } catch { return null; } }
export function saveManualGeoref(v) { localStorage.setItem(MANUAL_KEY, JSON.stringify(v)); }
