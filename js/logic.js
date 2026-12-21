// Počítajko — pure game logic (no DOM). Shared by the browser app and Node tests.

export const STORAGE_KEY = 'pocitajko.state.v1';
export const ROUND_LENGTH = 10;
export const STARS_PER_LEVEL = 10;
export const MAX_LEVEL = 12;

export const BUDDIES = [
  { id: 'unicorn', emoji: '🦄', name: 'Jednorožec' },
  { id: 'bunny', emoji: '🐰', name: 'Zajačik' },
  { id: 'cat', emoji: '🐱', name: 'Mačiatko' },
  { id: 'panda', emoji: '🐼', name: 'Panda' },
];

export const STICKERS = [
  { id: 'chick', emoji: '🐣', name: 'Kuriatko' },
  { id: 'bunny', emoji: '🐰', name: 'Zajačik' },
  { id: 'kitten', emoji: '🐱', name: 'Mačiatko' },
  { id: 'puppy', emoji: '🐶', name: 'Šteniatko' },
  { id: 'panda', emoji: '🐼', name: 'Panda' },
  { id: 'fox', emoji: '🦊', name: 'Líštička' },
  { id: 'koala', emoji: '🐨', name: 'Koala' },
  { id: 'lion', emoji: '🦁', name: 'Levík' },
  { id: 'frog', emoji: '🐸', name: 'Žabka' },
  { id: 'unicorn', emoji: '🦄', name: 'Jednorožec' },
  { id: 'octopus', emoji: '🐙', name: 'Chobotnička' },
  { id: 'owl', emoji: '🦉', name: 'Sovička' },
];

// Level N is reached at (N - 1) * STARS_PER_LEVEL stars. Sticker N unlocks with level N.
// Level numbers, thresholds and STATE schema are stable — saved progress (localStorage
// `pocitajko.state.v1`) from older versions keeps working without migration.
export const LEVELS = [
  { level: 1, name: 'Prvé kroky', gen: 'count10' },
  { level: 2, name: 'Počítadlo', gen: 'count20' },
  { level: 3, name: 'Sčítanie do 6', gen: 'add6' },
  { level: 4, name: 'Sčítanie do 10', gen: 'add10' },
  { level: 5, name: 'Odčítanie do 6', gen: 'sub6' },
  { level: 6, name: 'Odčítanie do 10', gen: 'sub10' },
  { level: 7, name: 'Zmätok čísel', gen: 'mix10' },
  { level: 8, name: 'Chýbajúce číslo', gen: 'missing10' },
  { level: 9, name: 'Dvojčatá a porovnania', gen: 'doublesCompare' },
  { level: 10, name: 'Do dvadsať', gen: 'addsub20' },
  { level: 11, name: 'Majster do 20', gen: 'missing20' },
  { level: 12, name: 'Hviezdny majster', gen: 'master' },
];

export const PRAISE = ['Výborne!', 'Super!', 'Skvelé!', 'Perfektne!', 'Bravó!', 'To je ono!', 'Paráda!'];
export const ENCOURAGE = ['Skús ešte raz!', 'Ešte raz, to dáš!', 'Nevadí, skús znova!'];
export const CHEERS = ['Zvládneš to!', 'Poďme!', 'Sústred sa!', 'Ideš!', 'To dáš!'];
export const OBJECTS = ['🍓', '🍎', '⭐', '🐞', '🐟', '🦋', '🌸', '🚗', '⚽', '🍪', '🎈', '🐥'];

export const TYPES = ['count', 'add', 'sub', 'missing', 'compare', 'doubles'];

// Slovak number words for spoken counting ("jeden, dva, tri…").
export const NUMBER_WORDS = [
  'nula', 'jeden', 'dva', 'tri', 'štyri', 'päť', 'šesť', 'sedem', 'osem', 'deväť', 'desať',
  'jedenásť', 'dvanásť', 'trinásť', 'štrnásť', 'pätnásť', 'šestnásť', 'sedemnásť', 'osemnásť',
  'devätnásť', 'dvadsať',
];

// ---------------------------------------------------------------------------
// RNG + small helpers
// ---------------------------------------------------------------------------

export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle(rng, arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function range(min, max) {
  const out = [];
  for (let i = min; i <= max; i++) out.push(i);
  return out;
}

// Answer choices: the answer plus `count - 1` unique nearby distractors inside [min, max].
export function makeChoices(rng, answer, { min = 0, max = 10, count = 4 } = {}) {
  const total = Math.min(count, max - min + 1);
  const pool = [];
  for (let d = 1; d <= max - min; d++) {
    if (answer - d >= min) pool.push(answer - d);
    if (answer + d <= max) pool.push(answer + d);
  }
  const near = pool.slice(0, Math.min(pool.length, Math.max(6, (total - 1) * 2)));
  const picked = shuffle(rng, near).slice(0, total - 1);
  return shuffle(rng, [answer, ...picked]);
}

// Picks a varied sequence of object emojis (no immediate repeats, shuffled bag).
function makeEmojiPicker(rng) {
  let bag = [];
  let last = null;
  return () => {
    if (!bag.length) bag = shuffle(rng, OBJECTS);
    let idx = bag.length - 1;
    if (bag.length > 1 && bag[idx] === last) idx = 0;
    const [choice] = bag.splice(idx, 1);
    last = choice;
    return choice;
  };
}

// ---------------------------------------------------------------------------
// Question specs — a finite, enumerable description of every allowed question.
// Whole rounds are drawn WITHOUT REPLACEMENT from these pools, so no two
// questions in a round practise the same content.
// ---------------------------------------------------------------------------

function countSpecs(min, max, maxChoice) {
  return range(min, max).map((n) => ({ t: 'count', n, maxChoice }));
}

function addSpecs(maxSum, maxChoice) {
  const out = [];
  for (let a = 1; a < maxSum; a++) {
    for (let b = 1; b <= maxSum - a; b++) out.push({ t: 'add', a, b, maxChoice, ten: false });
  }
  return out;
}

function add20Specs() {
  const out = [];
  for (let a = 10; a <= 19; a++) {
    for (let b = 1; b <= 20 - a; b++) out.push({ t: 'add', a, b, maxChoice: 20, ten: true });
  }
  return out;
}

function subSpecs(maxTotal) {
  const out = [];
  for (let a = 2; a <= maxTotal; a++) {
    for (let b = 1; b < a; b++) out.push({ t: 'sub', a, b, maxChoice: maxTotal, ten: false });
  }
  return out;
}

function sub20Specs() {
  const out = [];
  for (let a = 11; a <= 20; a++) {
    for (let b = 1; b <= a - 10; b++) out.push({ t: 'sub', a, b, maxChoice: 20, ten: true });
  }
  return out;
}

function missingSpecs(maxTotal, visual) {
  const out = [];
  for (let result = 3; result <= maxTotal; result++) {
    for (let a = 1; a < result; a++) out.push({ t: 'missing', a, result, maxChoice: maxTotal, visual });
  }
  return out;
}

function doublesSpecs() {
  return range(1, 5).map((a) => ({ t: 'doubles', a }));
}

function compareSpecs() {
  const out = [];
  for (let lo = 1; lo <= 10; lo++) {
    for (let hi = lo + 1; hi <= 10; hi++) out.push({ t: 'compare', lo, hi });
  }
  return out;
}

const COUNT10 = countSpecs(1, 10, 10); // level 1: counting to 10
const COUNT20 = countSpecs(5, 20, 20); // level 2: counting up to 20
const ADD6 = addSpecs(6, 6); // level 3: 15 equations
const ADD10 = addSpecs(10, 10); // level 4: 45 equations
const SUB6 = subSpecs(6); // level 5: 15 equations
const SUB10 = subSpecs(10); // level 6: 45 equations
const ADD20 = add20Specs(); // 55
const SUB20 = sub20Specs(); // 55
const MISSING10 = missingSpecs(10, true); // 44
const MISSING20 = missingSpecs(20, false); // 189
const DOUBLES = doublesSpecs(); // 5
const COMPARE = compareSpecs(); // 45 pairs

const REVIEW_POOL = [...ADD10, ...SUB10, ...DOUBLES, ...COMPARE];

function primaryPool(lvl) {
  switch (lvl) {
    case 1: return COUNT10;
    case 2: return COUNT20;
    case 3: return ADD6;
    case 4: return ADD10;
    case 5: return SUB6;
    case 6: return SUB10;
    case 7: return [...ADD10, ...SUB10];
    case 8: return MISSING10;
    case 9: return [...DOUBLES, ...COMPARE];
    case 10: return [...ADD20, ...SUB20];
    case 11: return MISSING20;
    default: return [...ADD20, ...SUB20, ...MISSING20, ...COMPARE, ...DOUBLES, ...ADD10, ...SUB10, ...MISSING10];
  }
}

// Higher levels mix in earlier skills (≈15 % of questions) so they stick.
function reviewPool(lvl) {
  return lvl === 8 || lvl === 10 || lvl === 11 ? REVIEW_POOL : null;
}

// Canonical content key of a spec / built question — two questions with the same
// key practise the same content and must not appear together in one round.
function specKey(s) {
  switch (s.t) {
    case 'count': return `count:${s.n}`;
    case 'add': return `add:${s.a}:${s.b}:${s.ten ? '20' : '10'}`;
    case 'sub': return `sub:${s.a}:${s.b}:${s.ten ? '20' : '10'}`;
    case 'missing': return `missing:${s.a}:${s.result}`;
    case 'compare': return `cmp:${s.lo}:${s.hi}`;
    case 'doubles': return `dbl:${s.a}`;
    default: return `unknown:${JSON.stringify(s)}`;
  }
}

export function questionKey(q) {
  if (!q) return '';
  switch (q.type) {
    case 'count': return `count:${q.visual ? q.visual.count : q.answer}`;
    case 'add': return `add:${q.equation.a}:${q.equation.b}:${q.visual && q.visual.kind === 'tenadd' ? '20' : '10'}`;
    case 'sub': return `sub:${q.equation.a}:${q.equation.b}:${q.visual && q.visual.kind === 'tensub' ? '20' : '10'}`;
    case 'missing': return `missing:${q.equation.a}:${q.equation.result}`;
    case 'compare': {
      const a = q.visual ? q.visual.a : q.equation.a;
      const b = q.visual ? q.visual.b : q.equation.b;
      return `cmp:${Math.min(a, b)}:${Math.max(a, b)}`;
    }
    case 'doubles': return `dbl:${q.equation.a}`;
    default: return JSON.stringify([q.type, q.equation, q.visual, q.answer]);
  }
}

// ---------------------------------------------------------------------------
// Builders: spec -> question object
// ---------------------------------------------------------------------------

function buildQuestion(spec, rng, emoji) {
  switch (spec.t) {
    case 'count': {
      const em = emoji();
      return {
        type: 'count',
        prompt: 'Koľko ich je?',
        speak: 'Spočítaj, koľko ich je.',
        equation: null,
        visual: { kind: 'count', emoji: em, count: spec.n },
        answer: spec.n,
        choices: makeChoices(rng, spec.n, { min: 1, max: spec.maxChoice, count: 4 }),
      };
    }
    case 'add': {
      const { a, b } = spec;
      const answer = a + b;
      const em = emoji();
      return {
        type: 'add',
        prompt: 'Koľko je to spolu?',
        speak: `Koľko je ${a} plus ${b}?`,
        equation: { a, op: '+', b, result: answer, missing: 'result' },
        visual: spec.ten ? { kind: 'tenadd', emoji: em, r: a - 10, b } : { kind: 'groups', emoji: em, a, b },
        answer,
        choices: makeChoices(rng, answer, { min: 0, max: spec.maxChoice, count: 4 }),
      };
    }
    case 'sub': {
      const { a, b } = spec;
      const answer = a - b;
      const em = emoji();
      return {
        type: 'sub',
        prompt: 'Koľko zostane?',
        speak: `Koľko je ${a} mínus ${b}?`,
        equation: { a, op: '−', b, result: answer, missing: 'result' },
        visual: spec.ten ? { kind: 'tensub', emoji: em, r: a - 10, gone: b } : { kind: 'sub', emoji: em, total: a, gone: b },
        answer,
        choices: makeChoices(rng, answer, { min: 0, max: spec.maxChoice, count: 4 }),
      };
    }
    case 'missing': {
      const { a, result } = spec;
      const hidden = result - a;
      const em = emoji();
      return {
        type: 'missing',
        prompt: 'Ktoré číslo chýba?',
        speak: 'Doplň chýbajúce číslo.',
        equation: { a, op: '+', b: '?', result, missing: 'b' },
        visual: spec.visual ? { kind: 'missing', emoji: em, total: result, known: a } : null,
        answer: hidden,
        choices: makeChoices(rng, hidden, { min: 1, max: spec.maxChoice, count: 4 }),
      };
    }
    case 'compare': {
      const { lo, hi } = spec;
      const bigger = rng() < 0.5;
      const prompt = bigger ? 'Ktoré číslo je väčšie?' : 'Ktoré číslo je menšie?';
      const flip = rng() < 0.5;
      return {
        type: 'compare',
        prompt,
        speak: prompt,
        equation: null,
        visual: { kind: 'compare', a: flip ? hi : lo, b: flip ? lo : hi },
        answer: bigger ? hi : lo,
        choices: shuffle(rng, [lo, hi]),
      };
    }
    case 'doubles': {
      const a = spec.a;
      const answer = a + a;
      const em = emoji();
      return {
        type: 'doubles',
        prompt: 'Koľko je to spolu?',
        speak: `Koľko je ${a} plus ${a}?`,
        equation: { a, op: '+', b: a, result: answer, missing: 'result' },
        visual: { kind: 'groups', emoji: em, a, b: a },
        answer,
        choices: makeChoices(rng, answer, { min: 0, max: 10, count: 4 }),
      };
    }
    default:
      throw new Error(`Unknown question spec: ${JSON.stringify(spec)}`);
  }
}

// Draws up to `n` specs with distinct content keys.
function sampleSpecs(rng, pool, n) {
  const out = [];
  if (n <= 0) return out;
  const seen = new Set();
  for (const s of shuffle(rng, pool)) {
    const k = specKey(s);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= n) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public question API
// ---------------------------------------------------------------------------

export function clampLevel(level) {
  const n = Math.floor(Number(level));
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_LEVEL, Math.max(1, n));
}

// One random question for the level (used for stand-alone draws / tests).
export function makeQuestion(level, rng = Math.random) {
  const lvl = clampLevel(level);
  const review = reviewPool(lvl);
  const pool = review && rng() < 0.15 ? review : primaryPool(lvl);
  return buildQuestion(pick(rng, pool), rng, makeEmojiPicker(rng));
}

// A full round: every one of the `length` questions practises different content.
export function makeRound(level, rng = Math.random, length = ROUND_LENGTH) {
  const lvl = clampLevel(level);
  const primary = primaryPool(lvl);
  const review = reviewPool(lvl);
  let reviewCount = 0;
  if (review) {
    for (let i = 0; i < length; i++) {
      if (rng() < 0.15) reviewCount++;
    }
    reviewCount = Math.min(reviewCount, Math.max(0, length - 1), review.length);
  }
  const chosen = [
    ...sampleSpecs(rng, primary, length - reviewCount),
    ...(review ? sampleSpecs(rng, review, reviewCount) : []),
  ];
  const emoji = makeEmojiPicker(rng);
  const out = chosen.map((spec) => buildQuestion(spec, rng, emoji));
  // Shuffle so mixed pools (and review questions) are spread through the round.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function likePool(q, lvl) {
  switch (q && q.type) {
    case 'count': return lvl <= 1 ? COUNT10 : COUNT20;
    case 'add': return q.visual && q.visual.kind === 'tenadd' ? ADD20 : lvl <= 3 ? ADD6 : ADD10;
    case 'sub': return q.visual && q.visual.kind === 'tensub' ? SUB20 : lvl <= 5 ? SUB6 : SUB10;
    case 'missing': return q.visual ? MISSING10 : MISSING20;
    case 'compare': return COMPARE;
    case 'doubles': return DOUBLES;
    default: return primaryPool(clampLevel(lvl));
  }
}

// Generates a fresh question practising the same skill as `q` (used to re-ask missed
// items). Pass `excludeKeys` to avoid content already present in the round.
export function makeQuestionLike(q, level, rng = Math.random, excludeKeys = null) {
  const lvl = clampLevel(level);
  const pool = likePool(q, lvl);
  const exclude = new Set(excludeKeys || []);
  const options = pool.filter((s) => !exclude.has(specKey(s)));
  const chosen = options.length ? options : pool;
  return buildQuestion(pick(rng, chosen), rng, makeEmojiPicker(rng));
}

// Schedules a similar question a few slots after a missed one. Returns a new array
// (or the same array when there is no room). The retry replaces a planned slot and
// is guaranteed not to duplicate any other question kept in the round.
export function scheduleRetry(questions, currentIndex, level, missed, rng = Math.random) {
  if (!Array.isArray(questions) || !missed || missed.isRetry) return questions;
  let start = Math.min(questions.length - 1, currentIndex + 3);
  if (start <= currentIndex) start = currentIndex + 1;
  for (let i = start; i < questions.length; i++) {
    if (questions[i] && !questions[i].isRetry) {
      const exclude = [questionKey(missed)];
      questions.forEach((qq, idx) => {
        if (idx !== i && qq) exclude.push(questionKey(qq));
      });
      const retry = makeQuestionLike(missed, level, rng, exclude);
      retry.isRetry = true;
      const next = questions.slice();
      next[i] = retry;
      return next;
    }
  }
  return questions;
}

// ---------------------------------------------------------------------------
// Levels, stars, stickers
// ---------------------------------------------------------------------------

export function levelFromStars(stars) {
  const s = Math.max(0, Math.floor(Number(stars) || 0));
  return Math.min(MAX_LEVEL, Math.floor(s / STARS_PER_LEVEL) + 1);
}

export function levelInfo(stars) {
  const level = levelFromStars(stars);
  const meta = LEVELS[level - 1];
  const min = (level - 1) * STARS_PER_LEVEL;
  const isMax = level === MAX_LEVEL;
  const rawInto = Math.max(0, Math.floor(Number(stars) || 0) - min);
  const into = Math.min(rawInto, STARS_PER_LEVEL);
  return {
    level,
    name: meta.name,
    isMax,
    into,
    need: isMax ? 0 : STARS_PER_LEVEL - into,
    pct: isMax ? 100 : Math.round((into / STARS_PER_LEVEL) * 100),
    nextName: isMax ? null : LEVELS[level].name,
  };
}

export function unlockedStickerCount(stars) {
  return levelFromStars(stars);
}

export function stickerForLevel(level) {
  return STICKERS[clampLevel(level) - 1];
}

// ---------------------------------------------------------------------------
// Player state
// ---------------------------------------------------------------------------

export function emptyByType() {
  return Object.fromEntries(TYPES.map((t) => [t, { answered: 0, correct: 0 }]));
}

export function defaultState() {
  return {
    version: 1,
    buddy: null,
    stars: 0,
    totalAnswered: 0,
    totalCorrect: 0,
    byType: emptyByType(),
    bestCombo: 0,
    roundsPlayed: 0,
    dayStreak: 0,
    lastPlayedDate: null,
    soundOn: true,
  };
}

export function sanitizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const int = (v, def = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : def;
  };
  const answered = int(raw.totalAnswered);
  const byType = emptyByType();
  if (raw.byType && typeof raw.byType === 'object') {
    for (const t of TYPES) {
      const src = raw.byType[t];
      if (src && typeof src === 'object') {
        const a = int(src.answered);
        byType[t] = { answered: a, correct: Math.min(int(src.correct), a) };
      }
    }
  }
  return {
    version: 1,
    buddy: BUDDIES.some((b) => b.id === raw.buddy) ? raw.buddy : null,
    stars: int(raw.stars),
    totalAnswered: answered,
    totalCorrect: Math.min(int(raw.totalCorrect), answered),
    byType,
    bestCombo: int(raw.bestCombo),
    roundsPlayed: int(raw.roundsPlayed),
    dayStreak: int(raw.dayStreak),
    lastPlayedDate: typeof raw.lastPlayedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastPlayedDate)
      ? raw.lastPlayedDate
      : null,
    soundOn: raw.soundOn !== false,
  };
}

// Applied once per resolved question. Stars and "correct" count only first-try answers.
// Optional `type` updates the per-skill counters shown in the parent zone.
export function applyResult(state, firstTry, type = null) {
  const next = { ...state, totalAnswered: state.totalAnswered + 1 };
  if (firstTry) {
    next.totalCorrect = state.totalCorrect + 1;
    next.stars = state.stars + 1;
  }
  if (type && TYPES.includes(type)) {
    const base = state.byType || emptyByType();
    const cur = base[type] || { answered: 0, correct: 0 };
    next.byType = {
      ...base,
      [type]: { answered: cur.answered + 1, correct: cur.correct + (firstTry ? 1 : 0) },
    };
  }
  return next;
}

export function dateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dayNumber(str) {
  const [y, m, d] = str.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

export function dayWord(n) {
  if (n === 1) return 'deň';
  if (n >= 2 && n <= 4) return 'dni';
  return 'dní';
}

// Call once when a round starts. Counts consecutive calendar days played.
export function registerPlayDay(state, today = dateString()) {
  if (!state || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return state;
  const last = state.lastPlayedDate;
  if (!last || !/^\d{4}-\d{2}-\d{2}$/.test(last)) {
    return { ...state, lastPlayedDate: today, dayStreak: 1 };
  }
  const diff = dayNumber(today) - dayNumber(last);
  if (diff === 0) return { ...state, dayStreak: Math.max(1, state.dayStreak || 1) };
  if (diff === 1) return { ...state, lastPlayedDate: today, dayStreak: (state.dayStreak || 0) + 1 };
  if (diff > 1) return { ...state, lastPlayedDate: today, dayStreak: 1 };
  return state; // clock moved backwards — ignore
}
