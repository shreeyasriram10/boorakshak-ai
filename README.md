# BhooRakshak AI

Landslide early-warning dashboard for India's hill districts. It turns live rainfall, soil and slope data into an explainable risk score, on a map and on a 3D model of the real Nilgiris terrain.

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=flat-square&logo=vite&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9-199900?style=flat-square&logo=leaflet&logoColor=white)

**Live demo:** https://boorakshak-ai-cgcf.vercel.app/

## Overview

"BhooRakshak" roughly means *protector of the land*. Monsoon landslides build up from a few measurable factors: heavy and prolonged rain, wet soil, steep slopes and thin vegetation. This app reads those signals for 14 hill towns, scores the risk, explains the score and helps a team follow up.

> **This is a student project and a decision-support tool, not an official warning service.** Follow IMD, GSI and your district administration. In an emergency in India, call **112**.

## Features

- **Overview:** live risk over a 3D terrain backdrop, a daily brief, a 72-hour outlook and widgets you can rearrange or hide.
- **Risk map:** street, satellite and terrain layers, a risk surface for the Nilgiris, earthquakes, satellite rain, place search and a time slider from 7 days back to 3 days ahead.
- **Terrain twin:** real elevation in 3D, coloured by risk, height or slope, with a playable timeline.
- **Guardian control:** incident queue with explained priorities, team assignment, escalation, a timeline and a named approval step before any response.
- **Insights:** unusual rain, soil, risk, forecast and earthquake readings, each with the reason it was flagged.
- **Analytics:** date ranges, hourly to weekly grouping, station comparison, five years of monthly rain, PDF and CSV downloads.
- **Risk lab:** change the conditions and see each factor move the score. Draft a warning message and share it yourself.
- **Assistant:** answers questions from the loaded readings, by text or voice. It is rule-based, not a language model.
- **Stations, Response, System:** add places, correct site details, keep team and camp registers, check service health and read the activity log.

## Where the data comes from

| Data | Source | Key needed |
| --- | --- | --- |
| Rain, temperature, soil water, 5-day forecast | [Open-Meteo](https://open-meteo.com/) | No |
| Five-year daily rain | Open-Meteo archive (ERA5-based) | No |
| Station slope | Copernicus 90 m elevation, through Open-Meteo | No |
| 3D terrain | AWS open terrain tiles | No |
| Earthquakes | [USGS](https://earthquake.usgs.gov/) | No |
| Satellite rain layer | NASA GPM IMERG, through GIBS | No |

Stations are **weather-model points, not physical sensors**. Soil type and vegetation start as assumptions until someone corrects them. The rescue teams, relief camps and map facilities from the first prototype are labelled "Sample".

There is no backend. Incidents, settings and logs are saved in the browser (`localStorage`) and are not shared between devices or people. There are no user accounts, so approvals record a typed name, not a verified identity.

## How the score works

The score runs from 0 to 99 and is the sum of these parts:

| Factor | Most points |
| --- | --- |
| Rain, compared with the Caine (1980) threshold `I = 14.82 · D^-0.39` over windows of 1 to 72 h | 46 |
| Slope | 24 |
| Soil wetness | 20 |
| Soil type | 7 |
| Thin vegetation | 6 |
| Slow drying in cool air | 3 |

The factors other than rain count for 55% in dry weather and reach full weight once rain passes half the Caine threshold. Slopes under 15° scale everything down, because flat ground does not slide. Bands: Low below 40, Moderate from 40, High from 65, Extreme from 85. The weights are set by hand and have **not been validated against a landslide inventory**.

## Tech stack

React 19, TypeScript, Vite 5, Three.js, Leaflet with react-leaflet, Recharts, jsPDF, react-toastify, lucide-react, Vitest. Styling is plain CSS.

## Getting started

Requires Node.js 20 or later.

```bash
git clone https://github.com/shreeyasriram10/boorakshak-ai.git
cd boorakshak-ai
npm install
npm run dev       # http://localhost:5173
npm test          # risk model and assessment tests
npm run build     # type-check and build to dist/
```

No environment variables or API keys are needed. Open-Meteo's free service is for non-commercial use and has a daily limit.

## Project structure

```
src/
├── App.tsx          # shell, navigation, refresh and alerts
├── data.ts          # stations and labelled sample records
├── lib/             # risk model, data feeds, store, assistant, reports, terrain
├── components/      # 3D terrain, charts, assistant, overlays, shared UI
├── pages/           # one file per page
└── styles.css
```

## Roadmap

- Validate the weights against a landslide inventory, then consider a trained model
- Add a database and sign-in so teams can share incidents and approvals can be verified
- Send SMS or email through a provider, with delivery receipts
- Connect real rain gauges and soil sensors

## Author

Built by [Shreeya S](https://github.com/shreeyasriram10), with AI assistance.

## License

License: [MIT](LICENSE).
