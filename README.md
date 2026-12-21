# Počítajko 🧮

Hravá matematika pre predškolákov (5 rokov) — statická PWA bez závislostí, ktorá funguje na tablete na dotyk a aj offline.

**Live:** https://littlesmithsro.github.io/

## Čo to vie

- **12 úrovní** (každých 10 hviezd nová úroveň):
  1. Prvé kroky — počítanie do 10
  2. Počítadlo — počítanie do 20 (od 5 do 20 predmetov)
  3. Sčítanie do 6
  4. Sčítanie do 10
  5. Odčítanie do 6
  6. Odčítanie do 10
  7. Zmätok čísel — sčítanie aj odčítanie do 10
  8. Chýbajúce číslo — `2 + ? = 5`
  9. Dvojčatá a porovnania — `3 + 3`, „Ktoré číslo je väčšie/menšie?“
  10. Do dvadsať — `10 + 4`, `14 − 2` s desaťrámčekom
  11. Majster do 20 — chýbajúce číslo do 20
  12. Hviezdny majster — mix všetkého
- **Kolo = 10 príkladov a každý je iný.** Kolo sa skladá bez opakovania (iná rovnica / iné číslo / iné porovnanie), aj objekty sú v rámci kola rôzne. Správna odpoveď na prvý pokus = ⭐. Pri dvoch chybách appka správnu odpoveď zvýrazní, predmety postupne rozsvieti a nahlas ich spočíta (bez hviezdy, bez trestu). Zle zodpovedaný typ sa o 3 otázky vráti ako podobný príklad (retry nahradí plánovaný slot a tiež sa neopakuje; retry sa už ďalej neopakuje).
- **Hlas:** zadanie sa číta nahlas (sk `speechSynthesis`), pochvala aj povzbudenie sú hlasové, pri dvoch chybách odznie počítanie a správna odpoveď, po level-upe nahlas zaznie nová samolepka. Po 6,5 s bez odpovede príde jemná výzva „Vyber správne číslo." a tlačidlá poskočia.
- **Odmeny:** hviezdy, úroveň, séria (`🔥 Séria 3!`), denný streak, **zbierka 12 zvieratiek** (jedno za každú úroveň), kamarát (🦄 🐰 🐱 🐼), ktorý reaguje a povzbudzuje, konfety a zvuky.
- **Pre 5-ročnú:** všetko vizuálne (predmety na počítanie, rovnice, desaťrámček), žiadne písanie; odpovede sú 4 veľké farebné tlačidlá (alebo 2 pri porovnávaní), v landscape sú príklad a odpovede vedľa seba. Zadanie sa dá prečítať nahlas (slovenský `speechSynthesis`) a prehrať tlačidlom 🔊.
- **Rodičovská zóna** (⚙️ vpravo hore): brána otázkou `7 × 8`, štatistiky (hviezdy, úroveň, počet príkladov, úspešnosť na prvý pokus, najdlhšia séria, kolá, dni v rade, zbierka), **úspešnosť podľa typu príkladu** (počítanie / + / − / chýbajúce číslo / porovnávanie / dvojčatá), dvojklikový reset.
- **Odolnosť na tablet:** odchod 🏠 uprostred kola sa najprv spýta („Pokračovať / 🚪 Ukončiť", aj hlasom), `Screen Wake Lock` drží display zapnutý počas hry, PWA install tlačidlo (Chrome/Android) + tip „Zdieľať → Pridať na plochu" pre iPad.
- **PWA:** `manifest.webmanifest`, ikony, `sw.js` (network-first s cache fallbackom — offline), `localStorage` (kľúč `pocitajko.state.v1`). Levely a štruktúra state sa nemenia, takže uložený progres (hviezdy, úroveň, zbierka, štatistiky) zostáva zachovaný.

## Štruktúra

```
index.html            obrazovky (buddy picker, domov, kvíz, koniec kola, zbierka, rodič)
styles.css            tablet-first štýly (portrait + landscape 1024×768)
js/logic.js           čistá logika: generovanie príkladov, úrovne, odmeny, state (bez DOM)
js/app.js             UI: obrazovky, zvuky (Web Audio), reč, konfety, ukladanie
sw.js                 service worker
manifest.webmanifest  PWA manifest
icons/                vygenerované ikony (scripts/make_icons.py)
tests/logic.test.mjs  unit testy logiky (node --test)
tests/ui.e2e.mjs      E2E v headless Chrome cez CDP (reálne kliky, layout, persistence)
docs/superpowers/specs/  dizajnový dokument
```

## Vývoj a testy

```bash
# lokálny server
python3 -m http.server 8788

# unit testy (generovanie príkladov, úrovne, state)
npm test

# E2E (spustí si vlastný server aj headless Chrome; screenshoty do SHOT_DIR)
node tests/ui.e2e.mjs
# voliteľne: CHROME_PATH=... SHOT_DIR=... node tests/ui.e2e.mjs

# regenerácia ikon (potrebuje Pillow + Arial Rounded Bold)
python3 scripts/make_icons.py
```

## Deploy

GitHub Pages user site — repo `littlesmithsro/littlesmithsro.github.io`, branch `main`, root `/`, bez Jekyllu (`.nojekyll`). Po pushi stačí `git push` na `main` a Pages sa prestavia samy.

## Známe drobnosti

- `speechSynthesis` a `Screen Wake Lock` sú best-effort: na zariadení bez slovenského hlasu prečíta zadanie default hlasom alebo potichu; wake lock sa ticho preskočí, ak ho prehliadač nepodporuje.
- Konfety sú v `#confetti` s `z-index: 0` (nad pozadím, pod UI) — neprekrývajú text ani odmenu.
