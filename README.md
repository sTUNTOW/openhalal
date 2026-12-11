# OpenHalal

**Explainable halal screening of food ingredient lists, in 8 languages.**

Give it an ingredient list or a barcode. It finds pork, alcohol and doubtful additives, and says *why*, word by word.
It never calls a product â€œhalalâ€ unless the product carries a halal certification.

```text
$ openhalal "Zucker, Glukosesirup, Schweinegelatine, Rum-Aroma"
HARAM
  - [haram] schweinegelatine: Pork gelatin.
  - [doubtful] rum flavouring: Alcohol flavouring: may contain alcohol.
```

**[Try it in your browser â†’](https://sTUNTOW.github.io/openhalal/)**

## Why

About two billion people check labels for pork, alcohol and animal additives. Most apps that do it are closed and give a verdict without a reason; their store reviews are full of users who found gelatin or wine in a product the app called halal.

OpenHalal is the opposite:

- **Open rules.** Every rule is one line of [`data/rules.json`](data/rules.json). Anyone can read it, question it, or improve it.
- **Explained.** Every verdict lists the exact words found and the reason.
- **Honest.** Five verdicts, never more confident than the label allows:

| Verdict | Meaning |
|---|---|
| `haram` | A forbidden ingredient is on the list (pork, pork gelatin, wine, beerâ€¦). Shown even when the pack has a halal logo. |
| `doubtful` | Something of unstated origin: gelatin, E471, rennet, carmine, meat without certificationâ€¦ |
| `no_forbidden` | Nothing forbidden or doubtful was found. **Not** the same as halal. |
| `halal_certified` | The product carries a halal certification label and nothing forbidden was found. |
| `unknown` | No ingredient list. |

- **Multilingual.** English, French, German, Dutch, Turkish, Spanish, Italian and Arabic. Wine vinegar, alcohol-free, sugar alcohols, cocoa butter, fish gelatin and porcini mushrooms are handled as the false alarms they are.
- **Same answer everywhere.** Python and JavaScript read the same rules and pass the same [test cases](tests/cases.json).

## Install

```bash
pip install openhalal        # Python 3.10+
npm install openhalal        # Node 18+ and browsers
```

## Use

**Python**

```python
from openhalal import check

r = check("sucre, gÃ©latine de porc, arÃ´me naturel de rhum")
r.verdict                 # 'haram'
[x.found for x in r.reasons]   # ['gelatine de porc', 'rhum flavouring']
r.reasons[0].text("fr")   # 'GÃ©latine de porc.'
```

**JavaScript**

```js
const { check } = require('openhalal');

check('water, red wine vinegar, sugar').verdict;   // 'no_forbidden'
check('chicken breast, salt', { labels: ['en:halal'] }).verdict;   // 'halal_certified'
```

**With [Open Food Facts](https://world.openfoodfacts.org)** (3 million products, open data)

```bash
openhalal --barcode 3103220009208
```

```python
check(p["ingredients_text"], labels=p["labels_tags"], additives=p["additives_tags"], tags=p["ingredients_tags"])
```

Passing the Open Food Facts `ingredients_tags` lets OpenHalal understand lists written in languages it does not know yet.

## How it works

1. The text is lower-cased and stripped of accents (`gÃ©latine` â†’ `gelatine`, `domuz yaÄŸÄ±` â†’ `domuz yagi`).
2. Known false alarms are removed (wine vinegar, alcohol-free, cocoa butterâ€¦).
3. Each rule of `rules.json` is matched. A haram mention overrides the same doubtful one (`pork gelatin` is reported once).
4. The verdict follows the table above.

That is all. No AI, no network call, no tracking: a few kilobytes of rules you can audit in ten minutes.

## Contribute

The project lives on its contributors: people who know a language, an additive, a certifier or a school of jurisprudence better than we do. Most contributions are **one line in `rules.json` plus one test case**, no code needed.

Read [CONTRIBUTING.md](CONTRIBUTING.md), then pick an issue labelled **good first issue**.

## Used by

- [Scanner Halal](https://play.google.com/store/apps/details?id=com.stwgaro.autoadmin), Android barcode scanner (the engine OpenHalal was extracted from).

Using it? Open a pull request to add your project here.

## Disclaimer

OpenHalal is a screening aid, not a fatwa. Rulings differ between scholars and certifiers, and ingredient lists can be incomplete. When in doubt, ask the manufacturer or a certification body.

## Licence

Code and rules: MIT. Product data fetched from Open Food Facts is under the ODbL.
