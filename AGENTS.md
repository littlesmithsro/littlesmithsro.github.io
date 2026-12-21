# AGENTS.md — Počítajko

Statická PWA (HTML + CSS + vanilla ES modules), bez buildu a bez závislostí. Hosting: GitHub Pages user site `littlesmithsro/littlesmithsro.github.io` (branch `main`, root, `.nojekyll`).

## Príkazy

```bash
npm test                      # unit testy logiky (node --test tests/logic.test.mjs)
node tests/ui.e2e.mjs         # E2E: headless Chrome + reálne kliky + layout checks + screenshoty
python3 -m http.server 8788   # lokálny server (moduly potrebujú http)
python3 scripts/make_icons.py # regenerácia PNG ikon
```

Pred každým commitom: `npm test` aj `node tests/ui.e2e.mjs` musia prejsť.

## Architektúra

- `js/logic.js` — čistá logika bez DOM (generovanie príkladov `makeQuestion` / `makeRound`, `levelInfo`, `applyResult`, `registerPlayDay`, `sanitizeState`). Všetko, čo sa dá otestovať unit testom, patrí sem.
- `js/app.js` — UI vrstva: obrazovky (`showScreen`), eventy, Web Audio (`sound`), `speechSynthesis`, konfety, `localStorage`.
- `index.html` — všetky obrazovky ako `<section class="screen">`; aktívna má class `active` a `body.dataset.screen`.
- `styles.css` — `clamp()` + `vmin`/`vh`; tablet portrait 768×1024 a landscape 1024×768 sú primárne cieľové veľkosti. Landscape kvíz je 2-stĺpcový grid (`.quiz-main`).
- `sw.js` — network-first + cache fallback; pri zmene shell súborov zvýš `CACHE` verziu (`pocitajko-v1` → `v2`).
- `tests/ui.e2e.mjs` — ovláda appku cez CDP; odpoveď na príklad odvodzuje z DOM (rovnica / počet `.obj` / porovnanie), takže testuje to, čo dieťa naozaj vidí.

## Pravidlá

- Nikdy nenačítavať externé CDN/fonty/obrázky — appka musí byť offline-first, všetko inline/systémové.
- Slovenské texty (aj komentáre v UI), technické názvy po anglicky. Emoji ako ilustrácie (systémové), žiadne binárne assety okrem ikon.
- Odpovede sú vždy veľké dotykové tlačidlá (min. 44 px, reálne 80+ px); žiadne hover-only interakcie, žiadne písanie pre dieťa.
- Hviezdu dáva iba prvý pokus (`applyResult(state, firstTry)`); po dvoch chybách zvýrazni správnu odpoveď, nepotrestaj.
- `--i` pri `.obj` určuje stagger animácie (18 ms/krok); drž ho malé (max ~30), inak predmety ostanú dlho neviditeľné.
- State sa vždy normalizuje cez `sanitizeState` pri načítaní; nové polia pridávaj aj do `defaultState` aj do `sanitizeState` aj do testov.
- Zmeny v logike = nový unit test; zmeny v UI = prejsť `node tests/ui.e2e.mjs`.

## Ask first / Never

- Ask first: zmena levelov/odmien (ovplyvní to, čo dieťa zažíva), zmena rodičovskej brány, zmena deploy konfigurácie.
- Never: necommitovať `localStorage` dáta, screenshoty, `node_modules`; nemeniť `STORAGE_KEY` bez migrácie (prišlo by sa o postup dieťaťa).
