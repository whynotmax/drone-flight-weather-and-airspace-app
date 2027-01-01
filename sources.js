import { fromMet, parseKp, osmKind, parseDipul, DE_NAMES } from './logic.js';
export async function getJson(url, opt = {}, ms = 20000) {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
export async function weather(lat, lon) {
  const v = 'temperature_2m,dew_point_2m,wind_speed_10m,wind_speed_120m,wind_direction_10m,wind_gusts_10m,precipitation,precipitation_probability,visibility,weather_code,cape,cloud_cover,is_day';
  const q = new URLSearchParams({ latitude: lat, longitude: lon, hourly: v, current: v, daily: 'sunrise,sunset', forecast_days: 3,
    timezone: 'auto', timeformat: 'unixtime', wind_speed_unit: 'ms' });
  return getJson('https://api.open-meteo.com/v1/forecast?' + q, {}, 10000);
}
// Backup. MET Norway asks for at most 4 decimals.
export const backupWeather = async (lat, lon, tz) => fromMet(await getJson(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`), lat, lon, tz);
export const kp = async () => {
  const list = parseKp(await getJson('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json'));
  if (!list.length) throw new Error('unreadable');
  return list;
};
export const searchPlace = async (name) =>
  (await getJson('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name, count: 5 }))).results || [];

export const box = (lat, lon, km) => {
  const dy = km / 110.54, dx = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  return [lon - dx, lat - dy, lon + dx, lat + dy].map((n) => +n.toFixed(5)); // w,s,e,n
};
const OVERPASS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
export async function osm(lat, lon) {
  const [w, s, e, n] = box(lat, lon, 10), at = (m) => `(around:${m},${lat},${lon})`;
  const q = `[out:json][timeout:25];is_in(${lat},${lon})->.a;
(area.a["ISO3166-1"];area.a[aeroway~"^(aerodrome|heliport|helipad)$"];area.a[landuse=military];area.a[military];area.a[amenity=prison];area.a[power=plant];area.a[boundary~"^(national_park|protected_area)$"];area.a[leisure=nature_reserve];);out tags;
(nwr[aeroway~"^(aerodrome|heliport|helipad)$"]${at(10000)};nwr[landuse=military]${at(6000)};nwr[amenity=prison]${at(6000)};nwr[power=plant]["plant:source"!~"solar|wind"]${at(6000)};wr[leisure=nature_reserve]${at(5000)};wr[boundary=national_park]${at(5000)};);out tags geom(${s},${w},${n},${e});`;
  let err;
  for (const [i, url] of [...OVERPASS, OVERPASS[0]].entries()) { // shared servers are often busy: try both, then the first again
    try {
      if (i === 2) await new Promise((r) => setTimeout(r, 4000));
      const j = await getJson(url, { method: 'POST', body: new URLSearchParams({ data: q }) }, 35000);
      if (/error|timed out/i.test(j.remark || '')) throw new Error(j.remark);
      return parseOsm(j);
    } catch (x) { err = x; }
  }
  throw err;
}
export function parseOsm(j) {
  const containing = [], features = []; let country = null;
  for (const el of j.elements || []) {
    const t = el.tags || {};
    if (el.type === 'area') {
      const iso = t['ISO3166-1:alpha2'] || t['ISO3166-1'];
      if (iso) { if (/^[A-Z]{2}$/.test(iso)) country = iso; } else containing.push(t);
      continue;
    }
    const kind = osmKind(t); if (!kind) continue;
    // geom(bbox) replaces points outside the box with null: split lines there
    const split = (g = []) => g.reduce((a, p) => { if (p) a[a.length - 1].push([p.lon, p.lat]); else a.push([]); return a; }, [[]]).filter((l) => l.length);
    const lines = el.type === 'node' ? [[[el.lon, el.lat]]] : el.type === 'way' ? split(el.geometry)
      : (el.members || []).flatMap((m) => (m.type === 'way' ? split(m.geometry) : []));
    if (!lines.length) continue;
    const l = lines[0], z = l[l.length - 1];
    const closed = el.type === 'way' && lines.length === 1 && l.length > 3 && l[0][0] === z[0] && l[0][1] === z[1];
    features.push({ kind, name: t.name, lines, closed, park: t.boundary === 'national_park' });
  }
  return { country, containing, features };
}

const FAA = 'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/';
// Returns {level, text} for one FAA feature, or null when it starts above drone height.
const surface = (p) => p.LOWER_UOM !== 'FL' && (p.LOWER_CODE === 'SFC' || p.LOWER_CODE === 'MSL' || +p.LOWER_VAL <= 400);
export const FAA_LAYERS = [
  { id: 'FAA_UAS_FacilityMap_Data', label: 'FAA altitude grid', rate: (p) => (p.CEILING > 0
    ? { level: 'caution', text: `Controlled airspace: LAANC approval needed, up to ${p.CEILING} ft` } : { level: 'no', text: 'Controlled airspace: 0 ft grid, no automatic approval' }) },
  { id: 'Class_Airspace', label: 'Controlled airspace', where: "LOWER_CODE='SFC'", rate: (p) => (+p.LOWER_VAL === 0 && /^[BCDE]$/.test(p.CLASS) ? { level: 'caution', text: `${p.NAME}: class ${p.CLASS} airspace from the ground, FAA approval needed` } : null) },
  { id: 'DoD_Mar_13', label: 'National security restriction', rate: (p) => ({ level: 'no', text: `${p.Facility || p.Base}: national security no-drone zone` }) },
  { id: 'Part_Time_National_Security_UAS_Flight_Restrictions', label: 'Part-time security restriction', rate: (p) => ({ level: 'caution', text: `${p.Facility || p.Base}: no-drone zone when active, check with the FAA` }) },
  { id: 'National_Defense_Airspace_TFR_Areas', label: 'Defense flight restriction', rate: (p) => ({ level: 'no', text: `${p.NAME}: check active times with the FAA` }) },
  { id: 'Prohibited_Areas', label: 'Prohibited area', rate: (p) => ({ level: 'no', text: `${p.NAME}: prohibited area` }) },
  { id: 'Special_Use_Airspace', label: 'Special use airspace', rate: (p) => (surface(p) ? { level: p.TYPE_CODE === 'R' || p.TYPE_CODE === 'P' ? 'no' : 'caution', text: `${p.NAME}: special use airspace (${p.TIMESOFUSE || 'times not listed'})` } : null) },
  { id: 'Stadiums', label: 'Stadium', radius: 5556, rate: (p) => ({ level: 'caution', text: `Within 3 nautical miles of ${p.NAME}: no flying around major events` }) },
];
// Rough boxes, used only when the country lookup failed.
export const maybeUS = (la, lo) => (la > 24 && la < 50 && lo > -125.5 && lo < -66) || (la > 51 && la < 72 && lo > -180 && lo < -129) || (la > 18 && la < 23 && lo > -161 && lo < -154);
export async function faa(layer, lat, lon) {
  const q = new URLSearchParams({ where: layer.where || '1=1', geometry: box(lat, lon, 10).join(), geometryType: 'esriGeometryEnvelope', inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects', outFields: '*', outSR: 4326, f: 'geojson' });
  const j = await getJson(`${FAA}${layer.id}/FeatureServer/0/query?${q}`);
  if (j.error || !j.features) throw new Error('FAA error');
  if (j.exceededTransferLimit || j.properties?.exceededTransferLimit) throw new Error('FAA result incomplete');
  return j.features;
}

async function getText(url, ms = 25000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text();
}
const once = {}; // bundled files, loaded on first use
export const bundled = (name) => (once[name] ??= getJson(`data/${name}.json`).catch((e) => { delete once[name]; throw e; }));

export const DIPUL = 'https://uas-betrieb.de/geoservices/dipul/wms';
const deLayers = (names) => names.map((n) => 'dipul:' + n).join();
export async function germany(lat, lon, elevation) {
  const d = 0.0005, l = deLayers(Object.keys(DE_NAMES));
  return parseDipul(await getText(`${DIPUL}?` + new URLSearchParams({ service: 'WMS', version: '1.1.1', request: 'GetFeatureInfo', layers: l, query_layers: l, styles: '', srs: 'EPSG:4326',
    bbox: [lon - d, lat - d, lon + d, lat + d].join(), width: 101, height: 101, x: 50, y: 50, info_format: 'text/plain', feature_count: 50 })), elevation);
}
export async function france(lat, lon) {
  const d = 0.00002, j = await getJson('https://data.geopf.fr/wfs/ows?' + new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: 'TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf',
    PROPERTYNAME: 'limite,remarque', COUNT: 50, OUTPUTFORMAT: 'application/json', BBOX: [lat - d, lon - d, lat + d, lon + d, 'urn:ogc:def:crs:EPSG::4326'].join() }));
  return j.features.map((f) => f.properties);
}
export async function swiss(lat, lon) {
  const j = await getJson('https://api3.geo.admin.ch/rest/services/api/MapServer/identify?' + new URLSearchParams({ geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', sr: 4326, tolerance: 0,
    layers: 'all:ch.bazl.einschraenkungen-drohnen', returnGeometry: false, lang: 'en' }));
  return j.results.map((f) => f.properties);
}
export async function spain(layer, lat, lon) {
  const j = await getJson(`https://servais.enaire.es/insignia/rest/services/NSF_SRV/SRV_UAS_ZG_V1/FeatureServer/${layer}/query?` + new URLSearchParams({ geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects', outFields: '*', returnGeometry: false, f: 'json' }));
  if (!j.features) throw new Error('unreadable');
  return j.features.map((f) => f.attributes);
}
// Official zones drawn on the map, by country.
export const MAP_LAYERS = {
  DE: (L) => L.tileLayer.wms(DIPUL, { layers: deLayers(Object.keys(DE_NAMES).filter((n) => n !== 'wohngrundstuecke')), format: 'image/png', transparent: true, opacity: 0.5, className: 'zones', attribution: 'Zones: DFS, BKG (DIPUL)' }),
  CH: (L) => L.tileLayer.wms('https://wms.geo.admin.ch/', { layers: 'ch.bazl.einschraenkungen-drohnen', format: 'image/png', transparent: true, opacity: 0.5, className: 'zones', attribution: 'Zones: FOCA, swisstopo' }),
  FR: (L) => L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=TRANSPORTS.DRONES.RESTRICTIONS&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM_3_15&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}', { minZoom: 3, maxNativeZoom: 15, maxZoom: 19, opacity: 0.5, className: 'zones', attribution: 'Zones: DGAC, IGN' }),
};
export async function openAip(lat, lon, key) {
  const items = [];
  for (let page = 1; page <= 5; page++) {
    const q = new URLSearchParams({ bbox: box(lat, lon, 15).join(), limit: 200, page });
    const j = await getJson('https://api.core.openaip.net/api/airspaces?' + q, { headers: { 'x-openaip-api-key': key } });
    if (!Array.isArray(j.items)) throw new Error('unreadable');
    items.push(...j.items);
    if (items.length >= (j.totalCount ?? 0) || !j.items.length) return items;
  }
  throw new Error('too many results');
}
