# First issues to open on GitHub

Each block becomes one issue. Labels in brackets.

---

## Add Indonesian and Malay [good first issue, language]
The two largest Muslim-majority languages are missing. Pork is *babi* / *daging babi*, lard *lemak babi*, alcohol *alkohol* / *arak*, gelatin *gelatin*, wine *anggur* (careful: also means grape). Add the words to `data/rules.json`, the `id`/`ms` explanations, and at least three test cases from real labels.

## Add Urdu and Persian [good first issue, language]
Arabic-script rules exist for pork and alcohol (`خنزير`, `كحول`). Urdu writes pork *سور* and Persian *گوشت خوک*. Add them with tests. Note: Arabic-script rules must not use `\b`.

## Add Portuguese [good first issue, language]
*porco*, *carne de porco*, *toucinho*, *banha*, *presunto* (careful: in Portugal *presunto* is cured ham, in Brazil it is any ham), *gelatina*, *vinho*, *cerveja*, and *vinagre de vinho* as an exception.

## Add Polish, Russian and Bosnian [good first issue, language]
Large Muslim communities live in Bosnia, Russia and Poland (Tatars). Pork: *wieprzowina*, *smalec*; *свинина*, *сало*, *желатин*; *svinjetina*, *mast*. Cyrillic needs rules without `\b`.

## Translate the explanations [good first issue, translation]
Every rule has an `explanation` in English and French only. Add German, Dutch, Turkish, Spanish, Arabic… One language per pull request.

## Handle E422 and E1518 by code [good first issue, additive]
Glycerol is caught by name (`glycerol`, `glycerine`) but not by its code `E422`. Check other additives that can be animal-derived and are listed only by code, with a source for each.

## Dart / Flutter package [help wanted]
Many halal scanners are Flutter apps. Port `js/engine.js` to Dart (a pub.dev package reading the same `rules.json`) and run `tests/cases.json` against it.

## JSON schema for rules.json [good first issue, tooling]
Write `data/rules.schema.json` and validate it in CI, so a broken regex or a missing `explanation` fails the build with a clear message.

## Measure on Open Food Facts [help wanted, data]
A script that runs OpenHalal over a sample of the Open Food Facts dump and reports: share of each verdict per country, the most frequent doubtful words, and products labelled halal that the rules flag as haram (to review by hand: they are either rule bugs or real mislabelling).

## Certifier labels [good first issue, data]
`halal_labels` only knows a few Open Food Facts tags (AVS, Achahada, HFA, HMC…). Add the tags of other certifiers (JAKIM, MUI, IFANCA, HFCE…) after checking they exist on Open Food Facts.

## Per-school options [discussion]
Some ingredients are judged differently by schools and certifiers (carmine, seafood, rennet, alcohol in flavourings). Design an optional `profile` setting that changes their level without changing the default, conservative behaviour.
