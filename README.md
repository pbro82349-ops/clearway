# ClearWay

## Live demo (GitHub Pages)

A static copy of ClearWay runs on GitHub Pages with no API key. Because Pages can't run server code, the demo
answers the app's `/api` requests in the browser (`lib/demoApi.ts`) using free OpenStreetMap services:

- Routing: routing.openstreetmap.de. Detours around hazards go through waypoints beside each hazard.
- Address search: photon.komoot.io
- Weather and alerts: Open-Meteo and the National Weather Service, same as the full app
- Hazard reports are saved in your own browser, so other visitors won't see them
- Wheelchair routes use walking paths. The full app uses a real wheelchair profile that skips stairs.

Every push to `main` rebuilds the demo (`.github/workflows/pages.yml`). To build it yourself: `npm run build:demo`, and the site lands in `out/`.


Winter routes for drivers, walkers and wheelchair users. Built for Hackstead: Winterfest (theme: Winter Emergency Services).

When it snows, the fastest route isn't always the safe one. Bridges ice over first, sidewalks go unshoveled, and plows bury the curb ramps wheelchair users depend on. ClearWay finds a route around those hazards for the way you're actually traveling.

## Features

- **Three travel modes.** Drive, walk or wheelchair. Each mode only avoids the hazards that matter to it: an unplowed road matters to a driver, a buried curb ramp matters to a wheelchair user.
- **Community hazard reports.** Drop a pin for an icy patch, unplowed road, unshoveled sidewalk, blocked curb ramp, stuck vehicle or downed power line, with an optional note and photo. Others can tap "Still there" or "It's cleared". Reports expire on their own, because winter hazards don't last.
- **Routes that go around hazards.** ClearWay compares the quickest route with a safer one, shows both on the map, and says how many hazards it avoided and how much time that adds.
- **Black-ice risk from live weather.** Temperature, dew point, recent rain or snow, snow on the ground, refreezing and time of day add up to a Low / Moderate / High / Severe score, with plain-language reasons.
- **Bridges freeze first.** When ice risk is up, every bridge in the city glows on the map, and bridge stretches on your route are highlighted.
- **Live National Weather Service alerts** for the area you're looking at.
- **3D winter map** with snow-covered styling, 3D buildings and snowfall when it's snowing.
- **Storm demo mode.** One switch simulates a winter storm (clearly labeled) so the app can be shown on a clear day: weather, an alert, and hazards placed on your route.

## Run it locally

1. Install [Node.js](https://nodejs.org) 18.18 or newer.
2. Get a free OpenRouteService key: https://openrouteservice.org/dev/#/signup
3. In this folder:

   ```bash
   npm install
   cp .env.example .env.local   # then paste your key after ORS_API_KEY=
   npm run dev
   ```

4. Open http://localhost:3000

Hazard reports are kept in memory while you test locally. To share them between everyone using the live site, add a free Upstash Redis database and put its REST URL and token in `.env.local` (or in Vercel's environment variables).

## Deploy

1. Push this folder to a public GitHub repo.
2. Import the repo at https://vercel.com/new.
3. Add `ORS_API_KEY` under Environment Variables. Optionally add Upstash Redis from Vercel's Marketplace; ClearWay reads its `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically.
4. Deploy.

## Built with

- [Next.js](https://nextjs.org) and React (TypeScript)
- [MapLibre GL JS](https://maplibre.org) with [OpenFreeMap](https://openfreemap.org) vector tiles (OpenStreetMap data)
- [OpenRouteService](https://openrouteservice.org): routing for driving, walking and wheelchair, plus address search
- [Open-Meteo](https://open-meteo.com): live weather, no key needed
- [National Weather Service API](https://www.weather.gov/documentation/services-web-api): active alerts
- [Upstash Redis](https://upstash.com) (optional): shared hazard reports

API keys stay on the server. The browser only talks to ClearWay's own `/api/*` routes.

## How the safe route works

1. Get the quickest route for the chosen mode.
2. Find reported hazards for that mode within each hazard's radius of the route (an icy patch keeps routes 35 m away, a downed line 60 m).
3. If any are on it, ask for a new route with those areas marked "avoid", and show both routes.
4. Hazards right at your start or destination can't be avoided, so they're listed as warnings.

## Project layout

```
app/page.tsx                 main screen: state, routing logic, storm demo
app/api/route                directions (OpenRouteService)
app/api/geocode              address search and reverse lookup
app/api/conditions           weather, alerts and black-ice score
app/api/reports              hazard reports: list, create, confirm, clear, photo
components/WinterMap.tsx     3D map, winter styling, routes, bridges, pins
components/RouteCard.tsx     route summary, hazards avoided, bridges, directions
components/ConditionsCard.tsx weather, alerts, ice risk meter
components/ReportSheet.tsx   report form with photo
components/Snowfall.tsx      snowfall effect
lib/ice.ts                   black-ice risk model
lib/hazards.ts               hazard types, radii, which modes they affect
lib/geo.ts                   distance and route geometry helpers
lib/sim.ts                   storm demo data
lib/store.ts                 report storage (Upstash Redis or memory)
```
