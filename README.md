# BAC Calculator (Texas)

A mobile web app that estimates your blood alcohol content (BAC) from the drinks you log, checks it against Texas driving limits, and offers to call an Uber when you should not drive.

> **Disclaimer:** This app gives an estimate only. Real BAC depends on food, medication, health, and other factors the app cannot measure. Never use it to decide that you are safe to drive. If in doubt, do not drive. If someone shows signs of alcohol poisoning, call 911.

## Features

- **BAC estimate** using the Widmark formula with imperial units (lbs, fl oz).
- **Drink log** with presets (beer, IPA, wine, shot, cocktail, hard seltzer) or custom ABV and amount. Each drink is timestamped.
- **Live gauge** that updates every 30 seconds as alcohol is eliminated. The display is capped at 0.50%.
- **Texas driving guidance** for three driver types:

  | Driver type | Limit | Source |
  | --- | --- | --- |
  | Age 21+ | 0.08% | Tex. Penal Code sec. 49.01, 49.04 |
  | Commercial (CDL) | 0.04% | Tex. Transp. Code sec. 522.081 |
  | Under 21 | Any detectable alcohol | Tex. Alco. Bev. Code sec. 106.041 |

- **Call a Ride** button that opens Uber with your current location as the pickup point once you are near or over your limit.
- **Emergency button** at 0.20% or higher. The app finds the nearest hospital with an emergency room and opens Uber with it set as the drop-off.
- **Input safety:** typing a dash clears a number field, a weight outside 0 to 700 lbs clears the field, and ABV and fl oz are clamped to their valid ranges.

## Install on Android

The whole app is a single file, `index.html`, with no build step. It only needs the internet for the ER lookup and Uber.

1. Put `index.html` on your phone, or host it (for example with GitHub Pages).
2. Open it in **Chrome**.
3. Tap the **three-dot menu**, then **Add to Home screen**.

It opens full screen from your home screen like a native app.

## How the estimate works

For each drink, grams of alcohol are:

```
fl oz x 29.5735 mL/oz x (ABV / 100) x 0.789 g/mL
```

Each drink raises BAC by:

```
grams / (body weight in g x r) x 100
```

where `r` is 0.68 for males and 0.55 for females. BAC then falls by 0.015% per hour. Drinks are processed in time order, and BAC never drops below zero between drinks.

## Known limitations

- The model assumes instant absorption, so BAC right after a drink reads higher than it really is for the first 30 to 90 minutes.
- Location is only sent to Uber (as your pickup point). The ER lookup below runs on the phone. Location is not stored.

## Nearest ER lookup

When BAC reaches 0.20%, the app finds the closest emergency room and sets it as the Uber drop-off.

- The hospital list ships with the app as `er-hospitals.json`. It is loaded from the same server as the app, and the search runs on the phone. Your location is not sent to any map service.
- The list covers hospitals in Texas, New Mexico, Oklahoma, Arkansas, and Louisiana that report an emergency department to Medicare. Children's, psychiatric, cancer, VA, and military hospitals are left out because they may not take every adult walk-in.
- It does not include freestanding ERs, which are not Medicare hospitals.
- Distance is a straight line, not driving distance. Nothing more than 150 miles away is used.
- If the list cannot load, or the lookup takes over 5 seconds after you tap, Uber opens with just your pickup point so you are never stuck waiting.
- Always confirm the destination in Uber, and call 911 for a true emergency.

### Data sources

All sources are U.S. government services. None need an API key.

| Source | Used for |
| --- | --- |
| [CMS Hospital General Information](https://data.cms.gov/provider-data/dataset/xubh-q36u) | Hospital names, addresses, and whether each has emergency services |
| [U.S. Census Bureau Geocoder](https://geocoding.geo.census.gov/) | Turning addresses into map coordinates |
| [USGS National Structures Dataset](https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer) | Coordinates for hospitals the Census geocoder cannot place |

### Updating the hospital list

CMS updates its file every few months. To rebuild the list:

```bash
npm run build:er-list
```

The script prints any hospitals it could not place on the map. They are left out of the list.

CMS data has some errors. For example, it lists Dell Seton Medical Center in Austin (a Level I trauma center) as having no emergency services. Hand-checked fixes live in `scripts/er-overrides.json`, and each one records why it was added.

## Development

Requirements: Node.js LTS.

```bash
npm install
npm run lint
```

- `npm run lint:html` checks the markup with [html-validate](https://html-validate.org/).
- `npm run lint:js` checks the inline script with [ESLint](https://eslint.org/).

GitHub Actions runs the linters and [CodeQL](https://codeql.github.com/) security scanning on every push and pull request to `main`. Dependabot checks npm packages and GitHub Actions for updates weekly.

## License

[GNU General Public License v3.0](LICENSE)
