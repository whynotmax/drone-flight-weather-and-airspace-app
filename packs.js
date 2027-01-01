// Country packs: airports (bundled with the site) plus official zone files (fetched from the authority). Saved on this device.
import { simplify, box4 } from './logic.js';
import { bundled, getJson } from './sources.js';
export const STARTERS = ['DE', 'ES', 'PT', 'IT', 'DK', 'SE', 'ZA'];
export const LIVE = ['DE', 'ES', 'FR', 'CH', 'US', 'PR', 'VI', 'GU']; // zones are looked up live for each spot
export const IMPORT = { IT: ['d-flight.it', 'https://www.d-flight.it/'], PT: ['ANAC', 'https://dnt.anac.pt/'] }; // authority offers a file, but not to other apps
const STORE = 'drone-packs', url = (c) => new URL(`saved-pack/${c}`, location.href).href;
export async function readPack(c) {
  try { const r = await (await caches.open(STORE)).match(url(c)); if (r) return await r.json(); } catch { /* storage blocked */ }
  return STARTERS.includes(c) ? { code: c, airports: (await bundled('start'))[c] } : null;
}
const writePack = async (p) => { await (await caches.open(STORE)).put(url(p.code), new Response(JSON.stringify(p))); navigator.storage?.persist?.().catch(() => {}); return p; };
export const removePack = async (c) => (await caches.open(STORE)).delete(url(c));
export async function listPacks() {
  let saved = []; try { saved = (await (await caches.open(STORE)).keys()).map((r) => r.url.split('/').pop()); } catch { /* storage blocked */ }
  return [...new Set([...STARTERS, ...saved])];
}
export async function downloadPack(c) {
  const all = await bundled(c === 'US' ? 'pack-US' : STARTERS.includes(c) ? 'start' : `pack-${c[0]}`);
  if (!all[c]) throw new Error('no such country');
  const old = await readPack(c);
  const pack = { code: c, airports: all[c], zones: old?.zones, zonesAt: old?.zonesAt, imported: old?.imported };
  if (ZONES[c]) { pack.zones = await ZONES[c](); pack.zonesAt = Date.now(); }
  return writePack(pack);
}
export async function importZones(c, json) {
  const zones = parseZoneFile(json); if (!zones.length) throw new Error('no zones');
  return writePack({ ...(await readPack(c)), zones, zonesAt: Date.now(), imported: true });
}

const zone = (level, text, geometry, extra) => { const g = simplify(geometry); return { level, text, geometry: g, b: box4(g), ...extra }; };
const circle = ([lon, lat], r) => ({ type: 'Polygon', coordinates: [[...Array(49).keys()].map((i) => { const a = (i % 48) * Math.PI / 24; return [lon + (r * Math.cos(a)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (r * Math.sin(a)) / 110540]; })] });
const ground = (v) => /^(GND|SFC|GND\/SFC|0)?$/i.test(String(v ?? '').trim()) || (/^\d+$/.test(v) && +v < 400);

// ---- Sweden: LFV, CC BY 4.0 ----
const SE_LAYERS = {
  'DAIM_TOPO:RWY5K': (p) => ['no', `Within 5 km of a runway (${p.NAMEOFAREA}): clearance needed`],
  'DAIM_TOPO:HKP1K': (p) => ['no', `Within 1 km of ${p.LOCATION || 'a heliport'}: permission needed`],
  'mais:CTR': (p) => ['caution', `${p.NAMEOFAREA}: control zone, stay low or ask for clearance`],
  'mais:TIZ': (p) => ['caution', `${p.NAMEOFAREA}: traffic information zone, stay low or ask for clearance`],
  'mais:ATZ': (p) => ['no', `${p.NAMEOFAREA}: airfield traffic zone`],
  'mais:RSTA': (p) => (ground(p.LOWER) ? ['no', `${p.LOCATION}: restricted area, permission needed`] : null),
  'mais:DNGA': (p) => (ground(p.LOWER) ? ['caution', `${p.LOCATION}: danger area when active`] : null),
  'DAIM_TOPO:SUP': (p) => (ground(p.LOWER) ? ['no', `${p.NAME}: temporary restriction. ${p.COM_EN || ''}`.trim(), { from: Date.parse(p.FROM) || undefined, to: Date.parse(p.TO) || undefined }] : null),
};
export function parseSweden(layer, j) {
  return j.features.flatMap((f) => { const r = f.geometry && SE_LAYERS[layer](f.properties); return r ? [zone(r[0], r[1], f.geometry, r[2])] : []; });
}
// ---- Denmark: Trafikstyrelsen, for personal use, so it is fetched by each device and never shipped with the app ----
const DK_TYPE = [[/lufthavn|flyveplads$/i, 'airport or airfield'], [/flyvestation/i, 'military air base'], [/HEMS|helipad/i, 'helicopter base'], [/milit/i, 'military site'], [/politi/i, 'police site'], [/fængsel/i, 'prison'], [/ambassade/i, 'embassy'],
  [/slot/i, 'royal castle or garden'], [/ret|domstol/i, 'court'], [/virksomhed|vrksomhed/i, 'high-risk industrial site'], [/security/i, 'security zone']];
export function parseDenmark(j, nature) {
  return j.features.flatMap(({ properties: p, geometry: g }) => {
    if (!g || (p.Aktiv && p.Aktiv !== 'JA')) return [];
    if (g.type === 'Point') { const m = String(p.Bufferzone ?? p.Buffer_Zone ?? '').match(/[\d.]+/); if (!m || !+m[0]) return []; g = circle(g.coordinates, +m[0] >= 100 ? +m[0] : +m[0] * 1000); }
    const kind = DK_TYPE.find(([re]) => re.test(p.typeId))?.[1];
    const level = nature || String(p.Farve) !== '5' ? 'no' : 'caution';
    const text = nature ? `${p.title || p.Navn || 'Nature area'}: protected nature, no flying while active` : level === 'caution' ? `${p.title}: smaller airfield or activity area, take extra care` : `${p.title}${kind ? ` (${kind})` : ''}: permission needed`;
    return [zone(level, text, g, { from: Date.parse(p.datoTidSTART) || undefined, to: Date.parse(p.datoTidSLUT) || undefined })];
  });
}
const DK = (id) => getJson(`https://trafikstyrelsen.maps.arcgis.com/sharing/rest/content/items/${id}/data`, {}, 90000);
export const ZONES = {
  SE: async () => (await Promise.all(Object.keys(SE_LAYERS).map(async (l) => parseSweden(l, await getJson('https://daim.lfv.se/geoserver/wfs?' + new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: l, outputFormat: 'application/json', srsName: 'EPSG:4326' }), {}, 60000))))).flat(),
  DK: async () => { const [a, n] = await Promise.all([DK('980697acd04d4a9bb1fd34bbefab924a'), DK('ff657943724944faaf19807380f5e24a')]); return [...parseDenmark(a), ...parseDenmark(n, true)]; },
};

// ---- EUROCAE ED-269 (the EU standard zone file) or ED-318 / plain GeoJSON ----
export function parseZoneFile(j) {
  const list = Array.isArray(j) ? j : j.features || j.UASZoneList; if (!Array.isArray(list)) throw new Error('not a zone file');
  return list.flatMap((f) => {
    const p = f.properties || f, type = String(p.restriction || p.type || '').toUpperCase();
    if (type === 'NO_RESTRICTION') return [];
    const nm = Array.isArray(p.name) ? p.name[0]?.text : p.name, level = /^PROHIBITED/.test(type) ? 'no' : 'caution';
    const text = `${nm || p.identifier || 'Official zone'}: ${level === 'no' ? 'flying prohibited' : /AUTHORI[SZ]ATION/.test(type) ? 'authorisation needed' : 'conditions apply'} (official zone)`;
    return (Array.isArray(f.geometry) ? f.geometry : [f.geometry]).flatMap((v) => {
      if (!v) return [];
      const h = v.horizontalProjection || v, low = (+(v.lowerLimit ?? v.layer?.lower) || 0) * (/^F/i.test(v.uomDimensions || v.layer?.uom || '') ? 0.3048 : 1), ref = v.lowerVerticalReference || v.layer?.lowerReference;
      if (ref !== 'AMSL' && low > 120) return []; // starts above the legal drone height
      const g = h.type === 'Circle' ? circle(h.center, h.radius) : h.type === 'Point' && h.extent?.radius ? circle(h.coordinates, h.extent.radius) : h;
      return /Polygon$/.test(g.type) ? [zone(level, text + (low > 0 && ref !== 'AMSL' ? `, from ${Math.round(low)} m up` : ''), g)] : [];
    });
  });
}
