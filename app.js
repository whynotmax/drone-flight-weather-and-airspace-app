import { assessWeather, dayOverview, flightWindows, kpAt, assessOsm, assessAirports, airRadius, zonesNear, findCountry, rateFrance, rateSwiss, rateSpain, classifyAip, inGeometry, distanceToLine, speed, worst } from './logic.js';
import { DRONES, findDrone, isHeavy } from './drones.js';
import * as S from './sources.js';
import { countryInfo } from './countries.js';
import * as P from './packs.js';
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const WORD = { ok: 'Good', caution: 'Caution', no: "Don't fly", unknown: 'Incomplete' };
const COL = { no: '#ff4f5e', caution: '#ffb547' };
const store = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let spot = null, run = 0, state = {}, pick = 0, day = 0; // day 0 = the next 24 hours, 1 to 3 = that calendar day
const opts = () => ({ drone: findDrone($('drone').value), plus: $('plus').checked && !!findDrone($('drone').value).highPlus, unit: $('unit').value, country: state.country });

const map = L.map('map', { scrollWheelZoom: false }).setView([25, 12], 2);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'base', attribution: '© OpenStreetMap contributors' }).addTo(map);
const overlay = L.layerGroup().addTo(map), me = L.marker([0, 0], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'reticle', iconSize: [64, 64], html: '<svg viewBox="0 0 64 64"><path d="M8 20V8h12M44 8h12v12M56 44v12H44M20 56H8V44M32 2v14M32 48v14M2 32h14M48 32h14"/><circle cx="32" cy="32" r="3.5"/></svg>' }) });
L.control.scale({ imperial: false }).addTo(map);
map.on('click', (e) => check(e.latlng.lat, e.latlng.wrap().lng, 'Spot on the map', false));

function pill(id, level) { $(id).className = 'pill ' + level; $(id).textContent = WORD[level]; }
function reasons(id, list, okText) {
  const order = { no: 0, caution: 1, unknown: 2, ok: 3 };
  const rows = list.length ? [...list].sort((a, b) => order[a.level] - order[b.level]) : [{ level: 'ok', text: okText }];
  $(id).replaceChildren(...rows.map((r) => el('li', r.text, r.level)));
}
const shape = (geometry, level, text) => { const n = el('span', text); L.geoJSON(geometry, { style: { color: COL[level], weight: 2, fillOpacity: 0.14 } }).bindTooltip(n, { sticky: true }).addTo(overlay); };

const nameOf = (c) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c); } catch { return c; } };
const dateText = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

async function check(lat, lon, name, zoom = true, acc, force, tz) {
  lat = +lat.toFixed(5); lon = +lon.toFixed(5);
  const id = ++run; spot = { lat, lon, name, tz, at: Date.now() };
  state = { wx: null, air: [], sources: [], pending: true, country: null, official: new Set(), needs: null }; pick = day = 0;
  const live = () => id === run;
  overlay.clearLayers(); me.setLatLng([lat, lon]).addTo(map); if (zoom) map.setView([lat, lon], 13);
  $('place').textContent = `${name}${acc ? `, accurate to ${Math.round(acc)} m` : ''}`;
  for (const x of ['wxreasons', 'tiles', 'airreasons', 'rules', 'links', 'sources']) $(x).replaceChildren();
  $('windows').textContent = ''; $('country').textContent = ''; render();

  const src = async (label, fn) => {
    try { const v = await fn(); if (!live()) return null; state.sources.push({ label, ok: true }); return v; }
    catch (e) { if (live()) state.sources.push({ label, ok: false }); return null; } finally { if (live()) render(); }
  };
  const faaCheck = () => Promise.all(S.FAA_LAYERS.map(async (layer) => {
    const fs = await src(layer.label + ' (FAA)', () => S.faa(layer, lat, lon)); if (!fs) return;
    for (const f of fs) {
      const z = layer.rate(f.properties || {}); if (!z || !f.geometry) continue;
      const g = f.geometry, hit = layer.radius ? distanceToLine([lon, lat], [g.coordinates]) <= layer.radius : inGeometry([lon, lat], g);
      if (layer.radius) L.circle([g.coordinates[1], g.coordinates[0]], { radius: layer.radius, color: COL[z.level], weight: 1, fillOpacity: 0.06 }).bindTooltip(el('span', z.text)).addTo(overlay);
      else shape(g, z.level, z.text);
      if (hit) state.air.push(z);
    }
  }));
  const wxP = Promise.all([src('Weather (Open-Meteo)', () => S.weather(lat, lon)).then((w) => w || (live() ? src('Backup weather (MET Norway)', () => S.backupWeather(lat, lon, tz || (name === 'Your location' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'))) : null)), src('Geomagnetic activity (NOAA)', S.kp)])
    .then(([w, k]) => { if (live()) { state.wx = w ? buildWx(w, k) : false; render(); } return w; });
  const p = [lon, lat], add = (...z) => { if (live()) state.air.push(...z.filter(Boolean)); };
  const done = new Set();
  const official = async (c) => { // the country's own zone service
    if (done.has(c) || !live()) return; done.add(c);
    if (S.MAP_LAYERS[c]) S.MAP_LAYERS[c](L).addTo(overlay);
    const ok = (v) => { if (v && live()) state.official.add(c); return v || []; };
    if (c === 'DE') { const w = await wxP; add(...ok(await src('Official zones, Germany (DIPUL)', () => S.germany(lat, lon, w?.elevation)))); }
    if (c === 'FR') add(...ok(await src('Official zones, France (DGAC)', () => S.france(lat, lon))).map(rateFrance));
    if (c === 'CH') add(...ok(await src('Official zones, Switzerland (FOCA)', () => S.swiss(lat, lon))).map((z) => rateSwiss(z, isHeavy(opts().drone, opts().plus))));
    if (c === 'ES') {
      const all = await Promise.all([1, 2, 3, 4].map((n, i) => src(`Official zones, Spain, set ${n} of 4 (ENAIRE)`, () => S.spain(i, lat, lon))));
      if (all.every(Boolean)) ok(true); add(...all.flatMap((x) => x || []).map(rateSpain));
    }
    if (['US', 'PR', 'VI', 'GU'].includes(c)) { await faaCheck(); if (live() && state.sources.some((x) => x.ok && x.label.startsWith('Controlled airspace (FAA'))) state.official.add(c); }
  };
  const home = (async () => {
    const c = force || await src('Country', async () => findCountry(p, await S.bundled('countries'))); if (!live()) return;
    state.country = c; let pack = c ? await P.readPack(c) : null; if (!live()) return;
    if (c && !pack) { state.needs = c; return; } // the person downloads it with one tap
    if (pack && P.ZONES[c] && !(Date.now() - pack.zonesAt < 864e5)) { // official file: refresh once a day
      state.loading = c; render(); const fresh = await src(`Official zones, ${nameOf(c)} (latest file)`, () => P.downloadPack(c)); if (!live()) return; state.loading = null;
      if (fresh) { pack = fresh; countries(); }
    }
    render();
    if (pack?.zones) {
      const near = zonesNear(pack.zones, p), age = Date.now() - pack.zonesAt;
      for (const z of near) { shape(z.geometry, z.level, z.text); }
      const hit = new Map(near.filter((z) => inGeometry(p, z.geometry)).map((z) => [z.level + z.text, { level: z.level, text: z.text }])); add(...hit.values());
      if (age < 30 * 864e5) state.official.add(c); else add({ level: 'unknown', text: `Official zones on this device are from ${dateText(pack.zonesAt)}. Update them under Countries` });
      state.sources.push({ label: `Official zones, ${nameOf(c)}, saved ${dateText(pack.zonesAt)}`, ok: true });
    }
    const officialP = c ? official(c) : null;
    if (pack) {
      const near = pack.airports.filter((a) => Math.abs(a[2] - lat) < 0.35 && Math.abs(a[3] - lon) < 0.6);
      await officialP; if (!live()) return; const known = state.official.has(c);
      add(...assessAirports(p, near, c, known)); state.sources.push({ label: 'Airports and helipads (OurAirports)', ok: true });
      if (!known) for (const a of near) { const level = a[1] !== 'H' && (c === 'ZA' || 'LM'.includes(a[1])) ? 'no' : 'caution';
        L.circle([a[2], a[3]], { radius: a[1] === 'H' ? 500 : airRadius(a[1], c), color: COL[level], weight: 1, fillOpacity: 0.09 }).bindTooltip(el('span', a[0]), { sticky: true }).addTo(overlay); }
    }
    render();
  })();
  const osmP = (async () => {
    const c = force || findCountry(p, await S.bundled('countries').catch(() => [])); if (c && !(await P.readPack(c).catch(() => null))) return; if (!live()) return;
    const o = await src('Military sites, prisons, parks (OpenStreetMap)', () => S.osm(lat, lon)); await home; if (!live()) return;
    if (state.country === 'ZA' && !o && lat < -33.88 && lat > -34.37 && lon > 18.29 && lon < 18.5) add({ level: 'caution', text: 'Table Mountain National Park covers much of this area and bans drones. Its boundary could not be checked' });
    if (o?.country && o.country !== state.country && !force) return check(lat, lon, name, false, acc, o.country, tz); // near a border the detailed map knows better
    if (!o) return;
    add(...assessOsm(p, o.containing, o.features, { country: state.country, skipAir: !!state.country }));
    for (const f of o.features) {
      if (state.country && f.lines[0].length === 1) continue;
      const ban = f.park && state.country === 'ZA', level = !ban && ['nature area', 'power plant', 'helipad'].includes(f.kind) ? 'caution' : 'no', text = `${f.name || 'Unnamed'} (${f.kind})`;
      for (const l of f.lines) {
        if (l.length === 1) L.circle([l[0][1], l[0][0]], { radius: f.kind === 'helipad' ? 100 : 500, color: COL[level], weight: 2 }).bindTooltip(el('span', text)).addTo(overlay);
        else shape(f.closed ? { type: 'Polygon', coordinates: [l] } : { type: 'LineString', coordinates: l }, level, text);
      }
    }
  })();
  const key = store.get('aip');
  const aipP = key ? src('Controlled airspace (OpenAIP)', () => S.openAip(lat, lon, key)).then(async (items) => {
    if (!items) return; const w = await wxP; if (!live()) return;
    for (const a of items) { const c = classifyAip(a, w?.elevation); if (!c) continue; shape(c.geometry, c.level, c.text); if (inGeometry([lon, lat], c.geometry)) state.air.push(c); }
  }) : null;
  await Promise.allSettled([wxP, home, osmP, aipP]); if (!live()) return;
  state.pending = false; render();
}

function buildWx(w, kp) {
  const at = (o, i) => { const g = (k) => (i == null ? o[k] : o[k]?.[i]); return { t: g('time'), temp: g('temperature_2m'), dew: g('dew_point_2m'), wind: g('wind_speed_10m'), wind120: g('wind_speed_120m'),
    dir: g('wind_direction_10m'), gust: g('wind_gusts_10m'), precip: g('precipitation'), pop: g('precipitation_probability'), vis: g('visibility'), code: g('weather_code'), cape: g('cape'),
    cloud: g('cloud_cover'), backup: w.backup, isDay: g('is_day'), elevation: w.elevation, kp: kp ? kpAt(kp, g('time')) : null }; };
  const now = at(w.current), t0 = Date.now() / 1000 - 3600;
  const hours = w.hourly.time.map((_, i) => at(w.hourly, i)).filter((h) => h.t > t0);
  return { now, hours: hours.slice(0, 24), all: hours, tz: w.timezone, daily: w.daily };
}

// The dial is a 24-hour clock, midnight on top. Bars show gusts hour by hour; the dashed ring is the drone's limit.
const pt = (r, h) => { const a = (h / 24) * 2 * Math.PI - Math.PI / 2; return [200 + r * Math.cos(a), 200 + r * Math.sin(a)].map((n) => n.toFixed(1)).join(' '); };
const arc = (r, a, b) => `M${pt(r, a)}A${r} ${r} 0 ${b - a > 12 ? 1 : 0} 1 ${pt(r, b)}`;
const R0 = 136, RL = 180; // inner radius, radius of the limit ring
function clock(t, tz) { const [h, m] = new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).split(':').map(Number); return h + m / 60; }
function drawDial(hs, wx, n, sr, ss, label) {
  const g = (k, a, body) => { const e = document.createElementNS('http://www.w3.org/2000/svg', k); for (const x in a) e.setAttribute(x, a[x]); if (body != null) e.textContent = body; return e; }, out = [], top = [];
  const val = (h) => (Number.isFinite(h?.gust) ? h.gust : h?.wind);
  out.push(g('circle', { class: 'face', cx: 200, cy: 200, r: R0 - 6 }), g('circle', { class: 'limit', cx: 200, cy: 200, r: RL }), g('circle', { class: 'rim', cx: 200, cy: 200, r: 92 }));
  for (let i = 0; i < 96; i++) out.push(g('path', { class: i % 4 ? 'tick' : 'tick hour', d: `M${pt(R0 - 8, i / 4)}L${pt(R0 - (i % 24 ? i % 4 ? 12 : 16 : 20), i / 4)}` }));
  for (let i = 0; i < 24; i++) {
    const k = hs ? hs.findIndex((h) => Math.floor(clock(h.t, wx.tz)) === i) : -1, h = hs?.[k], on = k >= 0 && k === pick, lv = h ? h.level : 'idle';
    const next = hs?.[k + 1], a = val(h), b = Number.isFinite(val(next)) ? val(next) : a; let d = '';
    for (let j = 0; j < 4; j++) { const v = Number.isFinite(a) ? a + ((b - a) * j) / 4 : 0, x = i + (j + 0.5) / 4; d += `M${pt(R0, x)}L${pt(Math.min(198, R0 + 5 + (v / opts().drone.wind) * (RL - R0 - 5)), x)}`; }
    out.push(g('path', { class: `bar ${lv}${on ? ' sel' : ''}`, d }));
    if (!(i % 6)) { const [x, y] = pt(104, i).split(' '); out.push(g('text', { class: 'mark', x, y }, String(i).padStart(2, '0'))); }
    const wedge = (r, R) => `M${pt(r, i)}L${pt(R, i)}A${R} ${R} 0 0 1 ${pt(R, i + 1)}L${pt(r, i + 1)}A${r} ${r} 0 0 0 ${pt(r, i)}Z`;
    if (on) { const [x, y] = pt(124, i + 0.5).split(' '); top.push(g('path', { class: 'pick', d: wedge(R0 - 2, 198) }), g('path', { class: 'tab', d: wedge(113, R0 - 1) }), g('text', { class: 'tabtext', x, y }, String(i).padStart(2, '0')));
      const knob = g('g', { class: 'knob', transform: `rotate(${(i + 0.5) * 15} 200 200)` }); knob.append(g('circle', { cx: 200, cy: 0, r: 16 }), g('path', { d: 'M196 -5l-5 5l5 5M204 -5l5 5l-5 5' })); top.push(knob); }
  }
  if (sr && ss && clock(ss, wx.tz) > clock(sr, wx.tz)) out.push(g('path', { class: 'day', d: arc(92, clock(sr, wx.tz), clock(ss, wx.tz)) }));
  const has = Number.isFinite(n?.gust), v = val(n), t = Number.isFinite(v) ? speed(v, $('unit').value).split(' ') : null;
  if (label) out.push(g('text', { class: 'clock', x: 200, y: 149 }, label[0]), g('text', { class: 'lab', x: 200, y: 179 }, label[1]), g('path', { class: 'rule', d: 'M170 197h60' }));
  const num = g('text', { class: 'big', x: 200, y: label ? 223 : 200 }, t ? t[0] : label ? 'No data' : '--'); if (t) num.append(g('tspan', { class: 'unit', dx: 5 }, t[1]));
  out.push(num, g('text', { class: 'lab', x: 200, y: 252 }, n ? (has ? 'Gusts' : 'Wind') : spot && state.wx == null ? 'Scanning' : 'No data'));
  if (Number.isFinite(n?.dir)) out.push(g('path', { class: 'needle', d: 'M200 128l-7 -15l7 4l7 -4z', transform: `rotate(${n.dir} 200 200)` })); // sits where the wind comes from, pointing downwind
  const marker = g('g', { class: 'marker' }); marker.append(...top); $('dial').replaceChildren(...out, marker); glide();
}

function openDay(i) { // start at the day's best period, or else at its first least-bad daylight hour
  const d = i ? state.days[i - 1] : null, at = d ? d.hours.findIndex((h) => (d.window ? h.t === d.window.start : h.isDay && h.level === d.best)) : 0;
  day = i; pick = Math.max(0, at); render();
  $('hero').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  $(i ? 'back' : 'hour').focus({ preventScroll: true });
}
function drawDays(wx, o, T, days) {
  const TEXT = { unknown: 'Not confirmed', caution: 'Only with caution', no: "Don't fly" };
  const rows = days.map((d, i) => {
    const row = el('li'), btn = el('button', null, 'dayrow'), top = el('span', null, 'top'), name = el('b', i ? new Date(d.t * 1000).toLocaleDateString('en-GB', { weekday: 'long', timeZone: wx.tz }) : 'Tomorrow');
    name.append(el('small', new Date(d.t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: wx.tz })));
    top.append(name, el('span', d.window ? `Best ${T(d.window.start)}–${T(d.window.end)}` : TEXT[d.best], 'verdict ' + d.best));
    const facts = [d.temp && `${Math.round(d.temp[0])} to ${Math.round(d.temp[1])} °C`, d.gust != null ? `Gusts to ${speed(d.gust, o.unit)}` : d.wind != null && `Wind to ${speed(d.wind, o.unit)}`, d.rain != null && (d.rain >= 0.1 ? `Rain ${d.rain.toFixed(1)} mm` : 'Dry'), !d.complete && 'Part of the day only'].filter(Boolean);
    const info = el('span', null, 'facts'); info.append(...facts.map((f) => el('span', f)));
    const strip = el('span', null, 'strip'); strip.setAttribute('aria-hidden', 'true'); strip.append(...d.cells.map((l) => el('i', null, l || 'none')));
    btn.type = 'button'; btn.setAttribute('aria-pressed', day === i + 1); btn.onclick = () => openDay(i + 1); btn.append(top, info, strip); row.append(btn); return row;
  });
  const list = el('ol'), scale = el('div', null, 'dayscale'); list.append(...rows); scale.setAttribute('aria-hidden', 'true'); scale.append(...['00:00', '06:00', '12:00', '18:00', '24:00'].map((t) => el('span', t)));
  $('days').hidden = !rows.length; $('days').replaceChildren(el('h2', `Weather for the next ${rows.length === 1 ? 'day' : rows.length + ' days'}`), el('p', 'This is the weather only. Airspace rules say don\'t fly here on any of these days.', 'airnote'), el('p', 'Tap a day to see it hour by hour.', 'small'), list, scale);
}
function render() {
  const o = opts(), { wx, pending, air, sources } = state;
  let wl = 'unknown', when = '', calm = '';
  $('hour').disabled = !wx; $('limit').textContent = `Wind limit ${speed(o.drone.wind, o.unit)}`; $('plusrow').hidden = !o.drone.highPlus;
  if (wx) {
    const T = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: wx.tz });
    const nowT = Date.now() / 1000, date = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: wx.tz });
    const days = state.days = dayOverview(wx.all.map((h) => ({ ...h, level: assessWeather(h, o).level })), wx.tz, nowT);
    if (day > days.length) day = pick = 0;
    const shown = day ? days[day - 1].hours : wx.hours, live = !day && !pick, n = live ? wx.now : shown[pick];
    const hs = shown.map((h, i) => ({ ...h, ...assessWeather(i || day ? h : { ...wx.now, t: h.t }, o) }));
    const dayName = (t) => (date(t) === date(nowT) ? 'today' : days[0] && date(t) === date(days[0].t) ? 'tomorrow' : new Date(t * 1000).toLocaleDateString('en-GB', { weekday: 'long', timeZone: wx.tz }));
    when = live ? '' : T(n.t) + (dayName(n.t) === 'today' ? '' : ' ' + dayName(n.t));
    $('hour').max = hs.length - 1; $('hour').value = pick; $('hour').setAttribute('aria-valuetext', when || 'Now');
    const zone = wx.tz === 'UTC' ? ', UTC' : '';
    const list = [...assessWeather(n, o).reasons]; if (n.kp == null) list.push({ level: 'unknown', text: 'Geomagnetic (GPS) data is unavailable' });
    wl = worst(list.map((r) => r.level)); pill('wxlevel', wl); reasons('wxreasons', list, 'Everything is within safe limits for your drone');
    const x = (v, u, d = 0) => (Number.isFinite(v) ? v.toFixed(d) + u : 'No data'), W = (v) => (Number.isFinite(v) ? speed(v, o.unit) : 'No data');
    const up = wx.daily?.sunset?.findIndex((s) => s > n.t) ?? -1, i = up < 0 ? 0 : up;
    const from = Number.isFinite(n.dir) ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(n.dir / 45) % 8] : '';
    const fill = (id, rows) => $(id).replaceChildren(...rows.map(([k, v]) => { const d = el('div'); d.append(el('dt', k), el('dd', v)); return d; }));
    fill('corners', [[`Wind${from ? ' ' + from : ''}`, W(n.wind)], ['At 120 m', W(n.wind120)], ['Temperature', x(n.temp, ' °C')], ['Rain chance', x(n.pop, '%')]]);
    fill('tiles', [['Gust margin', Number.isFinite(n.gust) ? (n.gust < o.drone.wind ? speed(o.drone.wind - n.gust, o.unit) : 'None') : 'No data'], ['Rain', x(n.precip, ' mm', 1)], ['Visibility', x(n.vis == null ? NaN : n.vis / 1000, ' km')], ['Cloud', x(n.cloud, '%')], ['Kp index', x(n.kp ?? NaN, '', 1)], ['Sunset', wx.daily?.sunset?.[i] ? T(wx.daily.sunset[i]) : 'None']]);
    const win = flightWindows(hs); calm = win.map((w) => `${T(w.start)}–${T(w.end)}`).join(', ');
    $('windows').replaceChildren(...(win.length ? ['Best weather: ', el('b', calm), wx.tz === 'UTC' ? ' UTC' : ' local time'] : [n.backup ? 'The backup forecast cannot confirm clear hours.' : `No fully clear weather window ${day ? 'on this day' : 'in the next 24 hours'}.`]));
    const span = day ? `on ${new Date(shown[0].t * 1000).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: wx.tz })}` : 'over the next 24 hours';
    $('hint').hidden = store.get('dragged') === '1'; $('viewbar').hidden = !day; $('viewday').textContent = day ? span.slice(3) : '';
    $('hour').setAttribute('aria-label', `Time to check, ${span}`); $('dial').setAttribute('aria-label', `Gusts ${span}, with the drone's limit`);
    const sun = (k) => (day ? wx.daily?.[k]?.find((t) => date(t) === date(shown[0].t)) : wx.daily?.[k]?.[0]);
    drawDial(hs, wx, n, sun('sunrise'), sun('sunset'), [T(live ? nowT : n.t), (live ? 'now' : dayName(n.t)) + zone]); drawDays(wx, o, T, days);
  } else { for (const id of ['corners', 'windows']) $(id).replaceChildren(); $('days').hidden = $('viewbar').hidden = true; drawDial(null, null, null); pill('wxlevel', 'unknown'); reasons('wxreasons', [{ level: 'unknown', text: wx === false ? 'Weather could not be loaded. Do not rely on this check.' : spot ? 'Loading weather…' : 'Waiting for a location' }]); }

  const list = [...new Map((air || []).map((r) => [r.text, r])).values()], failed = (sources || []).filter((s) => !s.ok && !/Open-Meteo|MET Norway|NOAA|^Country/.test(s.label));
  if (!spot) list.push({ level: 'unknown', text: 'Waiting for a location' });
  else if (pending) list.push({ level: 'unknown', text: 'Checking airspace…' });
  if (failed.length) list.push({ level: 'unknown', text: `Not checked, no response: ${failed.map((f) => f.label).join(', ')}` });
  const controlled = state.official?.has(state.country) || sources?.some((s) => s.ok && /OpenAIP/.test(s.label));
  if (state.needs) list.push({ level: 'unknown', text: `Download ${nameOf(state.needs)} to check airports, no-fly zones and rules` });
  else if (spot && !pending && !controlled) list.push({ level: 'unknown', text: 'Controlled airspace is not fully checked here. Confirm with the links under Local rules, or add a free OpenAIP key in Settings' });
  const imp = P.IMPORT[state.country]; $('zonefile').hidden = !imp || state.needs; if (imp) { $('zoneinfo').textContent = state.official.has(state.country) ? 'Your official zone file is loaded. Add a newer one any time.' : `${nameOf(state.country)} publishes official zones but not for other apps to load. Download the zone file (ED-269 JSON) from the authority, then add it here.`; $('zonelink').href = imp[1]; $('zonelink').textContent = `Open ${imp[0]}`; }
  const info = state.country && !state.needs ? countryInfo(state.country, o.drone, o.plus) : null;
  if (info?.importRisk) list.push({ level: 'no', text: 'Drones may be banned in this country. See Rules below' });
  const al = worst(list.map((r) => r.level)); pill('airlevel', al); reasons('airreasons', list, 'No restriction found in the sources checked. Confirm with the links under Local rules');
  $('sources').replaceChildren(...(sources || []).map((s) => el('li', `${s.label}: ${s.ok ? 'checked' : 'failed'}`)));
  if (info) {
    $('country').textContent = `in ${nameOf(state.country)}`; $('rules').replaceChildren(...info.rules.map((r) => el('li', r)));
    $('links').replaceChildren(...info.links.map(([t, u]) => { const a = el('a', t); a.href = u; a.target = '_blank'; a.rel = 'noopener'; return a; }));
  } else if (spot && !pending && !state.needs) $('rules').replaceChildren(el('li', 'Country could not be detected. Look up the local aviation authority before flying.'));
  $('scope').classList.toggle('scan', !!spot && (!!pending || !!state.loading));
  $('fix').textContent = spot ? `${Math.abs(spot.lat).toFixed(4)}° ${spot.lat < 0 ? 'S' : 'N'}  ${Math.abs(spot.lon).toFixed(4)}° ${spot.lon < 0 ? 'W' : 'E'}` : 'No position';
  $('ask').hidden = !!spot; if (!spot) return;
  const total = worst([wl, al]); $('hero').className = pending && total !== 'no' ? 'unknown' : total;
  const closed = al === 'no' && list.find((r) => r.level === 'no').text.replace(/ \(official zone\)/, '').replace(/\.$/, ''); // good weather never helps where the airspace is closed
  $('headline').textContent = closed ? "Don't fly here" : total === 'no' ? (when ? `Don't fly at ${when}` : "Don't fly right now") : pending ? 'Checking…' : { ok: 'Good to fly', caution: 'Fly with caution', unknown: 'Not fully checked' }[total] + (when ? ` at ${when}` : '');
  $('sub').textContent = closed ? `${closed}. Weather${when ? ` at ${when}` : ' now'}: ${WORD[wl]}.` : `Weather: ${WORD[wl]}. Airspace: ${WORD[al]}.`;
  $('hero').classList.toggle('closed', !!closed); if (closed) document.querySelectorAll('.verdict.ok').forEach((e) => { e.textContent = e.textContent.replace('Best', 'Calm'); });
  if (closed && calm) $('windows').textContent = `The weather would suit ${calm}, but airspace rules say don't fly here.`;
  const need = state.needs; $('get').hidden = !need; document.querySelectorAll('.needs').forEach((e) => { e.hidden = !!need; });
  if (state.loading) { $('headline').textContent = 'Checking…'; $('sub').textContent = `Getting the latest official zones for ${nameOf(state.loading)}…`; }
  if (need) {
    $('hero').className = 'unknown'; $('headline').textContent = `${nameOf(need)} isn't on your device yet`; $('sub').textContent = `Weather: ${WORD[wl]}. Download the country to check where you can fly.`;
    if (!busy) { $('getbtn').textContent = `Download ${nameOf(need)}`; $('getinfo').textContent = [P.LIVE.includes(need) ? 'Official no-fly zones' : 'Airports and sensitive sites (no official zone feed yet)', 'local rules', 'links to the authority'].join(', ') + '.'; }
  }
}

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const HELP = IOS ? ['Open the iPhone Settings app, then Privacy & Security, then Location Services. Turn it on.', 'In the list below, open Safari Websites (or your browser) and choose While Using the App.', 'Come back here, reload the page, tap Use my location and choose Allow.', 'Still blocked? In Safari, open the menu in the address bar, then the settings for this website, and set Location to Ask or Allow.']
  : ['Tap the icon to the left of the web address, then Permissions, and allow Location.', 'Check that location is turned on for your phone and for this browser.', 'Reload the page and tap Use my location.'];
function locate() {
  if (!navigator.geolocation) return say('Location is not supported in this browser. Search for a place instead.');
  if (!spot) { $('headline').textContent = 'Finding you…'; $('sub').textContent = 'Choose Allow if your phone asks for your location.'; }
  $('askhelp').hidden = true; $('askbtn').textContent = 'Finding you…';
  const before = run, done = () => { $('askbtn').textContent = 'Use my location'; };
  navigator.geolocation.getCurrentPosition((p) => { done(); store.set('located', '1'); if (run === before) check(p.coords.latitude, p.coords.longitude, 'Your location', true, p.coords.accuracy); },
    (e) => {
      done(); if (run !== before) return;
      if (e.code !== 1) return say('Could not get your location. Try again outdoors, or search for a place.');
      store.set('located', ''); say('Your phone is blocking location for this page. You can still search for a place or tap the map.');
      const list = el('ol'); list.append(...HELP.map((t) => el('li', t))); $('askhelp').replaceChildren(el('p', 'To allow it:'), list); $('ask').hidden = $('askhelp').hidden = false;
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}
// Phones only ask reliably after a tap, so a first visit shows a button. Later visits start by themselves.
async function start() {
  const p = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
  if (!spot && p?.state !== 'denied' && (p?.state === 'granted' || store.get('located') === '1')) locate();
}
function say(t) { if (!spot) $('headline').textContent = 'Where are you flying?'; $('sub').textContent = t; }
$('locate').onclick = $('askbtn').onclick = locate;
$('search').onsubmit = async (e) => {
  e.preventDefault(); const q = $('q').value.trim(), box = $('results'); if (!q) return; box.hidden = false;
  try {
    const r = await S.searchPlace(q);
    box.replaceChildren(...(r.length ? r.map((p) => { const b = el('button', [p.name, p.admin1, p.country].filter(Boolean).join(', ')); b.onclick = () => { box.hidden = true; $('q').value = ''; $('q').blur(); remember({ name: p.name, lat: p.latitude, lon: p.longitude, tz: p.timezone }); check(p.latitude, p.longitude, p.name, true, undefined, undefined, p.timezone); }; const li = el('li'); li.append(b); return li; }) : [el('p', 'No place found. Try another spelling.')]));
  } catch { box.replaceChildren(el('p', 'Search did not respond. Tap the map instead.')); }
};
const again = () => { if (spot) check(spot.lat, spot.lon, spot.name, false, undefined, undefined, spot.tz); };
for (const name of new Set(DRONES.map((x) => x.group))) { const group = el('optgroup'); group.label = name; group.append(...DRONES.filter((x) => x.group === name).map((x) => { const q = el('option', x.name); q.value = x.id; return q; })); $('drone').append(group); }
$('drone').value = findDrone(store.get('drone')).id; $('drone').onchange = () => { store.set('drone', $('drone').value); if (state.country === 'CH') again(); else render(); }; // Swiss zones depend on weight, so check them again
$('plus').checked = store.get('plus') === '1'; $('plus').onchange = () => { store.set('plus', $('plus').checked ? '1' : ''); again(); };
$('unit').value = store.get('unit') || 'kmh'; $('unit').onchange = () => { store.set('unit', $('unit').value); render(); };
$('clicks').checked = store.get('clicks') === '1'; $('clicks').onchange = () => { store.set('clicks', $('clicks').checked ? '1' : ''); wakeAudio(); };
const bright = () => document.documentElement.classList.toggle('bright', $('bright').checked);
$('bright').checked = store.get('bright') === '1'; bright(); $('bright').onchange = () => { store.set('bright', $('bright').checked ? '1' : ''); bright(); };
$('back').onclick = () => openDay(0);
$('hour').oninput = () => { pick = +$('hour').value; render(); }; // hidden, for keyboards and screen readers

// The dial turns like a wheel: grab it anywhere outside the middle and the marker moves by the same angle as the finger.
// A tap jumps to that hour. Touches in the middle still scroll the page.
const pad = $('pad'), HUB = 60; let drag = null;
const at = (e) => { const b = $('dial').getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 400 - 200, y = ((e.clientY - b.top) / b.height) * 400 - 200; return { r: Math.hypot(x, y), h: ((Math.atan2(x, -y) / (2 * Math.PI)) * 24 + 24) % 24 }; };
const turn = (a, b) => ((a - b + 36) % 24) - 12; // shortest way round, in hours
const last = () => +$('hour').max, choose = (k) => { k = Math.min(last(), Math.max(0, k)); if (k !== pick) { pick = k; render(); } };
function glide() { // between hours the marker follows the finger, and settles on the hour when let go
  const m = document.querySelector('#dial .marker'); if (!m) return;
  m.style.transform = drag?.moved ? `rotate(${(Math.min(last() + 1, Math.max(0, drag.pos)) - pick - 0.5) * 15}deg)` : '';
}
function jump(h) {
  const start = Math.floor(clock((day ? state.days[day - 1].hours : state.wx.hours)[0].t, state.wx.tz)), k = Math.floor((h - start + 24) % 24);
  choose(k > last() && k - last() > 24 - k ? 0 : k);
}
// Gear feel: a light tick for every bar that passes (four an hour), a firmer one on the hour, a thud at either end.
// Android vibrates. Apple gives websites no vibration, apart from a side effect of switches that only some iOS versions have; the click sound covers the rest.
let audio = null, lastTick = 0, iosTick = null;
if (!navigator.vibrate && 'ontouchstart' in window) { iosTick = el('label'); const i = el('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1; iosTick.hidden = true; iosTick.setAttribute('aria-hidden', 'true'); iosTick.append(i); document.body.append(iosTick); }
function wakeAudio() { if (!$('clicks').checked) return; try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume(); } catch {} }
function tick(kind) { // 0 = tooth, 1 = hour, 2 = end stop
  const t = performance.now(); if (!kind && t - lastTick < 28) return; lastTick = t;
  if (navigator.vibrate) navigator.vibrate([10, 20, 45][kind]); else if (kind) iosTick?.click();
  if (!$('clicks').checked || audio?.state !== 'running') return;
  const o = audio.createOscillator(), g = audio.createGain(), n = audio.currentTime, len = [0.012, 0.022, 0.06][kind];
  o.type = 'square'; o.frequency.setValueAtTime([2600, 1700, 320][kind], n); o.frequency.exponentialRampToValueAtTime([900, 500, 90][kind], n + len);
  g.gain.setValueAtTime([0.05, 0.13, 0.2][kind], n); g.gain.exponentialRampToValueAtTime(0.0001, n + len); o.connect(g).connect(audio.destination); o.start(n); o.stop(n + len);
}
function grab(e) {
  const p = at(e); if (!state.wx || drag || p.r < HUB) return false;
  drag = { h: p.h, pos: pick + 0.5, x: e.clientX, y: e.clientY, moved: false }; pad.classList.add('held'); wakeAudio(); return true;
}
function move(e) {
  const p = at(e); if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return; // a tap, so far
  drag.moved = true;
  if (p.r < 25) { drag.h = null; return; } // the angle means nothing at the centre
  const was = drag.pos, end = last() + 1, inside = (v) => v > 0 && v < end;
  if (drag.h != null) drag.pos += turn(p.h, drag.h); // keeps counting past the ends, so it never skips from the last hour to the first
  drag.h = p.h;
  if (inside(was) && !inside(drag.pos)) tick(2); else if (inside(drag.pos)) { if (Math.floor(was) !== Math.floor(drag.pos)) tick(1); else if (Math.floor(was * 4) !== Math.floor(drag.pos * 4)) tick(0); }
  choose(Math.floor(drag.pos)); glide();
}
function release(tapped) {
  const d = drag; drag = null; pad.classList.remove('held'); wakeAudio();
  if (d.moved) { store.set('dragged', '1'); $('hint').hidden = true; glide(); } else if (tapped) { const old = pick; jump(d.h); if (pick !== old) tick(1); }
}
// Fingers use plain touch events, which behave the same on every phone. Mice and pens use pointer events.
let finger = null; const mine = (e) => [...e.changedTouches].find((t) => t.identifier === finger);
pad.addEventListener('touchstart', (e) => { if (drag) { e.preventDefault(); return; } const t = e.changedTouches[0]; if (e.touches.length === 1 && grab(t)) { finger = t.identifier; e.preventDefault(); } }, { passive: false });
pad.addEventListener('touchmove', (e) => { if (!drag) return; e.preventDefault(); const t = mine(e); if (t) move(t); }, { passive: false });
for (const end of ['touchend', 'touchcancel']) pad.addEventListener(end, (e) => { if (drag && mine(e)) { finger = null; release(end === 'touchend'); } });
pad.onpointerdown = (e) => { if (e.pointerType !== 'touch' && !e.button && grab(e)) pad.setPointerCapture(e.pointerId); };
pad.onpointermove = (e) => { if (e.pointerType === 'touch') return; if (drag) move(e); else pad.style.cursor = state.wx && at(e).r > HUB ? 'grab' : ''; };
pad.onpointerup = pad.onpointercancel = (e) => { if (e.pointerType !== 'touch' && drag) release(e.type === 'pointerup'); };
const recent = () => { try { return JSON.parse(store.get('recent')) || []; } catch { return []; } };
function places() { $('places').replaceChildren(...recent().map((p) => { const b = el('button', p.name); b.onclick = () => check(p.lat, p.lon, p.name, true, undefined, undefined, p.tz); return b; })); }
function remember(p) { store.set('recent', JSON.stringify([p, ...recent().filter((r) => r.name !== p.name)].slice(0, 8))); places(); }
places();

// On wide screens the country list fills the left column; on phones it stays below the rules.
const wide = matchMedia('(min-width:940px)'), cols = document.querySelectorAll('.col'), lib = $('library');
const arrange = () => (wide.matches ? cols[0].append(lib) : cols[1].insertBefore(lib, cols[1].lastElementChild)); wide.onchange = arrange; arrange();

let busy = false;
async function get(c, btn, note) { // download or update one country
  if (busy) return; busy = true; const label = btn.textContent; btn.disabled = true; btn.textContent = 'Downloading…'; let ok = false;
  try { await P.downloadPack(c); ok = true; } catch { note.textContent = `${nameOf(c)} could not be downloaded. Check your connection and try again.`; }
  btn.disabled = false; btn.textContent = label; busy = false;
  if (ok) { await countries(); note.textContent = `${nameOf(c)} is ready.`; if (state.country === c) again(); }
}
$('getbtn').onclick = () => state.needs && get(state.needs, $('getbtn'), $('getinfo'));
async function countries() {
  const have = await P.listPacks(), byName = (a, b) => nameOf(a).localeCompare(nameOf(b));
  $('packs').replaceChildren(...await Promise.all([...have].sort(byName).map(async (c) => {
    const pack = await P.readPack(c), li = el('li'), t = el('div'), starter = P.STARTERS.includes(c);
    t.append(el('b', nameOf(c)), el('span', P.LIVE.includes(c) ? 'Official zones, checked live' : pack?.zonesAt ? `Official zones from ${dateText(pack.zonesAt)}` : P.ZONES[c] ? 'Official zones load on first use' : 'Airports, sensitive sites and rules')); li.append(t);
    if (P.ZONES[c]) { const b = el('button', 'Update'); b.onclick = () => get(c, b, $('packnote')); li.append(b); }
    if (!starter) { const b = el('button', 'Remove'); b.setAttribute('aria-label', `Remove ${nameOf(c)}`); b.onclick = async () => { await P.removePack(c); await countries(); if (state.country === c) again(); }; li.append(b); }
    return li;
  })));
  const all = await S.bundled('countries').catch(() => []);
  $('more').replaceChildren(new Option('Choose a country', ''), ...all.map((x) => x[0]).filter((c) => !have.includes(c)).sort(byName).map((c) => new Option(nameOf(c), c)));
}
countries();
$('add').onclick = () => { const c = $('more').value; if (c) get(c, $('add'), $('packnote')); };
$('file').onchange = async () => {
  const f = $('file').files[0], c = state.country; if (!f || !c) return;
  try { await P.importZones(c, JSON.parse(await f.text())); await countries(); again(); } catch { $('zoneinfo').textContent = 'That file could not be read. It should be the ED-269 JSON or GeoJSON zone file.'; }
  $('file').value = '';
};
$('aip').value = store.get('aip'); $('save').onclick = () => { store.set('aip', $('aip').value.trim()); again(); };
document.addEventListener('click', (e) => { if (!e.target.closest('header')) $('results').hidden = true; });
document.addEventListener('visibilitychange', () => { if (!document.hidden && spot && Date.now() - spot.at > 600000) spot.name === 'Your location' ? locate() : check(spot.lat, spot.lon, spot.name, false, undefined, undefined, spot.tz); });
render(); start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
