import { isHeavy } from './drones.js';
// Short, deliberately cautious summaries. Always link to the authority.
const EU = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE NO IS LI CH'.split(' ');
const EASA = ['EASA: drone rules and national authorities', 'https://www.easa.europa.eu/en/domains/drones-air-mobility'];
const A3 = 'stay at least 150 m from homes, shops and busy places, and keep everyone not involved out of the area (subcategory A3).';
const euClass = (d, plus) => {
  if (plus && d.highPlus) return `The Plus battery takes the drone over 250 g, so it no longer counts as C0. Unless yours carries a C1 label, ${A3}`;
  if (d.g < 250) return 'Under 250 g you fly in subcategory A1.';
  if (d.cls === 'C1') return 'Class C1: you fly in subcategory A1. Do not fly over people who are not involved. You need the free online A1/A3 training and test.';
  if (d.cls === 'C2') return 'Class C2: with the A2 certificate, keep 30 m from people (5 m in low-speed mode). Without it, ' + A3;
  return `Over 250 g and sold without an EU class label: ${A3} You also need the online A1/A3 test. Check the drone for a label, as some were added later.`;
};
const euRules = (d, plus) => [
  'Stay below 120 m above the ground and keep the drone in sight.',
  'Register as an operator (the drone has a camera) and put the number on the drone. One registration covers all EASA countries.',
  'Never fly over crowds.',
  euClass(d, plus),
  ];
// Extra national points. 'Reported' marks things found only in secondary sources.
const EXTRA = {
  DE: ['Liability insurance is required for every drone, whatever its weight.', 'Flying over homes needs the residents\' consent, because the drone has a camera.'],
  ES: ['Towns and cities are restricted zones: check the conditions for each spot.', 'Insurance: sources disagree for small drones, so carry liability cover.'],
  IT: ['Liability insurance is reported as required for every drone, whatever its weight.', 'Official zones are published on D-Flight. An operator number from another EASA country is valid here.'],
  PT: ['Reported: any drone with a camera needs prior permission from the aeronautical authority (AAN) to take aerial images. Apply well before you travel.', 'Reported: Madeira requires insurance for every drone.'],
  DK: ['Stay at least 150 m from royal castles, embassies, prisons and police sites, and further from airports and military sites.', 'Protected nature areas are closed while they are active.'],
  SE: ['Within 5 km of a runway you need clearance from air traffic control.', 'In control zones outside that distance, stay very low (50 m is commonly cited) or ask for clearance.', 'Many national parks and reserves restrict drones.'],
};
const MAPS = {
  DE: ['DIPUL map (official)', 'https://maptool-dipul.dfs.de/'], FR: ['Géoportail (official)', 'https://www.geoportail.gouv.fr/'],
  ES: ['ENAIRE Drones (official)', 'https://drones.enaire.es/'], IT: ['D-Flight (official)', 'https://www.d-flight.it/'],
  AT: ['Dronespace (official)', 'https://www.dronespace.at/'], BE: ['Droneguide', 'https://map.droneguide.be/'],
  PT: ['ANAC zones (official)', 'https://dnt.anac.pt/'], DK: ['Dronezoner (official)', 'https://www.dronezoner.dk/'], SE: ['LFV drone map (official)', 'https://dronechart.lfv.se/'],
  CH: ['Swiss federal map (official)', 'https://map.geo.admin.ch/'],
};
const OTHER = {
  ZA: { rules: () => ['Stay at least 10 km from airports, airstrips and helipads unless SACAA gives permission.', 'Stay at least 50 m from people, buildings and roads. This applies to drones under 250 g too.',
      'Daylight only, and always keep the drone in sight.', 'Drones are banned in every national park, including Table Mountain and Kruger.',
      'Sources disagree on whether a private drone must be registered, and on the height limit (older guidance says about 45 m). Ask SACAA before you travel.'],
    links: [['SACAA: unmanned aircraft', 'https://www.caa.co.za/industry-information/uas/'], ['SANParks', 'https://www.sanparks.org/'], ['Western Cape: no-fly zones', 'https://www.westerncape.gov.za/general-publication/no-fly-zones-drones']] },
  US: { rules: (d, heavy) => [...(heavy ? ['Your drone is over 250 g, so it must be registered with the FAA, even for fun.'] : []), 'Stay below 400 ft (120 m) and keep the drone in sight.', 'Flying for fun: pass the free TRUST test and carry proof.',
      'Controlled airspace needs LAANC approval before take-off.', 'Flying for work needs a Part 107 certificate and registration.', 'National parks ban take-off and landing.'],
    links: [['FAA drones', 'https://www.faa.gov/uas'], ['FAA live flight restrictions (TFRs)', 'https://tfr.faa.gov/']] },
  GB: { rules: (d, heavy) => ['Stay below 120 m and keep the drone in sight.', 'You need a Flyer ID and an Operator ID (100 g or more with a camera, since January 2026).', 'Never fly over crowds.', ...(heavy ? ['Your drone is over 250 g: how close you may fly to people and buildings depends on its class label. Check the Drone Code.'] : [])],
    links: [['CAA Drone Code', 'https://www.caa.co.uk/drones/']] },
  CA: { links: [['Transport Canada drone safety', 'https://tc.canada.ca/en/aviation/drone-safety']] },
  AU: { links: [['CASA drones', 'https://www.casa.gov.au/drones']] },
  NZ: { links: [['NZ CAA drones', 'https://www.aviation.govt.nz/drones/']] },
  JP: { rules: () => ['Drones of 100 g or more must be registered before flying, so yours counts.'], links: [['Japan MLIT', 'https://www.mlit.go.jp/en/']] },
};
// Countries known for import bans or confiscation at customs.
const IMPORT = ['MA', 'EG', 'CU', 'NI', 'IR', 'SY', 'KP'];
export function countryInfo(code, drone, plus) {
  const links = [], o = OTHER[code];
  let rules = ['I have no rule summary for this country. Check with the national aviation authority before flying.'];
  if (EU.includes(code)) { rules = [...euRules(drone, plus), ...(EXTRA[code] || ['Insurance rules differ by country.'])]; if (MAPS[code]) links.push(MAPS[code]); links.push(EASA); }
  else if (o) { rules = o.rules ? o.rules(drone, isHeavy(drone, plus)) : ['Read the official rules linked below before flying.']; links.push(...o.links); }
  if (!links.length) { let n = code; try { n = new Intl.DisplayNames(['en'], { type: 'region' }).of(code); } catch {} links.push([`Search official rules for ${n}`, 'https://www.google.com/search?q=' + encodeURIComponent(`${n} civil aviation authority drone rules`)]); }
  if (IMPORT.includes(code)) rules = ['Drones may be banned or confiscated at the border here. Get written permission before you travel.', ...rules];
  links.push(['DJI Fly Safe map', 'https://fly-safe.dji.com/nfz/nfz-query']);
  return { rules, links, importRisk: IMPORT.includes(code) };
}
