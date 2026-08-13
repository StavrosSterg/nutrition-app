# Nutrition — installable web app

Phone app version of `NUTRITION - 5MEALS - GREECE rev1.xlsx`: meal planning, macro
and vitamin tracking, weight logging, and a zero-waste weekly shopping list priced
across four Greek supermarkets.

Plain HTML/CSS/JS — no build step, no dependencies, no server. All data lives in
`localStorage` on the device; nothing is uploaded anywhere.

## Install on a phone

1. Open the published URL in Chrome (Android) or Safari (iOS).
2. Android: menu → **Install app**. iOS: Share → **Add to Home Screen**.
3. It then launches full-screen and works offline.

## Layout

| File | Purpose |
|---|---|
| `index.html` | app shell |
| `app.js` | all logic — state, calculations, views, chart |
| `styles.css` | design tokens (light/dark) and components |
| `data/seed.json` | first-run data exported from the spreadsheet |
| `sw.js` | service worker, caches the shell for offline use |
| `manifest.webmanifest` | install metadata |

## The five tabs

- **Today** — the day plan for today's weekday, tick meals off as you eat them,
  live macros against target, vitamin coverage, quick weigh-in.
- **Week** — assign a day plan to each weekday; weekly average vs target; edit day plans.
- **Meals** — every meal by slot, with a full editor; **Foods** holds the 50
  ingredients with macros, vitamins, and per-store prices.
- **Shop** — the weekly list: packs to order, leftover grams, waste %, real basket
  cost, and a per-store comparison. Tap a row to edit the food, ↗ to open the product page.
- **Body** — weight, body fat and training load drive BMR/TDEE and the macro
  targets; weight chart with a 7-day trend; backup export/import.

## Calculations (ported from the workbook)

- Macros are per 100 g; **vitamins are per gram** — the two use different formulas,
  exactly as the spreadsheet does.
- Protein shown everywhere is **PDCAA-adjusted** (digestible), matching the
  workbook's `PROTEIN` column. Raw label protein is shown in the meal editor.
- BMR = Katch-McArdle `370 + 21.6 × lean mass`; TDEE = BMR × 1.2 / 1.35 / 1.5.
- Macro targets use the *Bigger Leaner Stronger* factors against an equivalent
  bodyweight, identical to `1. FITNESS CALCULATIONS`.
- **Cheapest** picks the lowest unit price (€/g) per ingredient, then charges whole
  packs from that store.
- Items flagged **loose** (per-kg produce) and **pantry staple** (olive oil, coffee,
  honey) are pro-rated instead of pack-rounded.

## Differences from the spreadsheet

- The workbook's shopping list only covered the first block of the ingredient table,
  so it silently **omitted olive oil, honey and coffee**. The app includes them —
  which is why its basket total is higher.
- A day has one slot of each type. The workbook's DAY 1 listed breakfast twice
  (coffee), worth 0.2 kcal; the app counts it once.

## Your personal data is not in this repo

`data/seed.json` ships the food, meal and price data only. Body stats start at a
placeholder 80 kg / 20 % and the weigh-in history is empty, so nothing personal is
published to a public URL.

Your real numbers live in `my-body-data.json` next to this README — **git-ignored,
never committed**. To load them on your phone: put that file somewhere the phone can
reach (email it to yourself, or drop it in OneDrive), then in the app go to
**Body → Import backup** and pick it. Weigh-ins merge by date, so importing twice is
harmless. Or skip it entirely and just type today's weight into the Body tab.

## Backups

Body → **Export backup** writes a full JSON snapshot. Import restores it. Do this
before clearing browser data — that is the only copy.

## Updating

Edit files, bump `CACHE` in `sw.js`, commit and push. Installed copies pick up the
new version on next launch.
