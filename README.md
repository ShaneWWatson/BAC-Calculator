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
- **Emergency button** at 0.20% or higher that opens Uber with an emergency room as the destination label.
- **Input safety:** typing a dash clears a number field, a weight outside 0 to 700 lbs clears the field, and ABV and fl oz are clamped to their valid ranges.

## Install on Android

The whole app is a single file, `index.html`, with no build step and no network dependencies.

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
- Uber's link format cannot search for "the nearest ER". The emergency button sets your pickup point and labels the destination, but you must confirm the actual hospital in the Uber app.
- Location is only used to fill in the Uber pickup point. It never leaves your device except in the link sent to Uber.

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
