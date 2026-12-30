# NYC transit tracker

A phone-first live map of New York subway trains, buses, the LIRR and Metro-North.

- `index.html` and the files beside it are the website. GitHub Pages serves them as is; there is no build step.
- `worker/` is a small relay for buses only. It runs on Cloudflare Workers and holds the MTA Bus Time key.
- `tools/build_data.py` rebuilds `data.json` (lines, stations, stop order) from the MTA's schedule files.

## Put the site online

1. Push this folder to a GitHub repository.
2. In Settings > Pages, choose "Deploy from a branch", then your main branch and `/ (root)`.
3. Open the address it shows on your phone, allow location, and use Share > Add to Home Screen.

Trains work at this point. The site is public to anyone who has the address. It holds no key. Your location stays on your phone
unless buses are on: then it goes, rounded to about 10 metres, through your relay to the MTA to find nearby stops.

## Turn on buses

Never put the bus key in this repository.

1. In Cloudflare, create a Worker named `nyc-bus` and paste in `worker/index.js` (or run `npx wrangler deploy` inside `worker/`).
2. In the Worker's settings, add a secret named `MTA_BUS_KEY` with your key (or run `npx wrangler secret put MTA_BUS_KEY`).
3. Put the Worker's address in `config.js` and push.

## Refresh the schedule data

The MTA changes its schedules a few times a year. Unzip these into folders named `sub`, `li` and `mn`, then run
`python3 tools/build_data.py <folder> data.json`:
`gtfs_subway.zip`, `gtfslirr.zip` and `gtfsmnr.zip` from `https://rrgtfsfeeds.s3.amazonaws.com/`.

## How train positions work

Subway trains do not report GPS. The map places each one between stations from the MTA's predicted arrival times.
LIRR, Metro-North and buses report their own GPS positions.

Map data © OpenStreetMap contributors, served by OpenFreeMap. Transit data from the MTA. Not affiliated with the MTA.
