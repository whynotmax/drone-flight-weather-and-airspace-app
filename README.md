# Drone Check
Phone web app for DJI drones (pick yours from the list; specs in `drones.js`): weather verdict, best times, airspace map and local rules for wherever you are.

Run locally: `npm start`, open http://localhost:8080. Test: `npm test`.
Host it on any static https host (e.g. GitHub Pages); there is no build step. Location needs https.

| Data | Source | Key |
|---|---|---|
| Weather, place search | Open-Meteo (non-commercial use) | no |
| Backup weather (no gusts outside the Nordics) | MET Norway (CC BY 4.0) | no |
| Kp index | NOAA SWPC | no |
| Airports, helipads, military, prisons, parks, country | OpenStreetMap via Overpass | no |
| Airports and borders, worldwide | OurAirports and Natural Earth (public domain), in `data/` | no |
| Official zones, checked live | Germany DIPUL, Spain ENAIRE, France DGAC/IGN, Switzerland FOCA | no |
| Official zones, downloaded to the device daily | Sweden LFV (CC BY 4.0), Denmark Trafikstyrelsen (personal use only; do not republish) | no |
| Official zones, file added by the user (ED-269) | Italy D-Flight, Portugal ANAC | no |
| US airspace | FAA ArcGIS services | no |
| Controlled airspace elsewhere | OpenAIP | free key, entered in Settings |

Limits live in `logic.js`; rules and official links in `countries.js`. This is a planning aid, not permission to fly.

## Countries
Ready at start: Germany, Spain, Portugal, Italy, Denmark, Sweden, South Africa (`STARTERS` in `packs.js`). Any other country is offered as a one-tap download when you search for it, and is saved on the device.
