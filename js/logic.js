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
export const LEVELS = [
  { level: 1, name: 'Prvé kroky', gen: 'count5' },
  { level: 2, name: 'Počítadlo', gen: 'count10' },
  { level: 3, name: 'Sčítanie do 5', gen: 'add5' },
  { level: 4, name: 'Sčítanie do 10', gen: 'add10' },
  { level: 5, name: 'Odčítanie do 5', gen: 'sub5' },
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

function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function shuffle(rng, arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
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

// ---------------------------------------------------------------------------
// Question generators
// ---------------------------------------------------------------------------

function countQ(rng, maxCount) {
  const count = randInt(rng, 1, maxCount);
  return {
    type: 'count',
    prompt: 'Koľko ich je?',
    speak: 'Spočítaj, koľko ich je.',
    equation: null,
    visual: { kind: 'count', emoji: pick(rng, OBJECTS), count },
    answer: count,
    choices: makeChoices(rng, count, { min: 1, max: maxCount, count: 4 }),
  };
}

function addQ(rng, maxSum, maxChoice) {
  const a = randInt(rng, 1, maxSum - 1);
  const b = randInt(rng, 1, maxSum - a);
  const answer = a + b;
  return {
    type: 'add',
    prompt: 'Koľko je to spolu?',
    speak: `Koľko je ${a} plus ${b}?`,
    equation: { a, op: '+', b, result: answer, missing: 'result' },
    visual: { kind: 'groups', emoji: pick(rng, OBJECTS), a, b },
    answer,
    choices: makeChoices(rng, answer, { min: 0, max: maxChoice, count: 4 }),
  };
}

function subQ(rng, maxTotal) {
  const a = randInt(rng, 2, maxTotal);
  const b = randInt(rng, 1, a - 1);
  const answer = a - b;
  return {
    type: 'sub',
    prompt: 'Koľko zostane?',
    speak: `Koľko je ${a} mínus ${b}?`,
    equation: { a, op: '−', b, result: answer, missing: 'result' },
    visual: { kind: 'sub', emoji: pick(rng, OBJECTS), total: a, gone: b },
    answer,
    choices: makeChoices(rng, answer, { min: 0, max: maxTotal, count: 4 }),
  };
}

function add20Q(rng) {
  const a = randInt(rng, 10, 19);
  const b = randInt(rng, 1, 20 - a);
  const answer = a + b;
  return {
    type: 'add',
    prompt: 'Koľko je to spolu?',
    speak: `Koľko je ${a} plus ${b}?`,
    equation: { a, op: '+', b, result: answer, missing: 'result' },
    visual: { kind: 'tenadd', emoji: pick(rng, OBJECTS), r: a - 10, b },
    answer,
    choices: makeChoices(rng, answer, { min: 0, max: 20, count: 4 }),
  };
}

function sub20Q(rng) {
  const a = randInt(rng, 11, 20);
  const b = randInt(rng, 1, a - 10); // result stays in 10..19 (no borrowing)
  const answer = a - b;
  return {
    type: 'sub',
    prompt: 'Koľko zostane?',
    speak: `Koľko je ${a} mínus ${b}?`,
    equation: { a, op: '−', b, result: answer, missing: 'result' },
    visual: { kind: 'tensub', emoji: pick(rng, OBJECTS), r: a - 10, gone: b },
    answer,
    choices: makeChoices(rng, answer, { min: 0, max: 20, count: 4 }),
  };
}

function missingQ(rng, maxTotal, { visual = true } = {}) {
  const result = randInt(rng, 3, maxTotal);
  const a = randInt(rng, 1, result - 1);
  const hidden = result - a;
  return {
    type: 'missing',
    prompt: 'Ktoré číslo chýba?',
    speak: 'Doplň chýbajúce číslo.',
    equation: { a, op: '+', b: '?', result, missing: 'b' },
    visual: visual ? { kind: 'missing', emoji: pick(rng, OBJECTS), total: result, known: a } : null,
    answer: hidden,
    choices: makeChoices(rng, hidden, { min: 1, max: maxTotal, count: 4 }),
  };
}

function compareQ(rng) {
  let a = randInt(rng, 1, 10);
  let b = randInt(rng, 1, 10);
  while (b === a) b = randInt(rng, 1, 10);
  const bigger = rng() < 0.5;
  const answer = bigger ? Math.max(a, b) : Math.min(a, b);
  const prompt = bigger ? 'Ktoré číslo je väčšie?' : 'Ktoré číslo je menšie?';
  return {
    type: 'compare',
    prompt,
    speak: prompt,
    equation: null,
    visual: { kind: 'compare', a, b },
    answer,
    choices: shuffle(rng, [a, b]),
  };
}

function doublesQ(rng) {
  const a = randInt(rng, 1, 5);
  const answer = a + a;
  return {
    type: 'doubles',
    prompt: 'Koľko je to spolu?',
    speak: `Koľko je ${a} plus ${a}?`,
    equation: { a, op: '+', b: a, result: answer, missing: 'result' },
    visual: { kind: 'groups', emoji: pick(rng, OBJECTS), a, b: a },
    answer,
    choices: makeChoices(rng, answer, { min: 0, max: 10, count: 4 }),
  };
}

const G = {
  count5: (rng) => countQ(rng, 5),
  count10: (rng) => countQ(rng, 10),
  add5: (rng) => addQ(rng, 5, 6),
  add10: (rng) => addQ(rng, 10, 10),
  sub5: (rng) => subQ(rng, 5),
  sub10: (rng) => subQ(rng, 10),
  mix10: (rng) => (rng() < 0.5 ? addQ(rng, 10, 10) : subQ(rng, 10)),
  missing10: (rng) => missingQ(rng, 10),
  doublesCompare: (rng) => (rng() < 0.5 ? doublesQ(rng) : compareQ(rng)),
  addsub20: (rng) => (rng() < 0.5 ? add20Q(rng) : sub20Q(rng)),
  missing20: (rng) => missingQ(rng, 20, { visual: false }),
  master: (rng) =>
    pick(rng, [
      add20Q,
      sub20Q,
      (r) => missingQ(r, 20, { visual: false }),
      compareQ,
      doublesQ,
      (r) => addQ(r, 10, 10),
      (r) => subQ(r, 10),
      (r) => missingQ(r, 10),
    ])(rng),
};

const GENERATORS = Object.fromEntries(LEVELS.map((L) => [L.level, (rng) => G[L.gen](rng)]));

export function clampLevel(level) {
  const n = Math.floor(Number(level));
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_LEVEL, Math.max(1, n));
}

export function makeQuestion(level, rng = Math.random) {
  const lvl = clampLevel(level);
  // Higher levels mix in earlier skills so they stick.
  if (lvl >= 8 && lvl < MAX_LEVEL && rng() < 0.15) {
    return pick(rng, [G.add10, G.sub10, G.doublesCompare])(rng);
  }
  return GENERATORS[lvl](rng);
}

export function makeRound(level, rng = Math.random, length = ROUND_LENGTH) {
  const lvl = clampLevel(level);
  const out = [];
  let prevKey = '';
  for (let i = 0; i < length; i++) {
    let q = null;
    let key = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      q = makeQuestion(lvl, rng);
      key = JSON.stringify([q.type, q.equation, q.visual, q.answer, q.choices]);
      if (key !== prevKey) break;
    }
    out.push(q);
    prevKey = key;
  }
  return out;
}

// Generates a fresh question practising the same skill as `q` (used to re-ask missed items).
export function makeQuestionLike(q, level, rng = Math.random) {
  const lvl = clampLevel(level);
  switch (q && q.type) {
    case 'count':
      return countQ(rng, lvl <= 1 ? 5 : 10);
    case 'add':
      return q.visual && q.visual.kind === 'tenadd'
        ? add20Q(rng)
        : addQ(rng, lvl <= 3 ? 5 : 10, lvl <= 3 ? 6 : 10);
    case 'sub':
      return q.visual && q.visual.kind === 'tensub' ? sub20Q(rng) : subQ(rng, lvl <= 5 ? 5 : 10);
    case 'missing':
      return missingQ(rng, q.visual ? 10 : 20, { visual: !!q.visual });
    case 'compare':
      return compareQ(rng);
    case 'doubles':
      return doublesQ(rng);
    default:
      return makeQuestion(lvl, rng);
  }
}

// Schedules a similar question a few slots after a missed one. Returns a new array
// (or the same array when there is no room). Retry questions never spawn retries.
export function scheduleRetry(questions, currentIndex, level, missed, rng = Math.random) {
  if (!Array.isArray(questions) || !missed || missed.isRetry) return questions;
  let start = Math.min(questions.length - 1, currentIndex + 3);
  if (start <= currentIndex) start = currentIndex + 1;
  for (let i = start; i < questions.length; i++) {
    if (questions[i] && !questions[i].isRetry) {
      const retry = makeQuestionLike(missed, level, rng);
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
