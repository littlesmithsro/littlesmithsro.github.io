# Počítajko — dizajn (2026-12-21)

## Zámer

Hravá matematika pre 5-ročnú dcéru na tablet: zadarmo, bez reklám, bez účtov, bez platených appiek, funkčná offline. Dieťa má robiť ďalšie a ďalšie príklady, lebo to je hra s odmenami — nie test.

## Ciele

- 5-ročné dieťa zvládne všetko bez čítania: veľké obrázky, veľké tlačidlá, zvuk, čítanie zadania nahlas po slovensky.
- Plynulé rozloženie na tablete na výšku (768×1024) aj na šírku (1024×768), ovládateľné prstom, žiadne hover závislosti.
- Motivácia v krátkych cykloch (okamžitá spätná väzba) aj dlhých (12 úrovní, zbierka 12 samolepiek, denný streak).
- Postup sa nesmie stratiť (localStorage) a appka musí ísť nainštalovať a spustiť bez siete (PWA).
- Žiadne externé závislosti ani CDN — všetko statické, nasadené na GitHub Pages.

## Non-goals

- Žiadne účty, cloud sync, rodičovský dashboard mimo localStorage, reklamy, analytics, multiplayer.
- Žiadne písanie odpovedí klávesnicou, časomery ani tresty za chyby.
- Žiadne iné jazyky (zatiaľ len slovenčina).

## Anti-goals (čo by bol neúspech)

- Dieťa nepochopí, čo má urobiť, alebo musí niečo čítať.
- Appka bude frustrovať (tvrdé chyby, časový tlak, príliš ťažké príklady po skoku úrovne).
- Niečo sa dá ľahko pokaziť dotykom (malé terče, prekryté tlačidlá, scrollovanie).
- Odmeny budú nezrozumiteľné alebo ich bude príliš veľa naraz.

## Prístupy

1. **Statická PWA s vanilla JS (zvolené).** Jeden `index.html`, CSS, dva ES moduly, service worker. Žiadny build, žiadne závislosti → deploy na GitHub Pages je `git push`, offline je prirodzené, dá sa čítať a upravovať o roky neskôr.
2. React/Vite SPA — pohodlnejšie komponenty, ale build toolchain, závislosti a väčšia údržba bez prínosu pre jednu obrazovku hry.
3. Hotová platforma / app store / generátor — rýchle, ale platené alebo s reklamami, bez kontroly nad obsahom a v slovenčine.

Rozhodnutie: (1), lebo spĺňa „zadarmo, offline, na tablet, bez údržby" najpriamejšie.

## Hra

**Príklad** = objekt `{type, prompt, speak, equation, visual, answer, choices}` z `js/logic.js`:
- `count` — „Koľko ich je?" + N predmetov (emoji), odpovede čísla.
- `add` / `sub` / `doubles` — rovnica + vizuálne skupiny (pridané predmety / vyblednuté odobraté predmety).
- `missing` — `a + ? = c`, vizuál: `c` predmetov, `a` plných a `?` duchov.
- `compare` — „Ktoré číslo je väčšie/menšie?" + dve čísla.
- `tenadd` / `tensub` — do 20 bez prechodu cez desiatku, desaťrámček + zvyšok.

**Úrovne:** 12, každá 10 hviezd; `levelFromStars = min(12, floor(stars/10)+1)`. Úroveň určuje typy príkladov (tabuľka v `logic.js`). Od úrovne 8 sa 15 % príkladov vracia k starším typom (review).

**Kolo:** 10 príkladov. Prvý pokus správne = ⭐ (max 10 za kolo). Po dvoch chybách sa správna odpoveď zvýrazní (pulzujúco zelená) — dieťa ju musí ešte ťuknúť, hviezdu nedostane. Séria (combo) sa počíta z prvých pokusov: 3 → `🔥 Séria 3!`, 5 → `🌟 Séria 5!`, 7+ → `🚀 Si raketa!`.

**Odmeny:** každá úroveň odomkne jednu samolepku (12 zvieratiek: 🐣🐰🐱🐶🐼🦊🐨🦁🐸🦄🐙🦉). Kolo končí summary obrazovkou: `+N ⭐`, pri postupe „Nová úroveň! 🎉" + karta novej samolepky s konfetami a fanfárou, inak pochvala + maskot. Domov ukazuje hviezdy, úroveň, progress, streak `🔥 N dní`, zbierku `N/12`.

**Kamarát:** 🦄/🐰/🐱/🐼 — vyberá sa pri prvom spustení, dá sa zmeniť ťuknutím naň na domove; v kvíze je malý pri bubline a reaguje na odpovede (happy jump / sad shake).

**Rodičovská zóna:** skrytá za ⚙️ + otázka `7 × 8 = 56`; štatistiky a dvojklikový reset (drží kamaráta a zvuk).

## UI rozhodnutia

- **Tablet-first:** `clamp()` + `vmin`; primárne 768×1024 a 1024×768. Landscape kvíz: 2-stĺpcový grid (vľavo karta s príkladom, vpravo 2×2 veľké odpovede). Portrait: karta hore, odpovede dole.
- **Dotyk:** všetky tlačidlá ≥ 44 px (reálne 50–150 px), `touch-action: manipulation`, bez hover efektov, `user-select: none` okrem rodičovského inputu.
- **Vizuál:** pastelový gradient (sky → sunny), biele karty s mäkkým tieňom, 3D „stlačiteľné" tlačidlá, systémový zaoblený font (`ui-rounded`), systémové emoji ako ilustrácie. Žiadne sťahované obrázky/fonty.
- **Spätná väzba:** zelený check + odlet hviezdy do počítadla + konfety + chime; chyba = jemné zatrasenie, červené zosvetlenie, povzbudenie („Skús ešte raz!"), tlačidlo sa vypne.
- **Zvuk:** Web Audio syntéza (žiadne súbory) — tap, correct, wrong, star, levelUp. Prepínač 🔊 na domove. Reč: `speechSynthesis` `sk-SK`, auto na otázku + tlačidlo „Prečítať nahlas"; pri odpovedi sa reč preruší.
- **Pristupnosť:** `aria-label` na ikonových tlačidlá, `role=status` toast, `aria-hidden` na neaktívne obrazovky, `prefers-reduced-motion` vypne animácie aj konfety.

## Dáta

`localStorage['pocitajko.state.v1']`:
```json
{ "version": 1, "buddy": "unicorn", "stars": 18, "totalAnswered": 20, "totalCorrect": 18,
  "bestCombo": 8, "roundsPlayed": 2, "dayStreak": 1, "lastPlayedDate": "2026-12-21", "soundOn": true }
```
Pri načítaní `sanitizeState` (validuje buddy, čísla, dátum, `totalCorrect ≤ totalAnswered`). Žiadne iné dáta sa neukladajú.

## Čo zostáva na builderovi

- Testy: `node --test tests/logic.test.mjs` a `node tests/ui.e2e.mjs` (E2E si sám spustí server aj Chrome; screenshoty do `SHOT_DIR`).
- Deploy: `littlesmithsro/littlesmithsro.github.io`, `main` / root, `.nojekyll`, Pages zapnuté cez API.
- Voliteľné neskôr: presunúť konfety pod obsah pri odmenách, pridať rodičovské nastavenie rozsahu, ďalšie jazyky.
