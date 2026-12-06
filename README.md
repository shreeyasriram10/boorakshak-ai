# BhooRakshak AI

Landslide early-warning and disaster-response dashboard prototype, with a rule-based risk calculator, a Leaflet GIS map and Recharts analytics. Sample data is based on the Nilgiris district.

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=flat-square&logo=vite&logoColor=white)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9-199900?style=flat-square&logo=leaflet&logoColor=white)

**Live demo:** https://boorakshak-ai-cgcf.vercel.app/

## Overview

"BhooRakshak" roughly means *protector of the land*. Monsoon landslides in hill districts like the Nilgiris build up from a few measurable factors: heavy and prolonged rain, saturated soil, steep slopes and thinning vegetation. Control rooms need those signals, the warning they imply, and the resources on the ground in one view.

This repo is a single-page front-end prototype of that control-room view. It's aimed at district disaster-management officers, with a citizen incident-report form included. **All operational data (incidents, camps, rescue teams, weather, trends) is static sample data in `src/data.ts`.** Nothing is fetched from a live feed or backend.

## Features

- **Landslide risk calculator:** enter rainfall intensity and duration, soil moisture, soil type, slope, vegetation cover and temperature to get an 8–99 score, a risk band (Safe / Moderate / High / Extreme) and a recommended action. The score comes from a hand-tuned weighted formula (`computePrediction` in `src/App.tsx`), not a trained ML model. Soil type is collected but not yet used in the formula.
- **Emergency warning preview:** builds an SMS-style alert message from the current risk band and the selected district. Nothing is actually sent.
- **Interactive GIS map:** React-Leaflet on OpenStreetMap tiles, with markers for risk zones, relief camps, hospitals, rescue centres and blocked roads, plus polygon overlays for landslide-prone and flood-alert areas.
- **Operations summary:** incident, rescue-request, evacuation and high-risk-zone counters (sample values).
- **Citizen incident reporting:** form with name, location, incident type and description. Submitting shows a toast and clears the form; reports are not stored or transmitted.
- **Rescue team and relief camp tracking:** status, personnel, capacity and supply tables.
- **Weather and trend charts:** forecast cards, a monthly landslide-vs-rainfall line chart and a district risk bar chart (Recharts).
- **Emergency contacts:** India helplines 112, 108, 100 and 101 (the Call buttons are not wired up yet).

## How it works

```mermaid
flowchart TD
    I[Risk input form] --> P[computePrediction weighted score]
    P --> B[Risk band and recommended action]
    B --> W[Warning message preview]
    B --> T[Toast notification]
    D[(src/data.ts sample data)] --> M[Leaflet map]
    D --> C[Recharts charts]
    D --> O[Stats, teams, camps tables]
```

The scoring formula, simplified:

```
score = 0.35·rain_intensity + 1.8·rain_hours + 0.6·soil_moisture
      + 1.4·slope + (100 − 0.4·vegetation) + 0.25·temperature − 18
clamped to [8, 99];  ≥85 Extreme · ≥65 High · ≥40 Moderate · else Safe
```

## Tech stack

| Purpose | Library |
| --- | --- |
| UI | React 19 + TypeScript |
| Build | Vite 5 |
| Maps | Leaflet, react-leaflet, OpenStreetMap tiles |
| Charts | Recharts |
| Notifications | react-toastify |
| Styling | Plain CSS (`src/styles.css`) |

## Getting started

Requires Node.js 18+.

```bash
git clone https://github.com/shreeyasriram10/boorakshak-ai.git
cd boorakshak-ai
npm install
npm run dev       # http://localhost:5173
npm run build     # tsc type-check + vite build → dist/
npm run preview
```

No environment variables or API keys are needed. The map loads OpenStreetMap tiles over the internet.

## Project structure

```
boorakshak-ai/
├── index.html
├── src/
│   ├── App.tsx        # whole dashboard: risk model, forms, map, charts
│   ├── data.ts        # sample incidents, camps, teams, weather, map points
│   ├── styles.css
│   └── main.tsx
├── vite.config.ts
└── tsconfig.json
```

## Roadmap

- Replace the weighted formula with a model trained on historical landslide inventories and rainfall data, and actually use the soil-type input
- Pull live rainfall and forecast data (e.g. IMD or OpenWeather) instead of static values
- Add a backend to store citizen incident reports and send real SMS/push alerts
- Wire up the hero buttons, map layer toggles and Call buttons
- Split `App.tsx` (about 600 lines) into components, and code-split the 770 kB bundle

## Author

Built by [Shreeya S](https://github.com/shreeyasriram10).

## License

License: not yet specified.
