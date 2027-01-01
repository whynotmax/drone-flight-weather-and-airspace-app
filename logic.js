// Pure decision logic: no network, no DOM. Tested by test.mjs.
export const DRONE = {
  name: 'DJI Mini 4 Pro', maxWind: 10.7, minTemp: -10, maxTemp: 40, // m/s, °C (DJI specs)
  ceilingStd: 4000, ceilingPlus: 3000, // max take-off altitude, m
};
export const MAX_AGL = 120; // m, the usual legal height limit
export const speed = (v, unit = 'ms') => (unit === 'kmh' ? `${Math.round(v * 3.6)} km/h` : `${v.toFixed(1)} m/s`);
const RANK = { ok: 0, unknown: 1, caution: 2, no: 3 };
export const worst = (levels) => levels.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');

// h: {temp,dew,wind,wind120,gust,precip,pop,vis,code,cape,isDay,kp,elevation}
export function assessWeather(h, { plus = false, unit = 'ms', country = null } = {}) {
  const r = [];
  const add = (level, text) => r.push({ level, text });
  const has = (v) => typeof v === 'number' && Number.isFinite(v);
  const f = (v) => v.toFixed(1);
  const sp = (v) => speed(v, unit);

  const winds = [['Gusts', h.gust], ['Wind at ground level', h.wind], ['Wind at 120 m', h.wind120]];
  for (const [label, v] of winds) {
    if (!has(v)) continue;
    if (v >= DRONE.maxWind) add('no', `${label} ${sp(v)}, at or over the drone's ${sp(DRONE.maxWind)} limit`);
    else if (v >= 8) add('caution', `${label} ${sp(v)}, close to the ${sp(DRONE.maxWind)} limit`);
  }
  if (h.backup) { // never lets the result be a clean "ok"
    add('unknown', has(h.gust) ? 'Backup forecast in use: no wind at 120 m' : 'Backup forecast in use: gusts and wind at 120 m are not available');
    if (!has(h.gust) && h.wind >= 8 && h.wind < DRONE.maxWind) add('no', `Wind ${sp(h.wind)}: gusts are very likely over the drone's limit`);
    if (!has(h.gust) && h.wind >= 5 && h.wind < 8) add('caution', `Wind ${sp(h.wind)}: gusts could reach the drone's limit`);
  } else if (!has(h.gust) || !has(h.wind)) add('unknown', 'Wind data is missing');

  const c = h.code;
  if (!has(h.precip) && !has(c)) add('unknown', 'Rain data is missing');
  if (c >= 95) add('no', 'Thunderstorm');
  else if (h.precip > 0 || (c >= 51 && c <= 86)) add('no', 'Rain or snow: the drone is not waterproof');
  else if (h.pop >= 40) add('caution', `${h.pop}% chance of rain`);
  if (c === 45 || c === 48) add('no', 'Fog');
  if (has(h.vis)) {
    if (h.vis < 1500) add('no', `Visibility only ${Math.round(h.vis)} m`);
    else if (h.vis < 5000) add('caution', `Visibility ${f(h.vis / 1000)} km: keep the drone close`);
  }
  if (has(h.temp)) {
    if (h.temp < DRONE.minTemp || h.temp > DRONE.maxTemp) add('no', `${f(h.temp)} °C is outside the drone's ${DRONE.minTemp} to ${DRONE.maxTemp} °C range`);
    else if (h.temp < 5) add('caution', `${f(h.temp)} °C: warm the battery first and expect shorter flights`);
    else if (h.temp > 35) add('caution', `${f(h.temp)} °C: overheating risk`);
    if (h.temp <= 3 && has(h.dew) && h.temp - h.dew < 2) add('caution', 'Cold, damp air: propellers can ice up');
  } else add('unknown', 'Temperature data is missing');
  if (h.cape >= 1000 && !(c >= 95)) add('caution', 'Unstable air: storms can build quickly');
  if (has(h.kp)) {
    if (h.kp >= 7) add('no', `Strong geomagnetic storm (Kp ${f(h.kp)}): GPS and compass unreliable`);
    else if (h.kp >= 5) add('caution', `Geomagnetic storm (Kp ${f(h.kp)}): GPS may drift`);
  }
  if (h.isDay === 0 && country === 'ZA') add('no', 'Dark: private drone flights in South Africa are for daylight only');
  else if (h.isDay === 0) add('caution', 'Dark: many countries restrict night flights or require a light');
  const ceil = plus ? DRONE.ceilingPlus : DRONE.ceilingStd;
  if (h.elevation > ceil) add('no', `Ground is ${Math.round(h.elevation)} m up, over the ${ceil} m take-off limit`);
  return { level: worst(r.map((x) => x.level)), reasons: r };
}

// Sun height in degrees (NOAA short formula, good to a fraction of a degree).
export function sunHeight(t, lat, lon) {
  const r = Math.PI / 180, d = t / 86400 - 10957.5, g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r, ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ha = (280.46062 + 360.98564737 * d + lon) * r - ra;
  return Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha)) / r;
}
// MET Norway forecast, reshaped to look like an Open-Meteo answer. Gusts exist only for the Nordic area.
export function fromMet(j, lat, lon, timezone) {
  const num = (v) => (typeof v === 'number' ? v : null), day = (t) => (sunHeight(t, lat, lon) > -0.833 ? 1 : 0);
  const rows = [], list = j.properties.timeseries, secs = (x) => Date.parse(x.time) / 1000;
  list.forEach((x, i) => {
    const d = x.data.instant.details, n = x.data.next_1_hours || x.data.next_6_hours; if (!n) return;
    // After about two days the forecast comes in 6-hour steps. Each step is held until the next one.
    const t0 = secs(x), steps = x.data.next_1_hours ? 1 : Math.min(6, Math.max(1, Math.round(((list[i + 1] ? secs(list[i + 1]) : t0 + 21600) - t0) / 3600)));
    const sym = n.summary?.symbol_code || '', rain = num(n.details?.precipitation_amount);
    for (let k = 0; k < steps && rows.length < 108; k++) { const t = t0 + k * 3600; rows.push({ time: t, temperature_2m: num(d.air_temperature), dew_point_2m: num(d.dew_point_temperature), wind_speed_10m: num(d.wind_speed), wind_speed_120m: null, wind_direction_10m: num(d.wind_from_direction), wind_gusts_10m: num(d.wind_speed_of_gust),
      precipitation: rain == null ? null : rain / (x.data.next_1_hours ? 1 : 6), precipitation_probability: num(n.details?.probability_of_precipitation), visibility: null, weather_code: /thunder/.test(sym) ? 95 : /fog/.test(sym) ? 45 : /rain|sleet|snow/.test(sym) ? 61 : sym ? 1 : null,
      cape: null, cloud_cover: num(d.cloud_area_fraction), is_day: day(t) }); }
  });
  if (!rows.length) throw new Error('unreadable');
  const sunrise = [], sunset = [], t0 = Math.floor(rows[0].time / 300) * 300 - 43200;
  for (let t = t0; t < t0 + 5 * 86400; t += 300) { const a = day(t), b = day(t + 300); if (a < b) sunrise.push(t + 300); if (a > b) sunset.push(t); }
  const now = rows.filter((x) => x.time <= Date.now() / 1000).pop() || rows[0];
  return { backup: true, elevation: j.geometry?.coordinates?.[2] ?? 0, timezone, current: now, daily: { sunrise, sunset }, hourly: Object.fromEntries(Object.keys(rows[0]).map((k) => [k, rows.map((x) => x[k])])) };
}

export function flightWindows(hours) { // consecutive "ok" hours
  const out = [];
  for (const h of hours) {
    if (h.level !== 'ok') continue;
    const last = out[out.length - 1];
    if (last && last.end === h.t) last.end = h.t + 3600; else out.push({ start: h.t, end: h.t + 3600 });
  }
  return out;
}

// NOAA used header-row arrays until spring 2026 and objects afterwards; accept both.
// Hours with a level, grouped into the next local calendar days after `now`. best = the best level reached in daylight.
export function dayOverview(hours, tz, now, count = 3) {
  const date = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: tz }), today = date(now), days = new Map();
  for (const h of hours) { const d = date(h.t); if (d > today) days.set(d, [...(days.get(d) || []), h]); }
  return [...days.values()].slice(0, count).map((hs) => {
    const cells = Array(24).fill(null), ends = (k) => { const v = hs.map((h) => h[k]).filter(Number.isFinite); return v.length ? [Math.min(...v), Math.max(...v)] : null; };
    for (const h of hs) cells[+new Date(h.t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', timeZone: tz }).slice(0, 2)] = h.level;
    const day = hs.filter((h) => h.isDay), best = ['ok', 'unknown', 'caution', 'no'].find((l) => (day.length ? day : hs).some((h) => h.level === l));
    const rain = hs.map((h) => h.precip).filter(Number.isFinite), window = flightWindows(hs).sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    return { t: hs[0].t, hours: hs, cells, best, window, temp: ends('temp'), gust: ends('gust')?.[1] ?? null, wind: ends('wind')?.[1] ?? null, rain: rain.length ? rain.reduce((a, b) => a + b, 0) : null, complete: cells.every(Boolean) };
  });
}
export function parseKp(json) {
  if (!Array.isArray(json) || !json.length) return [];
  let rows = json;
  if (Array.isArray(json[0])) {
    const keys = json[0].map((k) => String(k).toLowerCase());
    rows = json.slice(1).map((a) => Object.fromEntries(keys.map((k, i) => [k, a[i]])));
  }
  return rows.map((o) => {
    const kp = parseFloat(o.kp ?? o.Kp);
    const s = String(o.time_tag).replace(' ', 'T').replace(/Z?$/, 'Z');
    return { t: Date.parse(s) / 1000, kp };
  }).filter((x) => Number.isFinite(x.t) && Number.isFinite(x.kp)).sort((a, b) => a.t - b.t);
}
export function kpAt(list, t) { // values cover 3-hour blocks
  const x = list.filter((k) => k.t <= t).pop();
  return x && t - x.t < 3 * 3600 ? x.kp : null;
}

// ---- geometry; points are [lon, lat] ----
export function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inGeometry(p, g) {
  if (!g) return false;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((rings) => inRing(p, rings[0]) && !rings.slice(1).some((hole) => inRing(p, hole)));
}
export function distanceToLine([lon, lat], line) { // metres, flat-earth, fine under 50 km
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540;
  const pts = line.map(([a, b]) => [(a - lon) * kx, (b - lat) * ky]);
  if (pts.length === 1) return Math.hypot(...pts[0]);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

// Drops points closer than about 4 m to the line between their neighbours, and rounds to about 1 m.
function thin(ring) {
  const keep = new Set([0, ring.length - 1]), todo = [[0, ring.length - 1]];
  if (ring.length > 4) { const m = ring.length >> 1; keep.add(m); todo.splice(0, 1, [0, m], [m, ring.length - 1]); }
  while (todo.length) {
    const [a, b] = todo.pop(); let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const d = distanceToLine(ring[i], [ring[a], ring[b]]); if (d > far) { far = d; at = i; } }
    if (far > 4) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return ring.filter((_, i) => keep.has(i)).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
}
export const simplify = (g) => ({ type: g.type, coordinates: g.type === 'Polygon' ? g.coordinates.map(thin) : g.coordinates.map((p) => p.map(thin)) });
export function box4(g) {
  const pts = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flatMap((p) => p[0]); let b = [180, 90, -180, -90];
  for (const [x, y] of pts) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  return b;
}
// Saved zones near a point, without the ones that are not active now.
export function zonesNear(zones, [x, y], pad = 0.2, now = Date.now()) {
  return zones.filter((z) => x > z.b[0] - pad && x < z.b[2] + pad && y > z.b[1] - pad && y < z.b[3] + pad && !(z.from > now) && !(z.to < now));
}

// ---- OpenStreetMap ----
export function osmKind(t = {}) {
  if (t.aeroway === 'aerodrome') return t.iata || t.icao ? 'airport' : 'airfield';
  if (t.aeroway === 'heliport' || t.aeroway === 'helipad') return 'helipad';
  if (t.landuse === 'military' || t.military) return 'military';
  if (t.amenity === 'prison') return 'prison';
  if (t.power === 'plant') return 'power plant';
  if (t.boundary === 'national_park' || t.leisure === 'nature_reserve' || t.boundary === 'protected_area') return 'nature area';
  return null;
}
const NEAR = { airport: 5000, airfield: 1500, helipad: 500, military: 300, prison: 300, 'power plant': 100 };
const PARK_BAN = ['ZA', 'US']; // national parks where drones are banned outright
// skipAir: a full airport list was already checked, so only report being inside one
export function assessOsm(point, containing, features, { country = null, skipAir = false } = {}) {
  const r = [], seen = new Set();
  const add = (level, kind, name, text) => {
    const key = kind + '|' + (name || text);
    if (!seen.has(key)) { seen.add(key); r.push({ level, text }); }
  };
  const label = (k, n) => (n ? `${n} (${k})` : `an unnamed ${k}`);
  const inside = (k, n, park) => {
    if (k === 'nature area' && park && PARK_BAN.includes(country)) return add('no', k, n, `Inside ${n || 'a national park'}: drones are banned in national parks here`);
    add(k === 'nature area' || k === 'power plant' ? 'caution' : 'no', k, n, k === 'nature area' ? `Inside ${label(k, n)}: drones are often banned, check locally` : `Inside ${label(k, n)}`);
  };
  for (const t of containing) { const k = osmKind(t); if (k) inside(k, t.name, t.boundary === 'national_park'); }
  for (const f of features) {
    if (f.closed && f.lines.some((l) => inRing(point, l))) { inside(f.kind, f.name, f.park); continue; }
    if (skipAir && ['airport', 'airfield', 'helipad'].includes(f.kind)) continue;
    const d = Math.min(...f.lines.map((l) => distanceToLine(point, l)));
    if (d <= (NEAR[f.kind] ?? -1)) add('caution', f.kind, f.name, `${(d / 1000).toFixed(1)} km from ${label(f.kind, f.name)}`);
  }
  return r;
}

// ---- bundled airports: [name, L|M|S|H, lat, lon] ----
export const airRadius = (type, country) => (country === 'ZA' ? 10000 : { L: 5000, M: 5000, S: 1500, H: 500 }[type]);
export function assessAirports([lon, lat], list, country, official = false) {
  const hits = list.map((a) => ({ a, d: distanceToLine([lon, lat], [[a[3], a[2]]]) })).filter((x) => x.d <= airRadius(x.a[1], country)).sort((x, y) => x.d - y.d);
  const km = (d) => `${(d / 1000).toFixed(1)} km`;
  if (country === 'ZA') {
    const air = hits.filter((x) => x.a[1] !== 'H'), heli = hits.filter((x) => x.a[1] === 'H'), out = [];
    if (air.length) out.push({ level: 'no', text: `${km(air[0].d)} from ${air[0].a[0]}: South Africa bans drones within 10 km without permission` });
    if (heli.length) out.push({ level: 'caution', text: `${km(heli[0].d)} from ${heli[0].a[0]}${heli.length > 1 ? ` and ${heli.length - 1} more helipads` : ''}: the 10 km rule can cover helipads too, ask SACAA` });
    return out;
  }
  // where official zones are known they set the distances; only flag standing on an airport
  return hits.filter((x) => !official || (x.d < 1000 && 'LM'.includes(x.a[1]))).slice(0, 4).map(({ a, d }) => (d < 1000 && 'LM'.includes(a[1]) ? { level: 'no', text: `At ${a[0]}` } : { level: 'caution', text: `${km(d)} from ${a[0]}` }));
}

// ---- country from bundled borders (coarse, so coasts get a 25 km margin) ----
export function findCountry(p, list) {
  let best = null, bd = 25000;
  for (const [code, polys] of list) {
    if (inGeometry(p, { type: 'MultiPolygon', coordinates: polys })) return code;
    for (const [ring] of polys) {
      if (!ring.some(([x, y]) => Math.abs(x - p[0]) < 3 && Math.abs(y - p[1]) < 3)) continue;
      const d = distanceToLine(p, ring); if (d < bd) { bd = d; best = code; }
    }
  }
  return best;
}

// ---- official European zones ----
const DE_NO = ['flughaefen', 'flugplaetze', 'kontrollzonen', 'flugbeschraenkungsgebiete', 'temporaere_betriebseinschraenkungen', 'nationalparks', 'naturschutzgebiete', 'militaerische_anlagen',
  'justizvollzugsanstalten', 'krankenhaeuser', 'behoerden', 'diplomatische_vertretungen', 'internationale_organisationen', 'polizei', 'sicherheitsbehoerden', 'labore'];
export const DE_NAMES = { flughaefen: 'Airport', flugplaetze: 'Airfield', kontrollzonen: 'Control zone, clearance needed', flugbeschraenkungsgebiete: 'Restricted airspace', temporaere_betriebseinschraenkungen: 'Temporary restriction',
  nationalparks: 'National park', naturschutzgebiete: 'Nature reserve', militaerische_anlagen: 'Military site', justizvollzugsanstalten: 'Prison', krankenhaeuser: 'Hospital', behoerden: 'Government site', diplomatische_vertretungen: 'Embassy or consulate',
  internationale_organisationen: 'International organisation', polizei: 'Police site', sicherheitsbehoerden: 'Security agency', labore: 'High-security laboratory', bahnanlagen: 'Railway', binnenwasserstrassen: 'Waterway', seewasserstrassen: 'Sea waterway',
  schifffahrtsanlagen: 'Shipping facility', bundesautobahnen: 'Motorway', bundesstrassen: 'Main road', 'ffh-gebiete': 'Protected habitat', vogelschutzgebiete: 'Bird reserve', freibaeder: 'Open-air pool or beach', industrieanlagen: 'Industrial site',
  kraftwerke: 'Power station', stromleitungen: 'Power line', umspannwerke: 'Substation', windkraftanlagen: 'Wind turbines', wohngrundstuecke: 'Homes, owner consent needed' };
export function parseDipul(text, elevation = 0) { // GetFeatureInfo as text/plain
  if (/ServiceException/.test(text) || !/Results for|no features/i.test(text)) throw new Error('unreadable');
  return text.split(/Results for FeatureType '/).slice(1).flatMap((part) => {
    const type = part.slice(0, part.indexOf("'")).split(':').pop();
    return part.split(/-{20,}/).slice(1).filter((b) => b.includes(' = ')).map((b) => {
      const g = (k) => b.match(new RegExp(`^${k} = (.*)$`, 'm'))?.[1]?.trim();
      const agl = parseFloat(g('lower_limit_m_agl')), msl = parseFloat(g('lower_limit_ft_msl'));
      const floor = Number.isFinite(agl) ? agl : Number.isFinite(msl) ? msl * 0.3048 - elevation : 0;
      if (floor > MAX_AGL) return null;
      const name = [g('generated_name_EN'), g('name')].find((n) => n && n !== 'null');
      return { level: DE_NO.includes(type) ? 'no' : 'caution', text: `${DE_NAMES[type] || type}${name ? ': ' + name : ''} (official zone)` };
    }).filter(Boolean);
  });
}
export function rateFrance(p) {
  const l = p.limite || '', raw = p.remarque || '';
  const note = /espace public en agglomération/.test(raw) ? 'No flying over public space in towns.' : raw.replace(/Altitude de référence de l'aérodrome : (\d+) m/, 'Airfield elevation $1 m.');
  if (/interdit/i.test(l)) return { level: 'no', text: `Flying prohibited (official zone). ${note}`.trim() };
  const h = l.match(/(\d+)\s*m/);
  if (h) return { level: 'caution', text: `Maximum height ${h[1]} m here (official zone). ${note}`.trim() };
  if (!l && /supérieure à 900/.test(raw)) return null; // only for drones over 900 g
  return { level: 'caution', text: `Official zone: ${[l, note].filter(Boolean).join('. ') || 'conditions apply'}` };
}
export function rateSwiss(p, plus) {
  const t = p.zone_restriction_en || '', text = `${p.zone_name_en || 'Official zone'}: ${t || 'restrictions apply'}`;
  if (!plus && /more than 250 g/i.test(t)) return { level: 'ok', text: `${p.zone_name_en}: official limit applies only over 250 g, so not to your drone` };
  return { level: /prohibited/i.test(t) || /^PROHIBITED/.test(p.zone_restriction_id || '') ? 'no' : 'caution', text };
}
export function rateSpain(p) {
  const why = { POPULATION: 'built-up area', AIR_TRAFFIC: 'air traffic', NATURE: 'nature protection', SENSITIVE: 'sensitive site', PRIVACY: 'privacy', NOISE: 'noise' }[p.reasons] || String(p.reasons || 'restricted').toLowerCase();
  const name = p.name ? `${p.name}: ` : '';
  return p.type === 'PROHIBITED' ? { level: 'no', text: `${name}flying prohibited (${why}, official zone)` } : { level: 'caution', text: `${name}${p.type === 'REQ_AUTHORIZATION' ? 'authorisation or extra conditions needed' : 'conditions apply'} (${why}, official zone)` };
}

// ---- OpenAIP ----
const AIP = { 1: ['no', 'Restricted area'], 2: ['no', 'Danger area'], 3: ['no', 'Prohibited area'], 4: ['no', 'Airport control zone (CTR)'],
  6: ['caution', 'Radio mandatory zone'], 8: ['caution', 'Temporary reserved area'], 9: ['caution', 'Temporary segregated area'],
  13: ['no', 'Aerodrome traffic zone'], 14: ['no', 'Military aerodrome traffic zone'], 16: ['caution', 'Military training route'],
  17: ['caution', 'Alert area'], 18: ['caution', 'Warning area'], 19: ['caution', 'Protected area'], 20: ['caution', 'Helicopter traffic zone'],
  25: ['caution', 'Military training area'], 29: ['caution', 'Low overflight restriction'] };
export function lowerMetres(l, elevation) { // height above ground where the airspace starts
  if (!l) return 0;
  const m = l.unit === 1 ? l.value * 0.3048 : l.unit === 6 ? l.value * 30.48 : l.value;
  return l.referenceDatum === 0 ? m : m - (elevation || 0);
}
export function classifyAip(a, elevation) {
  if (lowerMetres(a.lowerLimit, elevation) > MAX_AGL) return null;
  const [level, label] = AIP[a.type] || (a.icaoClass >= 0 && a.icaoClass <= 3 ? ['no', `Controlled airspace class ${'ABCD'[a.icaoClass]}`] : []);
  return level ? { level, text: `${a.name}: ${label}`, geometry: a.geometry } : null;
}
