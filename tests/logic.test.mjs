import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUDDIES, STICKERS, LEVELS, MAX_LEVEL, ROUND_LENGTH, STARS_PER_LEVEL,
  makeRng, makeChoices, makeQuestion, makeRound, makeQuestionLike, scheduleRetry,
  levelFromStars, levelInfo, unlockedStickerCount, stickerForLevel,
  defaultState, sanitizeState, applyResult, dateString, dayWord, registerPlayDay,
  TYPES, NUMBER_WORDS, emptyByType,
} from '../js/logic.js';



test('level tables are consistent', () => {
  assert.equal(LEVELS.length, MAX_LEVEL);
  assert.equal(STICKERS.length, MAX_LEVEL);
  assert.equal(new Set(STICKERS.map((s) => s.id)).size, MAX_LEVEL);
  LEVELS.forEach((L, i) => {
    assert.equal(L.level, i + 1);
    assert.ok(L.name.length > 0);
    assert.ok(L.gen.length > 0);
  });
});

test('levelFromStars maps 10 stars per level with a cap', () => {
  assert.equal(levelFromStars(0), 1);
  assert.equal(levelFromStars(9), 1);
  assert.equal(levelFromStars(10), 2);
  assert.equal(levelFromStars(19), 2);
  assert.equal(levelFromStars(20), 3);
  assert.equal(levelFromStars(109), 11);
  assert.equal(levelFromStars(110), 12);
  assert.equal(levelFromStars(9999), 12);
  assert.equal(levelFromStars(-5), 1);
  assert.equal(levelFromStars('nonsense'), 1);
});

test('levelInfo reports progress toward the next level', () => {
  const start = levelInfo(0);
  assert.deepEqual(
    { level: start.level, into: start.into, need: start.need, pct: start.pct, isMax: start.isMax },
    { level: 1, into: 0, need: 10, pct: 0, isMax: false },
  );
  const mid = levelInfo(7);
  assert.equal(mid.level, 1);
  assert.equal(mid.into, 7);
  assert.equal(mid.need, 3);
  assert.equal(mid.pct, 70);
  assert.equal(mid.nextName, LEVELS[1].name);

  const fresh = levelInfo(10);
  assert.equal(fresh.level, 2);
  assert.equal(fresh.into, 0);
  assert.equal(fresh.need, 10);
  assert.equal(fresh.pct, 0);

  const max = levelInfo(500);
  assert.equal(max.level, 12);
  assert.equal(max.isMax, true);
  assert.equal(max.pct, 100);
  assert.equal(max.need, 0);
  assert.equal(max.nextName, null);
});

test('stickers unlock one per level', () => {
  assert.equal(unlockedStickerCount(0), 1);
  assert.equal(unlockedStickerCount(9), 1);
  assert.equal(unlockedStickerCount(10), 2);
  assert.equal(unlockedStickerCount(109), 11);
  assert.equal(unlockedStickerCount(110), 12);
  assert.equal(stickerForLevel(1).id, STICKERS[0].id);
  assert.equal(stickerForLevel(12).id, STICKERS[11].id);
  assert.equal(stickerForLevel(99).id, STICKERS[11].id);
});

test('makeChoices returns unique in-range options that include the answer', () => {
  const rng = makeRng(42);
  for (let answer = 0; answer <= 12; answer++) {
    for (let i = 0; i < 60; i++) {
      const opts = { min: 0, max: 12, count: 4 };
      const choices = makeChoices(rng, answer, opts);
      assert.equal(choices.length, 4);
      assert.equal(new Set(choices).size, 4);
      assert.ok(choices.includes(answer));
      for (const c of choices) {
        assert.ok(Number.isInteger(c));
        assert.ok(c >= opts.min && c <= opts.max, `${c} out of bounds`);
      }
    }
  }
  // count = 2 still contains the answer
  for (let i = 0; i < 30; i++) {
    const c = makeChoices(rng, 5, { min: 1, max: 10, count: 2 });
    assert.equal(c.length, 2);
    assert.ok(c.includes(5));
  }
});

function checkQuestion(q, level) {
  assert.ok(TYPES.includes(q.type), `unknown type ${q.type} at level ${level}`);
  assert.equal(typeof q.prompt, 'string');
  assert.ok(q.prompt.length > 0);
  assert.equal(typeof q.speak, 'string');
  assert.ok(q.speak.length > 0);
  assert.ok(Number.isInteger(q.answer), 'answer must be an integer');
  assert.ok(q.answer >= 0 && q.answer <= 20, `answer out of range: ${q.answer}`);

  // Choices
  assert.ok(Array.isArray(q.choices));
  assert.ok([2, 4].includes(q.choices.length), `unexpected choice count ${q.choices.length}`);
  assert.equal(new Set(q.choices).size, q.choices.length, 'duplicate choices');
  assert.ok(q.choices.includes(q.answer), 'answer missing from choices');
  for (const c of q.choices) {
    assert.ok(Number.isInteger(c) && c >= 0 && c <= 20, `choice out of range: ${c}`);
  }

  switch (q.type) {
    case 'count': {
      assert.equal(q.equation, null);
      assert.equal(q.visual.kind, 'count');
      assert.equal(q.visual.count, q.answer);
      assert.ok(q.visual.count >= 1);
      const limit = level === 1 ? 5 : 10;
      assert.ok(q.visual.count <= limit, `count ${q.visual.count} above limit ${limit}`);
      assert.ok(q.choices.every((c) => c >= 1 && c <= limit));
      break;
    }
    case 'add': {
      const { a, op, b, result, missing } = q.equation;
      assert.equal(op, '+');
      assert.equal(missing, 'result');
      assert.ok(a >= 1 && b >= 1 && result === a + b);
      assert.equal(q.answer, result);
      assert.ok(q.visual.kind === 'groups' || q.visual.kind === 'tenadd');
      if (q.visual.kind === 'groups') {
        assert.equal(q.visual.a, a);
        assert.equal(q.visual.b, b);
        assert.ok(q.answer <= 10);
      } else {
        assert.equal(10 + q.visual.r, a);
        assert.equal(q.visual.b, b);
        assert.ok(q.answer >= 11 && q.answer <= 20);
      }
      break;
    }
    case 'sub': {
      const { a, op, b, result, missing } = q.equation;
      assert.equal(op, '−');
      assert.equal(missing, 'result');
      assert.ok(a >= 2 && b >= 1 && b < a && result === a - b);
      assert.equal(q.answer, result);
      assert.ok(q.answer >= 1);
      assert.ok(q.visual.kind === 'sub' || q.visual.kind === 'tensub');
      if (q.visual.kind === 'sub') {
        assert.equal(q.visual.total, a);
        assert.equal(q.visual.gone, b);
        assert.ok(a <= 10);
      } else {
        assert.equal(10 + q.visual.r, a);
        assert.equal(q.visual.gone, b);
        assert.ok(a >= 11 && a <= 20);
        assert.ok(q.answer >= 10);
      }
      break;
    }
    case 'missing': {
      const { a, op, b, result, missing } = q.equation;
      assert.equal(op, '+');
      assert.equal(b, '?');
      assert.equal(missing, 'b');
      assert.ok(a >= 1 && result > a);
      assert.equal(a + q.answer, result);
      assert.ok(result <= 20);
      if (q.visual) {
        assert.equal(q.visual.kind, 'missing');
        assert.equal(q.visual.total, result);
        assert.equal(q.visual.known, a);
        assert.equal(q.visual.total - q.visual.known, q.answer);
      }
      break;
    }
    case 'compare': {
      assert.equal(q.equation, null);
      assert.equal(q.visual.kind, 'compare');
      assert.equal(q.choices.length, 2);
      assert.notEqual(q.visual.a, q.visual.b);
      assert.deepEqual([...q.choices].sort((x, y) => x - y), [q.visual.a, q.visual.b].sort((x, y) => x - y));
      if (q.prompt.includes('väčšie')) assert.equal(q.answer, Math.max(q.visual.a, q.visual.b));
      else if (q.prompt.includes('menšie')) assert.equal(q.answer, Math.min(q.visual.a, q.visual.b));
      else assert.fail(`unexpected compare prompt: ${q.prompt}`);
      break;
    }
    case 'doubles': {
      const { a, op, b, result } = q.equation;
      assert.equal(op, '+');
      assert.equal(a, b);
      assert.equal(result, a + a);
      assert.equal(q.answer, a + a);
      assert.ok(a >= 1 && a <= 5);
      assert.equal(q.visual.kind, 'groups');
      break;
    }
  }
}

test('every level generates valid questions across many seeds', () => {
  for (let level = 1; level <= MAX_LEVEL; level++) {
    for (let seed = 1; seed <= 300; seed++) {
      const q = makeQuestion(level, makeRng(seed * 7919 + level));
      checkQuestion(q, level);
    }
  }
});

test('levels target the intended skill', () => {
  const typeSets = {
    1: ['count'],
    2: ['count'],
    3: ['add'],
    4: ['add'],
    5: ['sub'],
    6: ['sub'],
    7: ['add', 'sub'],
    8: ['missing', 'add', 'sub', 'doubles', 'compare'],
    9: ['doubles', 'compare', 'add', 'sub'],
    10: ['add', 'sub', 'doubles', 'compare'],
    11: ['missing', 'add', 'sub', 'doubles', 'compare'],
    12: TYPES,
  };
  for (let level = 1; level <= MAX_LEVEL; level++) {
    const seen = new Set();
    let twentyCount = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const q = makeQuestion(level, makeRng(seed * 104729 + level));
      seen.add(q.type);
      assert.ok(typeSets[level].includes(q.type), `level ${level} produced ${q.type}`);
      if (level === 3 && q.type === 'add') assert.ok(q.answer <= 5);
      if (level === 4 && q.type === 'add') assert.ok(q.answer <= 10);
      if (level === 6 && q.type === 'sub') assert.ok(q.visual.kind === 'sub');
      if (level === 10 && q.type === 'add') {
        // 15% of questions are review from earlier levels; the rest are to-twenty with ten-frames
        if (q.visual.kind === 'tenadd') assert.ok(q.answer >= 11 && q.answer <= 20);
        else assert.ok(q.answer <= 10);
      }
      if (level === 10 && q.type === 'sub') {
        if (q.visual.kind === 'tensub') assert.ok(q.answer >= 10);
        else assert.ok(q.answer <= 10);
      }
      if (level === 10 && (q.visual.kind === 'tenadd' || q.visual.kind === 'tensub')) twentyCount++;
    }
    if (level <= 7) {
      assert.equal(seen.size, typeSets[level].length, `level ${level} did not cover ${typeSets[level]}`);
    }
    if (level === 10) assert.ok(twentyCount > 250, `level 10 should mostly practise to-twenty (${twentyCount})`);
  }
});

test('makeRound produces 10 valid questions, deterministic per seed', () => {
  for (let level = 1; level <= MAX_LEVEL; level++) {
    const a = makeRound(level, makeRng(1234 + level));
    const b = makeRound(level, makeRng(1234 + level));
    assert.equal(a.length, ROUND_LENGTH);
    assert.deepEqual(a, b);
    for (const q of a) checkQuestion(q, level);
  }
  const r1 = JSON.stringify(makeRound(4, makeRng(1)));
  const r2 = JSON.stringify(makeRound(4, makeRng(2)));
  assert.notEqual(r1, r2);
});

test('rounds avoid identical consecutive questions', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const round = makeRound(9, makeRng(seed));
    for (let i = 1; i < round.length; i++) {
      assert.notDeepEqual(round[i], round[i - 1]);
    }
  }
});

test('defaultState and sanitizeState keep state safe', () => {
  const base = defaultState();
  assert.equal(base.stars, 0);
  assert.equal(base.buddy, null);
  assert.equal(base.soundOn, true);
  assert.deepEqual(sanitizeState(null), base);
  assert.deepEqual(sanitizeState('junk'), base);
  assert.deepEqual(sanitizeState([]), base);

  const clean = sanitizeState({
    buddy: 'unicorn', stars: 23, totalAnswered: 30, totalCorrect: 99,
    bestCombo: 5, roundsPlayed: 3, dayStreak: 2, lastPlayedDate: '2026-12-21', soundOn: false,
  });
  assert.equal(clean.buddy, 'unicorn');
  assert.equal(clean.stars, 23);
  assert.equal(clean.totalCorrect, 30, 'totalCorrect cannot exceed totalAnswered');
  assert.equal(clean.lastPlayedDate, '2026-12-21');
  assert.equal(clean.soundOn, false);

  const dirty = sanitizeState({
    buddy: 'hacker', stars: -50, totalAnswered: 'x', totalCorrect: -1,
    bestCombo: 1.9, roundsPlayed: null, dayStreak: '7', lastPlayedDate: '21.12.2026', soundOn: 'yes',
  });
  assert.equal(dirty.buddy, null);
  assert.equal(dirty.stars, 0);
  assert.equal(dirty.totalAnswered, 0);
  assert.equal(dirty.totalCorrect, 0);
  assert.equal(dirty.bestCombo, 1);
  assert.equal(dirty.roundsPlayed, 0);
  assert.equal(dirty.dayStreak, 7);
  assert.equal(dirty.lastPlayedDate, null);
  assert.equal(dirty.soundOn, true);
  assert.ok(BUDDIES.every((b) => typeof b.emoji === 'string' && b.emoji.length > 0));
});

test('applyResult awards stars only for first-try answers', () => {
  let s = defaultState();
  s = applyResult(s, true);
  assert.equal(s.stars, 1);
  assert.equal(s.totalAnswered, 1);
  assert.equal(s.totalCorrect, 1);

  s = applyResult(s, false);
  assert.equal(s.stars, 1);
  assert.equal(s.totalAnswered, 2);
  assert.equal(s.totalCorrect, 1);

  // Ten first-try answers move the child exactly one level
  let t = defaultState();
  for (let i = 0; i < STARS_PER_LEVEL; i++) t = applyResult(t, true);
  assert.equal(t.stars, 10);
  assert.equal(levelFromStars(t.stars), 2);
  assert.equal(unlockedStickerCount(t.stars), 2);
});

test('day streak counts consecutive calendar days', () => {
  let s = defaultState();
  s = registerPlayDay(s, '2026-12-21');
  assert.equal(s.dayStreak, 1);
  assert.equal(s.lastPlayedDate, '2026-12-21');

  // Same day again — streak stays
  s = registerPlayDay(s, '2026-12-21');
  assert.equal(s.dayStreak, 1);

  // Next day — streak grows
  s = registerPlayDay(s, '2026-12-22');
  assert.equal(s.dayStreak, 2);
  s = registerPlayDay(s, '2026-12-23');
  assert.equal(s.dayStreak, 3);

  // Gap of one day — reset to 1
  s = registerPlayDay(s, '2026-12-25');
  assert.equal(s.dayStreak, 1);
  assert.equal(s.lastPlayedDate, '2026-12-25');

  // Clock going backwards is ignored
  const before = { ...s };
  s = registerPlayDay(s, '2026-01-01');
  assert.deepEqual(s, before);

  // Month / year boundaries work via date math
  let y = registerPlayDay(defaultState(), '2026-12-31');
  y = registerPlayDay(y, '2027-01-01');
  assert.equal(y.dayStreak, 2);

  // Invalid input is a no-op
  const z = defaultState();
  assert.deepEqual(registerPlayDay(z, 'not-a-date'), z);
});

test('number words cover 0..20 and types table is complete', () => {
  assert.equal(NUMBER_WORDS.length, 21);
  for (let i = 0; i <= 20; i++) {
    assert.equal(typeof NUMBER_WORDS[i], 'string');
    assert.ok(NUMBER_WORDS[i].length > 0);
  }
  assert.equal(NUMBER_WORDS[3], 'tri');
  assert.equal(NUMBER_WORDS[10], 'desať');
  assert.equal(NUMBER_WORDS[20], 'dvadsať');
  assert.deepEqual(Object.keys(emptyByType()), TYPES);
});

test('byType counters track per-skill results and sanitize safely', () => {
  let s = defaultState();
  s = applyResult(s, true, 'add');
  s = applyResult(s, false, 'add');
  s = applyResult(s, true, 'count');
  assert.deepEqual(s.byType.add, { answered: 2, correct: 1 });
  assert.deepEqual(s.byType.count, { answered: 1, correct: 1 });
  assert.deepEqual(s.byType.sub, { answered: 0, correct: 0 });

  const before = JSON.stringify(s.byType);
  s = applyResult(s, true, 'nonsense');
  assert.equal(JSON.stringify(s.byType), before, 'unknown type is ignored');

  const dirty = sanitizeState({
    totalAnswered: 3,
    byType: { add: { answered: 4, correct: 9 }, sub: 'x', hack: { answered: 5, correct: 5 } },
  });
  assert.deepEqual(dirty.byType.add, { answered: 4, correct: 4 });
  assert.deepEqual(dirty.byType.sub, { answered: 0, correct: 0 });
  assert.equal(dirty.byType.hack, undefined);
});

test('makeQuestionLike practises the same skill as the missed question', () => {
  for (let level = 1; level <= MAX_LEVEL; level++) {
    for (let seed = 1; seed <= 120; seed++) {
      const q = makeQuestion(level, makeRng(seed * 6151 + level));
      const like = makeQuestionLike(q, level, makeRng(seed * 37 + level));
      assert.equal(like.type, q.type, `level ${level}: ${q.type} -> ${like.type}`);
      checkQuestion(like, level);
      if (q.type === 'add') assert.equal(like.visual.kind === 'tenadd', q.visual.kind === 'tenadd');
      if (q.type === 'sub') assert.equal(like.visual.kind === 'tensub', q.visual.kind === 'tensub');
      if (q.type === 'missing') assert.equal(!!like.visual, !!q.visual);
    }
  }
});

test('scheduleRetry inserts a similar retry a few questions later', () => {
  const base = makeRound(4, makeRng(21));
  const missed = base[0];
  const next = scheduleRetry(base, 0, 4, missed, makeRng(77));
  assert.notEqual(next, base, 'returns a new array');
  assert.equal(next.length, base.length, 'keeps the round length');
  assert.equal(base[3].isRetry, undefined, 'does not mutate the original array');
  assert.equal(next[0], base[0]);
  assert.equal(next[3].isRetry, true);
  assert.equal(next[3].type, missed.type);
  checkQuestion(next[3], 4);

  // A retry question never spawns another retry.
  assert.equal(scheduleRetry(next, 3, 4, next[3], makeRng(1)), next);

  // Last question has no room for a retry.
  const last = base.length - 1;
  assert.equal(scheduleRetry(base, last, 4, base[last], makeRng(1)), base);

  // Occupied retry slots are skipped.
  const mq = makeRound(7, makeRng(5));
  let arr = scheduleRetry(mq, 0, 7, mq[0], makeRng(2)); // retry at slot 3
  arr = scheduleRetry(arr, 0, 7, mq[0], makeRng(3)); // slot 3 taken -> slot 4
  assert.equal(arr[3].isRetry, true);
  assert.equal(arr[4].isRetry, true);
  assert.equal(arr[5].isRetry, undefined);
});

test('dayWord uses Slovak plural forms', () => {
  assert.equal(dateString(new Date(2026, 11, 21)), '2026-12-21');
  assert.equal(dateString(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(dayWord(1), 'deň');
  assert.equal(dayWord(2), 'dni');
  assert.equal(dayWord(4), 'dni');
  assert.equal(dayWord(5), 'dní');
  assert.equal(dayWord(21), 'dní');
});
