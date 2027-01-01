import test from 'node:test'; import assert from 'node:assert/strict';
import * as l from './logic.js'; import { DRONES, findDrone, isHeavy } from './drones.js'; import { countryInfo } from './countries.js'; import { parseOsm } from './sources.js';
const good = { temp: 18, dew: 8, wind: 3, wind120: 5, gust: 5, precip: 0, pop: 5, vis: 20000, code: 1, cape: 0, isDay: 1, kp: 2, elevation: 50 };
const lv = (o, s) => l.assessWeather({ ...good, ...o }, s).level;
test('weather', () => {
  assert.equal(lv({}), 'ok');
  for (const o of [{ gust: 10.7 }, { wind120: 12 }, { precip: .1 }, { code: 95 }, { code: 45 }, { vis: 900 }, { temp: -11 }, { temp: 41 }, { kp: 7 }, { elevation: 4100 }]) assert.equal(lv(o), 'no', JSON.stringify(o));
  for (const o of [{ gust: 9 }, { pop: 50 }, { temp: 2 }, { kp: 5 }, { isDay: 0 }, { vis: 3000 }]) assert.equal(lv(o), 'caution', JSON.stringify(o));
  assert.equal(lv({ gust: null }), 'unknown'); assert.equal(lv({ elevation: 3500 }), 'ok'); assert.equal(lv({ elevation: 3500 }, { plus: true }), 'no');
});
test('kp both formats', () => {
  const a = l.parseKp([['time_tag', 'kp'], ['2026-01-01 00:00:00', '4.33']]), b = l.parseKp([{ time_tag: '2026-01-01T00:00:00', kp: 4.33 }]);
  assert.deepEqual(a, b); assert.equal(l.kpAt(a, a[0].t + 3600), 4.33); assert.equal(l.kpAt(a, a[0].t + 4 * 3600), null);
});
test('windows', () => assert.deepEqual(l.flightWindows([{ t: 0, level: 'ok' }, { t: 3600, level: 'ok' }, { t: 7200, level: 'no' }, { t: 10800, level: 'ok' }]), [{ start: 0, end: 7200 }, { start: 10800, end: 14400 }]));
const sq = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
test('geometry', () => { assert.ok(l.inGeometry([.5, .5], { type: 'Polygon', coordinates: [sq] })); assert.ok(!l.inGeometry([2, 2], { type: 'Polygon', coordinates: [sq] })); assert.ok(Math.abs(l.distanceToLine([0, 0], [[.01, -1], [.01, 1]]) - 1113) < 5); });
test('osm', () => {
  const o = parseOsm({ elements: [{ type: 'area', tags: { 'ISO3166-1': 'DE' } }, { type: 'area', tags: { landuse: 'military', name: 'Base' } }, { type: 'node', lon: 0.02, lat: 0, tags: { aeroway: 'aerodrome', icao: 'XXXX', name: 'Air' } }, { type: 'way', tags: { leisure: 'nature_reserve' }, geometry: [null, { lat: 1, lon: 1 }, { lat: 1, lon: 2 }, null] }] });
  assert.equal(o.country, 'DE'); const r = l.assessOsm([0, 0], o.containing, o.features); assert.deepEqual(r.map((x) => x.level), ['no', 'caution']);
});
test('openaip floor', () => {
  const a = (v, unit, referenceDatum, type = 4) => l.classifyAip({ type, name: 'x', lowerLimit: { value: v, unit, referenceDatum } }, 500);
  assert.equal(a(0, 1, 0).level, 'no'); assert.equal(a(4500, 1, 1), null); assert.equal(a(1700, 1, 1).level, 'no'); assert.equal(a(65, 6, 2), null);
});

test('south africa', () => {
  assert.equal(lv({ isDay: 0 }, { country: 'ZA' }), 'no');
  const list = [['Cape Town Intl', 'L', -33.9648, 18.6017], ['Pad', 'H', -33.91, 18.42]];
  assert.deepEqual(l.assessAirports([18.53, -33.95], list, 'ZA').map((x) => x.level), ['no']);
  assert.deepEqual(l.assessAirports([18.42, -33.905], list, 'ZA').map((x) => x.level), ['caution']);
  assert.equal(l.assessOsm([0, 0], [{ boundary: 'national_park', name: 'TM' }], [], { country: 'ZA' })[0].level, 'no');
});
test('official zones', () => {
  const d = (t, x) => `Results for FeatureType 'de.dfs.dipul:${t}':\n--------------------------------------------\n${x}\n--------------------------------------------\n`;
  const r = l.parseDipul(d('flughaefen', 'name = BER\nlower_limit_m_agl = 0.0') + d('flugbeschraenkungsgebiete', 'name = High\nlower_limit_ft_msl = 5000.0') + d('bahnanlagen', 'name = null'));
  assert.deepEqual(r.map((x) => x.level), ['no', 'caution']); assert.throws(() => l.parseDipul('<ServiceException>')); assert.deepEqual(l.parseDipul('no features were found'), []);
  assert.equal(l.rateFrance({ limite: 'Vol interdit *' }).level, 'no'); assert.equal(l.rateFrance({ limite: null, remarque: 'masse supérieure à 900g' }), null);
  const z = { zone_restriction_en: 'aircraft weighing more than 250 g is prohibited.' }; assert.equal(l.rateSwiss(z, false).level, 'ok'); assert.equal(l.rateSwiss(z, true).level, 'no');
});
test('country', async () => {
  const c = JSON.parse((await import('node:fs')).readFileSync(new URL('data/countries.json', import.meta.url)));
  for (const [la, lo, x] of [[-33.905, 18.42, 'ZA'], [-34.35, 18.49, 'ZA'], [52.5, 13.4, 'DE'], [43.69, 7.25, 'FR'], [47.4, 8.5, 'CH'], [39.57, 2.64, 'ES'], [38.7, -9.15, 'PT'], [36.4, 25.43, 'GR'], [51.5, -0.1, 'GB'], [0, -30, null]]) assert.equal(l.findCountry([lo, la], c), x, `${la},${lo}`);
});

test('zone files', async () => {
  globalThis.location = { href: 'https://x.test/' }; const k = await import('./packs.js');
  const g = { type: 'Polygon', coordinates: [[[12, 41], [12.1, 41], [12.1, 41.1], [12, 41.1], [12, 41]]] }, v = (h, low = 0) => ({ horizontalProjection: h, lowerLimit: low, uomDimensions: 'M', lowerVerticalReference: 'AGL' });
  const z = k.parseZoneFile({ features: [{ name: 'Roma', restriction: 'PROHIBITED', geometry: [v(g)] }, { name: 'C', restriction: 'REQ_AUTHORISATION', geometry: [v({ type: 'Circle', center: [12, 42], radius: 1000 }, 25)] }, { name: 'High', restriction: 'PROHIBITED', geometry: [v(g, 300)] }] });
  assert.deepEqual(z.map((x) => x.level), ['no', 'caution']); assert.ok(l.inGeometry([12.05, 41.05], z[0].geometry)); assert.ok(l.inGeometry([12.01, 42], z[1].geometry)); assert.ok(!l.inGeometry([12.02, 42], z[1].geometry));
  assert.throws(() => k.parseZoneFile({ a: 1 }));
  assert.equal(l.zonesNear([{ b: [0, 0, 1, 1], to: 5 }, { b: [0, 0, 1, 1] }, { b: [50, 0, 51, 1] }], [.5, .5]).length, 1);
  const d = k.parseDenmark({ features: [{ properties: { Farve: '1', Aktiv: 'JA', title: 'A', typeId: 'Civil Lufthavn' }, geometry: g }, { properties: { Farve: '5', title: 'B' }, geometry: g }, { properties: { Farve: '4', Aktiv: 'NEJ', title: 'C' }, geometry: g }, { properties: { Farve: '4', title: 'P', Bufferzone: '150' }, geometry: { type: 'Point', coordinates: [10, 55] } }] });
  assert.deepEqual(d.map((x) => x.level), ['no', 'caution', 'no']);
});

test('backup weather', () => {
  const t0 = Math.floor(Date.now() / 36e5) * 36e5, row = (i, d = {}, sym = 'clearsky_day') => ({ time: new Date(t0 + i * 36e5).toISOString(), data: { instant: { details: { air_temperature: 20, dew_point_temperature: 8, wind_speed: 2, wind_from_direction: 90, cloud_area_fraction: 5, ...d } }, next_1_hours: { summary: { symbol_code: sym }, details: { precipitation_amount: 0 } } } });
  const w = l.fromMet({ geometry: { coordinates: [18, -34, 42] }, properties: { timeseries: [row(0), row(1, {}, 'lightrainandthunder')] } }, -33.9, 18.4, 'UTC');
  assert.equal(w.hourly.weather_code[1], 95); assert.equal(w.elevation, 42); assert.ok(w.daily.sunset.length);
  const b = { ...good, gust: null, wind120: null, backup: true };
  assert.equal(lv({ ...b, wind: 2 }), 'unknown'); assert.equal(lv({ ...b, wind: 6 }), 'caution'); assert.equal(lv({ ...b, gust: 4 }), 'unknown'); assert.equal(lv({ ...b, wind: 11 }), 'no'); assert.equal(lv({ ...b, wind: 9 }), 'no');
});
test('sun', () => { // Berlin, 21 June 2026: sunrise about 02:43 UTC, sunset about 19:33 UTC
  const at = (h, m) => l.sunHeight(Date.UTC(2026, 5, 21, h, m) / 1000, 52.52, 13.4); assert.ok(Math.abs(at(2, 43) + .833) < .4); assert.ok(Math.abs(at(19, 33) + .833) < .4);
});

test('next days', () => {
  const tz = 'Europe/Berlin', t0 = Date.UTC(2026, 5, 21, 10) / 1000, hs = [...Array(86).keys()].map((i) => { const t = t0 + i * 3600, h = (12 + i) % 24; return { t, temp: h, gust: 5, wind: 3, precip: 0.1, isDay: h > 5 && h < 21 ? 1 : 0, level: i < 36 && h >= 9 && h < 13 ? 'ok' : h > 5 && h < 21 ? 'caution' : 'no' }; });
  const d = l.dayOverview(hs, tz, t0); assert.equal(d.length, 3); assert.equal(d[0].window.end - d[0].window.start, 4 * 3600); assert.equal(d[0].cells[9], 'ok'); assert.equal(d[0].cells[0], 'no'); assert.ok(d[0].complete);
  assert.equal(d[1].window, undefined); assert.equal(d[1].best, 'caution'); assert.deepEqual(d[1].temp, [0, 23]); assert.ok(Math.abs(d[1].rain - 2.4) < 1e-6);
  const step = { time: new Date((t0 + 3600) * 1000).toISOString(), data: { instant: { details: { wind_speed: 2, air_temperature: 9 } }, next_6_hours: { summary: { symbol_code: 'rain' }, details: { precipitation_amount: 6 } } } };
  const w = l.fromMet({ properties: { timeseries: [{ ...step, time: new Date(t0 * 1000).toISOString(), data: { ...step.data, next_1_hours: step.data.next_6_hours } }, step] } }, 52, 13, tz);
  assert.equal(w.hourly.time.length, 7); assert.equal(w.hourly.precipitation[0], 6); assert.equal(w.hourly.precipitation[3], 1); assert.equal(w.hourly.time[6], t0 + 6 * 3600);
});

test('version shown in the app matches the cached version', async () => {
  const { readFileSync } = await import('node:fs'), v = (f, re) => readFileSync(new URL(f, import.meta.url), 'utf8').match(re)?.[1];
  assert.equal(v('index.html', /Version (\d+)/), v('sw.js', /drone-check-(\d+)/));
});

test('drones', () => {
  assert.equal(new Set(DRONES.map((d) => d.id)).size, DRONES.length); assert.equal(findDrone('nonsense').id, 'mini4pro');
  for (const d of DRONES) {
    assert.ok(d.g > 100 && d.g < 1200 && d.wind >= 8 && d.wind <= 12 && d.high >= 2000 && d.high <= 6000 && d.highPlus < d.high, d.id); assert.equal(d.cls === 'C0', d.g < 250 && d.id !== 'mini2', d.id);
    assert.equal(lv({ gust: d.wind }, { drone: d }), 'no'); assert.equal(lv({ gust: d.wind * 0.8 }, { drone: d }), 'caution'); assert.equal(lv({ elevation: d.high + 1 }, { drone: d }), 'no'); assert.equal(lv({ temp: d.cold - 1 }, { drone: d }), 'no');
  }
  const D = findDrone; assert.equal(lv({ gust: 8.5 }, { drone: D('neo') }), 'no'); assert.equal(lv({ gust: 8.5 }, { drone: D('air3s') }), 'ok'); assert.equal(lv({ elevation: 3500 }, { drone: D('air3s'), plus: true }), 'ok');
  assert.ok(isHeavy(D('air3s')) && !isHeavy(D('mini4pro')) && isHeavy(D('mini4pro'), true) && !isHeavy(D('neo'), true));
  const has = (id, re, plus, c = 'DE') => assert.match(countryInfo(c, D(id), plus).rules.join(' '), re);
  has('mini4pro', /Under 250 g/); has('mini4pro', /no longer counts as C0/, true); has('air3s', /Class C1/); has('mavic4pro', /A2 certificate/); has('air2s', /without an EU class label/); has('mavic4pro', /registered with the FAA/, false, 'US'); has('mini3', /^(?!.*registered with the FAA)/, false, 'US');
});
