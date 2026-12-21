// Počítajko — UI layer: screens, touch input, sounds, speech, confetti, persistence.
import {
  BUDDIES, STICKERS, PRAISE, ENCOURAGE, CHEERS, STORAGE_KEY, TYPES, NUMBER_WORDS,
  makeRound, scheduleRetry, levelFromStars, levelInfo, unlockedStickerCount,
  defaultState, sanitizeState, applyResult, dateString, dayWord, registerPlayDay,
} from './logic.js';

const $ = (id) => document.getElementById(id);

function pickFrom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return sanitizeState(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

let state = loadState();
let current = null;
let round = null;
let currentQ = null;
let resetArmed = false;
let teachTimers = [];
let quitPausedLocked = false;
let deferredInstall = null;
let wakeLock = null;
const timers = { toast: null, next: null, react: null, reset: null, nudge: null };

const TYPE_LABELS = {
  count: '🔢 Počítanie',
  add: '➕ Sčítanie',
  sub: '➖ Odčítanie',
  missing: '❓ Chýbajúce číslo',
  compare: '⚖️ Porovnávanie',
  doubles: '✨ Dvojčatá',
};

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* private mode / storage full — game still works in memory */ }
}

function buddy() {
  return BUDDIES.find((b) => b.id === state.buddy) || BUDDIES[0];
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

const screens = {
  buddy: $('screen-buddy'),
  home: $('screen-home'),
  quiz: $('screen-quiz'),
  summary: $('screen-summary'),
  collection: $('screen-collection'),
  parent: $('screen-parent'),
};

function showScreen(name) {
  current = name;
  for (const [key, node] of Object.entries(screens)) {
    const on = key === name;
    node.classList.toggle('active', on);
    node.setAttribute('aria-hidden', on ? 'false' : 'true');
  }
  document.body.dataset.screen = name;
  if (name === 'quiz' || name === 'summary') acquireWakeLock();
  else releaseWakeLock();
}

// Keep the tablet screen awake while a round / reward screen is open (best effort).
async function acquireWakeLock() {
  try {
    if (!('wakeLock' in navigator) || document.hidden) return;
    if (wakeLock && !wakeLock.released) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch {
    wakeLock = null;
  }
}

async function releaseWakeLock() {
  try {
    if (wakeLock && !wakeLock.released) await wakeLock.release();
  } catch { /* ignore */ }
  wakeLock = null;
}

// ---------------------------------------------------------------------------
// Sound (Web Audio, synthesised — no audio files to download)
// ---------------------------------------------------------------------------

const sound = (() => {
  let ctx = null;
  function getCtx() {
    if (!state.soundOn) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }
  function tone(freq, start, dur, { type = 'sine', vol = 0.12, slideTo = null } = {}) {
    const c = getCtx();
    if (!c) return;
    try {
      const t0 = c.currentTime + start;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    } catch { /* audio is best-effort */ }
  }
  return {
    unlock() { getCtx(); },
    tap() { tone(660, 0, 0.07, { type: 'triangle', vol: 0.06 }); },
    correct() {
      tone(523.25, 0, 0.14, { type: 'triangle', vol: 0.1 });
      tone(659.25, 0.075, 0.15, { type: 'triangle', vol: 0.1 });
      tone(783.99, 0.15, 0.26, { type: 'triangle', vol: 0.11 });
    },
    wrong() { tone(311, 0, 0.16, { type: 'sine', vol: 0.07, slideTo: 233 }); },
    star() {
      tone(880, 0, 0.1, { type: 'sine', vol: 0.08 });
      tone(1174.66, 0.07, 0.16, { type: 'sine', vol: 0.08 });
    },
    levelUp() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        tone(f, 0.1 + i * 0.11, 0.3, { type: 'triangle', vol: 0.1 });
      });
    },
  };
})();

// ---------------------------------------------------------------------------
// Slovak speech (best-effort; silently skipped when unavailable)
// ---------------------------------------------------------------------------

function stopSpeaking() {
  try {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  } catch { /* ignore */ }
}

function speak(text, { force = false } = {}) {
  if (!text) return;
  if (!state.soundOn && !force) return;
  try {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'sk-SK';
    u.rate = 0.92;
    u.pitch = 1.15;
    const voices = window.speechSynthesis.getVoices() || [];
    const sk = voices.find((v) => String(v.lang || '').toLowerCase().startsWith('sk'));
    if (sk) u.voice = sk;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* speech is best-effort */ }
}

function numberWord(n) {
  return NUMBER_WORDS[n] || String(n);
}

function clearTeach() {
  for (const t of teachTimers) clearTimeout(t);
  teachTimers = [];
  document.querySelectorAll('#q-visual .obj.counting').forEach((el) => el.classList.remove('counting'));
}

// After two misses: the correct choice is hinted, then the remaining objects are lit
// up one by one while a voice counts them and says the correct answer. The child still
// taps the correct answer themselves (no star, no punishment).
function startCountAlong(q) {
  clearTeach();
  const items = [...document.querySelectorAll('#q-visual .obj:not(.gone):not(.ghost)')];
  const countable = q.type === 'count' || q.type === 'add' || q.type === 'sub' || q.type === 'doubles'
    || (q.visual && (q.visual.kind === 'tenadd' || q.visual.kind === 'tensub'));
  if (countable && items.length > 0 && items.length === q.answer) {
    const stepMs = 420;
    items.forEach((el, i) => {
      teachTimers.push(setTimeout(() => el.classList.add('counting'), 550 + i * stepMs));
    });
    const words = items.map((_, i) => numberWord(i + 1)).join(', ');
    teachTimers.push(setTimeout(() => speak(`${words}.`), 550));
    teachTimers.push(setTimeout(() => speak(`Správna odpoveď je ${numberWord(q.answer)}.`), 550 + items.length * stepMs + 250));
  } else {
    teachTimers.push(setTimeout(() => speak(`Správna odpoveď je ${numberWord(q.answer)}.`), 450));
  }
}

// ---------------------------------------------------------------------------
// Confetti + star fly
// ---------------------------------------------------------------------------

function reducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

const confetti = (() => {
  const canvas = $('confetti');
  const ctx = canvas.getContext('2d');
  let parts = [];
  let raf = 0;
  const COLORS = ['#ff7b9c', '#ffd23f', '#35c3bd', '#9b7bff', '#ff9f43', '#59d98c', '#5cc8ff'];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function burst(originEl, count = 44, power = 1) {
    if (reducedMotion()) return;
    resize();
    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.42;
    if (originEl && originEl.getBoundingClientRect) {
      const r = originEl.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    }
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const speed = (2 + Math.random() * 6.5) * power;
      parts.push({
        x, y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 2.4 * power,
        g: 0.22,
        w: 5 + Math.random() * 7,
        h: 7 + Math.random() * 9,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.35,
        life: 60 + Math.random() * 45,
        circle: Math.random() < 0.3,
      });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function tick() {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const p of parts) {
      p.vy += p.g;
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.life -= 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 25));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.circle) {
        ctx.beginPath();
        ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
    parts = parts.filter((p) => p.life > 0 && p.y < window.innerHeight + 40);
    if (parts.length) {
      raf = requestAnimationFrame(tick);
    } else {
      raf = 0;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }

  window.addEventListener('resize', resize);
  resize();
  return { burst };
})();

function confettiBurst(originEl, count, power) {
  confetti.burst(originEl, count, power);
}

function bumpEl(el) {
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
}

function flyStar(originEl) {
  const target = $('quiz-stars-pill');
  if (reducedMotion()) {
    bumpEl(target);
    return;
  }
  const a = originEl.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const star = document.createElement('div');
  star.className = 'fly-star';
  star.textContent = '⭐';
  star.style.left = `${a.left + a.width / 2 - 20}px`;
  star.style.top = `${a.top + a.height / 2 - 20}px`;
  document.body.appendChild(star);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      star.style.transform = `translate(${dx}px, ${dy}px) scale(.55)`;
      star.style.opacity = '0.15';
    });
  });
  setTimeout(() => {
    star.remove();
    bumpEl(target);
  }, 760);
}

// ---------------------------------------------------------------------------
// Buddy picker
// ---------------------------------------------------------------------------

function buildBuddyOptions() {
  const wrap = $('buddy-options');
  wrap.innerHTML = BUDDIES.map((b) =>
    `<button type="button" class="buddy-opt" data-id="${b.id}"><span class="b-emoji" aria-hidden="true">${b.emoji}</span><span class="b-name">${b.name}</span></button>`
  ).join('');
  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('.buddy-opt');
    if (!btn) return;
    const b = BUDDIES.find((x) => x.id === btn.dataset.id);
    if (!b) return;
    state = { ...state, buddy: b.id };
    saveState();
    applyBuddy();
    sound.tap();
    goHome();
    speak(`Ahoj! Som ${b.name}.`);
    confettiBurst(null, 26, 0.8);
  });
}

function applyBuddy() {
  const b = buddy();
  $('home-buddy').textContent = b.emoji;
  $('quiz-buddy').textContent = b.emoji;
  $('summary-buddy').textContent = b.emoji;
  document.querySelectorAll('.buddy-opt').forEach((x) => {
    x.classList.toggle('selected', x.dataset.id === b.id);
  });
}

function openBuddyPicker(fromHome = false) {
  $('buddy-back').hidden = !fromHome;
  $('buddy-title').textContent = fromHome ? 'Zmeniť kamaráta' : 'Vyber si kamaráta';
  document.querySelectorAll('.buddy-opt').forEach((x) => {
    x.classList.toggle('selected', x.dataset.id === state.buddy);
  });
  showScreen('buddy');
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

function homeBubbleText() {
  if (!state.roundsPlayed) return 'Ahoj! Poďme počítať!';
  if (state.dayStreak >= 3) return `Wow, ${state.dayStreak} ${dayWord(state.dayStreak)} v rade! 🔥`;
  return pickFrom(['Ideš skvelo!', 'Poďme na ďalšie príklady!', 'Teším sa na teba!', 'Pripravená na ďalšie čísla?']);
}

function renderHome() {
  const info = levelInfo(state.stars);
  applyBuddy();
  $('home-stars').textContent = String(state.stars);
  $('home-level').textContent = `Úroveň ${info.level} · ${info.name}`;
  $('home-progress').style.width = `${info.pct}%`;
  $('home-progress-bar').setAttribute('aria-valuenow', String(info.pct));
  $('home-progress-label').textContent = info.isMax
    ? 'Si hviezdny majster! 🏆'
    : `Ešte ${info.need} ⭐ do ďalšej úrovne`;
  $('collection-count').textContent = `${Math.min(unlockedStickerCount(state.stars), STICKERS.length)}/${STICKERS.length}`;
  const streak = state.dayStreak || 1;
  $('home-streak').textContent = `🔥 ${streak} ${dayWord(streak)}`;
  const snd = $('sound-toggle');
  snd.textContent = state.soundOn ? '🔊' : '🔇';
  snd.setAttribute('aria-label', state.soundOn ? 'Vypnúť zvuk' : 'Zapnúť zvuk');
  $('home-bubble').textContent = homeBubbleText();
}

function goHome() {
  stopSpeaking();
  clearTeach();
  clearTimeout(timers.next);
  clearTimeout(timers.nudge);
  $('quit-modal').hidden = true;
  quitPausedLocked = false;
  round = null;
  currentQ = null;
  renderHome();
  showScreen('home');
}

function toggleSound() {
  state = { ...state, soundOn: !state.soundOn };
  saveState();
  const snd = $('sound-toggle');
  snd.textContent = state.soundOn ? '🔊' : '🔇';
  snd.setAttribute('aria-label', state.soundOn ? 'Vypnúť zvuk' : 'Zapnúť zvuk');
  if (!state.soundOn) stopSpeaking();
  else sound.tap();
}

// ---------------------------------------------------------------------------
// Quiz
// ---------------------------------------------------------------------------

function startRound() {
  stopSpeaking();
  clearTeach();
  clearTimeout(timers.nudge);
  $('quit-modal').hidden = true;
  quitPausedLocked = false;
  state = registerPlayDay({ ...state, roundsPlayed: state.roundsPlayed + 1 }, dateString());
  saveState();
  const level = levelFromStars(state.stars);
  round = {
    questions: makeRound(level),
    level,
    index: 0,
    stars: 0,
    combo: 0,
    bestCombo: 0,
    wrong: 0,
    locked: false,
    levelBefore: level,
  };
  showScreen('quiz');
  renderQuestion();
}

function renderPips() {
  const wrap = $('pips');
  if (!round) {
    wrap.innerHTML = '';
    return;
  }
  const total = round.questions.length;
  const html = [];
  for (let i = 0; i < total; i++) {
    const cls = i < round.index ? 'done' : i === round.index ? 'now' : '';
    html.push(`<span class="pip ${cls}"></span>`);
  }
  wrap.innerHTML = html.join('');
  wrap.setAttribute('aria-label', `Otázka ${Math.min(round.index + 1, total)} z ${total}`);
}

function equationHTML(eq) {
  if (!eq) return '';
  const num = (v, cls = '') => `<span class="eq-num ${cls}">${v}</span>`;
  const op = (v) => `<span class="eq-op">${v}</span>`;
  const missingResult = eq.missing === 'result';
  return [
    num(eq.a),
    op(eq.op),
    num(eq.b, eq.missing === 'b' ? 'unknown' : ''),
    op('='),
    num(missingResult ? '?' : eq.result, missingResult ? 'unknown' : ''),
  ].join('');
}

function visualHTML(v) {
  if (!v) return '';
  const obj = (cls = '', i = 0) => `<span class="obj ${cls}" style="--i:${Math.min(i, 30)}">${v.emoji}</span>`;
  const row = (n, cls = '', start = 0) =>
    Array.from({ length: n }, (_, i) => obj(cls, start + i)).join('');
  switch (v.kind) {
    case 'count':
      return `<div class="viz-grid">${row(v.count)}</div>`;
    case 'groups':
      return `<div class="viz-groups"><div class="group">${row(v.a)}</div><span class="viz-op">+</span><div class="group">${row(v.b, '', v.a)}</div></div>`;
    case 'sub': {
      const keep = v.total - v.gone;
      return `<div class="viz-grid">${Array.from({ length: v.total }, (_, i) => obj(i >= keep ? 'gone' : '', i)).join('')}</div>`;
    }
    case 'missing':
      return `<div class="viz-grid">${Array.from({ length: v.total }, (_, i) => obj(i >= v.known ? 'ghost' : '', i)).join('')}</div>`;
    case 'tenadd':
      return `<div class="viz-ten"><div class="tenframe">${row(10)}</div><div class="ten-rest">${v.r ? `<div class="group">${row(v.r, '', 10)}</div>` : ''}<span class="viz-op">+</span><div class="group">${row(v.b, '', 10 + v.r)}</div></div></div>`;
    case 'tensub': {
      const extra = v.r
        ? `<div class="group">${Array.from({ length: v.r }, (_, i) => obj(i >= v.r - v.gone ? 'gone' : '', i + 10)).join('')}</div>`
        : '';
      return `<div class="viz-ten"><div class="tenframe">${row(10)}</div>${extra}</div>`;
    }
    case 'compare':
      return `<div class="compare-nums"><span class="cmp-num">${v.a}</span><span class="cmp-q">?</span><span class="cmp-num">${v.b}</span></div>`;
    default:
      return '';
  }
}

function renderChoices(q) {
  const wrap = $('choices');
  wrap.classList.remove('nudge');
  wrap.classList.toggle('two', q.choices.length === 2);
  wrap.innerHTML = q.choices.map((val, i) =>
    `<button type="button" class="choice c${i % 4}" data-value="${val}" style="animation-delay:${i * 45}ms">${val}</button>`
  ).join('');
}

function setBubble(node, text) {
  node.textContent = text;
  node.classList.remove('pop');
  void node.offsetWidth;
  node.classList.add('pop');
}

function renderQuestion() {
  clearTimeout(timers.next);
  clearTimeout(timers.nudge);
  clearTeach();
  currentQ = round.questions[round.index];
  round.wrong = 0;
  round.locked = false;
  const q = currentQ;
  $('qcard').dataset.retry = q.isRetry ? '1' : '0';
  $('q-prompt').textContent = q.prompt;
  $('q-equation').innerHTML = equationHTML(q.equation);
  $('q-equation').hidden = !q.equation;
  $('q-visual').innerHTML = visualHTML(q.visual);
  $('q-visual').hidden = !q.visual;
  $('q-visual').classList.toggle('big', !q.equation);
  renderChoices(q);
  renderPips();
  $('quiz-stars').textContent = String(round.stars);
  setBubble($('quiz-bubble'), pickFrom(CHEERS));
  $('quiz-buddy').classList.remove('happy', 'sad');
  speak(q.speak);

  // If the child hesitates for a while, gently nudge the answer buttons and say what to do.
  const askedQ = q;
  timers.nudge = setTimeout(() => {
    if (!round || round.locked || currentQ !== askedQ) return;
    if (current !== 'quiz' || !$('quit-modal').hidden) return;
    $('choices').classList.add('nudge');
    speak('Vyber správne číslo.');
  }, 6500);
}

function buddyReact(mood) {
  const node = $('quiz-buddy');
  node.classList.remove('happy', 'sad');
  void node.offsetWidth;
  node.classList.add(mood);
  clearTimeout(timers.react);
  timers.react = setTimeout(() => node.classList.remove(mood), 700);
}

function showToast(text, ms = 900) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(timers.toast);
  timers.toast = setTimeout(() => t.classList.remove('show'), ms);
}

function openQuitModal() {
  if (!round) return;
  quitPausedLocked = round.locked;
  clearTimeout(timers.next);
  clearTimeout(timers.nudge);
  clearTeach();
  stopSpeaking();
  $('quit-modal').hidden = false;
  speak('Chceš ukončiť kolo?');
}

function closeQuitModal(resume) {
  $('quit-modal').hidden = true;
  if (resume && quitPausedLocked) {
    quitPausedLocked = false;
    nextQuestion();
  } else if (!resume) {
    quitPausedLocked = false;
  }
}

function handleAnswer(value, btn) {
  if (!round || round.locked || !currentQ) return;
  if (!$('quit-modal').hidden) return;
  const q = currentQ;
  stopSpeaking();
  clearTeach();
  clearTimeout(timers.nudge);
  $('choices').classList.remove('nudge');

  if (value === q.answer) {
    round.locked = true;
    const firstTry = round.wrong === 0;
    const buttons = [...$('choices').children];
    buttons.forEach((b) => {
      b.disabled = true;
      if (b === btn) b.classList.add('correct');
      else b.classList.add('dim');
    });

    state = applyResult(state, firstTry, q.type);
    if (firstTry) {
      round.stars += 1;
      round.combo += 1;
      round.bestCombo = Math.max(round.bestCombo, round.combo);
      state.bestCombo = Math.max(state.bestCombo, round.combo);
    } else {
      round.combo = 0;
      // Missed this one: practise the same skill again a few questions later.
      round.questions = scheduleRetry(round.questions, round.index, round.level, q);
    }
    saveState();
    $('quiz-stars').textContent = String(round.stars);

    sound.correct();
    if (firstTry) {
      flyStar(btn);
      confettiBurst(btn, 42, 1);
    }
    buddyReact('happy');

    let msg;
    let say;
    if (!firstTry) {
      msg = 'Správne! 🎉';
      say = 'Správne!';
    } else if (round.combo === 3) {
      msg = '🔥 Séria 3!';
      say = 'Séria tri! Skvelé!';
    } else if (round.combo === 5) {
      msg = '🌟 Séria 5!';
      say = 'Séria päť! Si hviezda!';
    } else if (round.combo >= 7) {
      msg = '🚀 Si raketa!';
      say = 'Si raketa!';
    } else {
      msg = pickFrom(PRAISE);
      say = msg;
    }

    setBubble($('quiz-bubble'), msg);
    showToast(msg, 950);
    speak(say);
    timers.next = setTimeout(nextQuestion, firstTry ? 1250 : 950);
  } else {
    round.wrong += 1;
    round.combo = 0;
    btn.classList.add('wrong');
    btn.disabled = true;
    sound.wrong();
    buddyReact('sad');
    const msg = pickFrom(ENCOURAGE);
    setBubble($('quiz-bubble'), msg);
    showToast(msg, 750);
    if (round.wrong >= 2) {
      const good = [...$('choices').children].find((b) => Number(b.dataset.value) === q.answer);
      if (good) good.classList.add('hinted');
      startCountAlong(q);
    } else {
      speak(msg);
    }
  }
}

function nextQuestion() {
  if (!round) return;
  round.index += 1;
  if (round.index >= round.questions.length) {
    endRound();
    return;
  }
  renderQuestion();
}

function endRound() {
  clearTeach();
  clearTimeout(timers.nudge);
  const earned = round.stars;
  const info = levelInfo(state.stars);
  const leveled = info.level > round.levelBefore;
  const sticker = leveled ? STICKERS[Math.min(info.level, STICKERS.length) - 1] : null;

  applyBuddy();
  $('summary-earned').textContent = `+${earned}`;
  $('summary-sub').textContent = `Získala si ${earned} ⭐ · spolu ${state.stars} ⭐`;

  const title = earned >= 9 ? 'Si fantastická!' : earned >= 6 ? 'Skvelá práca!' : earned >= 3 ? 'Dobrá práca!' : 'Nevadí, ideš ďalej!';
  $('summary-title').textContent = leveled ? 'Nová úroveň! 🎉' : title;
  $('again-btn').innerHTML = leveled ? 'Ďalej <span aria-hidden="true">▶</span>' : 'Hrať znova <span aria-hidden="true">▶</span>';

  const reward = $('summary-reward');
  const buddyEl = $('summary-buddy');
  if (leveled && sticker) {
    reward.hidden = false;
    buddyEl.hidden = true;
    $('reward-title').textContent = info.isMax ? 'Si hviezdny majster!' : 'Nová samolepka!';
    $('reward-emoji').textContent = sticker.emoji;
    $('reward-name').textContent = sticker.name;
    $('reward-level').textContent = `Úroveň ${info.level} · ${info.name}`;
    sound.levelUp();
    confettiBurst(null, 90, 1.35);
    setTimeout(() => confettiBurst(null, 40, 1.1), 450);
    setTimeout(() => speak(`Nová samolepka! ${sticker.name}!`), 600);
  } else {
    reward.hidden = true;
    buddyEl.hidden = false;
    setTimeout(() => speak(title), 300);
  }

  $('summary-progress').style.width = `${info.pct}%`;
  $('summary-progress-bar').setAttribute('aria-valuenow', String(info.pct));
  $('summary-progress-label').textContent = info.isMax
    ? 'Máš všetkých 12 kamarátov! 🏆'
    : `Do úrovne ${info.level + 1} (${info.nextName}) ${info.need === 1 ? 'chýba' : 'chýbajú'} ${info.need} ⭐`;

  saveState();
  showScreen('summary');
}

// ---------------------------------------------------------------------------
// Collection
// ---------------------------------------------------------------------------

function renderCollection() {
  const unlocked = Math.min(unlockedStickerCount(state.stars), STICKERS.length);
  $('collection-pill').textContent = `${unlocked}/${STICKERS.length}`;
  $('collection-grid').innerHTML = STICKERS.map((s, i) => {
    const on = i < unlocked;
    return `<button type="button" class="sticker ${on ? 'unlocked' : 'locked'}" data-i="${i}" ${on ? '' : 'disabled'}>
      <span class="st-emoji" aria-hidden="true">${on ? s.emoji : '🔒'}</span>
      <span class="st-name">${on ? s.name : `Úroveň ${i + 1}`}</span>
    </button>`;
  }).join('');
}

function openCollection() {
  renderCollection();
  showScreen('collection');
}

// ---------------------------------------------------------------------------
// Parent zone
// ---------------------------------------------------------------------------

function openParent() {
  $('parent-gate').hidden = false;
  $('parent-stats').hidden = true;
  $('parent-answer').value = '';
  $('parent-err').hidden = true;
  disarmReset();
  showScreen('parent');
  setTimeout(() => {
    try { $('parent-answer').focus(); } catch { /* ignore */ }
  }, 260);
}

function submitParent() {
  const input = $('parent-answer');
  if (input.value.trim() === '56') {
    showParentStats();
  } else {
    $('parent-err').hidden = false;
    input.value = '';
    input.classList.remove('shake');
    void input.offsetWidth;
    input.classList.add('shake');
  }
}

function showParentStats() {
  const info = levelInfo(state.stars);
  const acc = state.totalAnswered ? Math.round((state.totalCorrect / state.totalAnswered) * 100) : 0;
  const rows = [
    ['⭐ Hviezdy', state.stars],
    ['🏅 Úroveň', `${info.level} · ${info.name}`],
    ['🧮 Príkladov', state.totalAnswered],
    ['✅ Na prvý pokus', state.totalAnswered ? `${state.totalCorrect} (${acc} %)` : '—'],
    ['🔥 Najdlhšia séria', state.bestCombo],
    ['🎮 Odohraných kôl', state.roundsPlayed],
    ['📅 Dni v rade', `${state.dayStreak} ${dayWord(state.dayStreak || 1)}`],
    ['🖼️ Zbierka', `${Math.min(info.level, STICKERS.length)}/${STICKERS.length}`],
  ];
  $('stats-grid').innerHTML = rows.map(([k, v]) =>
    `<div class="stat"><span class="stat-k">${k}</span><span class="stat-v">${v}</span></div>`).join('');

  const byType = state.byType || {};
  const typeRows = TYPES.filter((t) => byType[t] && byType[t].answered > 0).map((t) => {
    const s = byType[t];
    const pct = Math.round((s.correct / s.answered) * 100);
    return `<div class="type-row"><div class="type-head"><span>${TYPE_LABELS[t]}</span><span>${s.correct}/${s.answered} · ${pct} %</span></div><div class="type-bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('');
  $('type-grid').innerHTML = typeRows || '<p class="hint">Zatiaľ žiadne príklady.</p>';

  $('parent-gate').hidden = true;
  $('parent-stats').hidden = false;
  disarmReset();
}

function disarmReset() {
  resetArmed = false;
  clearTimeout(timers.reset);
  $('reset-btn').textContent = 'Vynulovať postup';
  $('reset-btn').classList.remove('armed');
}

// ---------------------------------------------------------------------------
// Events + init
// ---------------------------------------------------------------------------

function bindEvents() {
  $('buddy-back').addEventListener('click', () => { sound.tap(); goHome(); });
  $('home-buddy').addEventListener('click', () => { sound.tap(); openBuddyPicker(true); });
  $('play-btn').addEventListener('click', () => { sound.unlock(); sound.tap(); startRound(); });
  $('collection-btn').addEventListener('click', () => { sound.tap(); openCollection(); });
  $('collection-back').addEventListener('click', () => { sound.tap(); goHome(); });
  $('sound-toggle').addEventListener('click', toggleSound);
  $('parent-open').addEventListener('click', () => { sound.tap(); openParent(); });
  $('parent-back').addEventListener('click', () => { sound.tap(); goHome(); });
  $('parent-submit').addEventListener('click', submitParent);
  $('parent-answer').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitParent();
    }
  });
  $('quiz-home').addEventListener('click', () => { sound.tap(); if (round) openQuitModal(); else goHome(); });
  $('quit-continue').addEventListener('click', () => { sound.tap(); closeQuitModal(true); });
  $('quit-leave').addEventListener('click', () => { sound.tap(); closeQuitModal(false); goHome(); });
  $('again-btn').addEventListener('click', () => { sound.unlock(); sound.tap(); startRound(); });
  $('summary-home').addEventListener('click', () => { sound.tap(); goHome(); });
  $('q-speak').addEventListener('click', () => {
    sound.unlock();
    if (currentQ) speak(currentQ.speak, { force: true });
  });
  $('choices').addEventListener('click', (e) => {
    const btn = e.target.closest('.choice');
    if (!btn || btn.disabled) return;
    handleAnswer(Number(btn.dataset.value), btn);
  });
  $('collection-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.sticker.unlocked');
    if (!btn) return;
    const s = STICKERS[Number(btn.dataset.i)];
    if (!s) return;
    btn.classList.remove('boing');
    void btn.offsetWidth;
    btn.classList.add('boing');
    sound.star();
    speak(s.name);
  });
  $('reset-btn').addEventListener('click', () => {
    const btn = $('reset-btn');
    if (!resetArmed) {
      resetArmed = true;
      btn.textContent = 'Naozaj? Klikni znova';
      btn.classList.add('armed');
      clearTimeout(timers.reset);
      timers.reset = setTimeout(disarmReset, 4000);
      return;
    }
    const keep = { buddy: state.buddy, soundOn: state.soundOn };
    state = { ...defaultState(), ...keep };
    saveState();
    disarmReset();
    showParentStats();
    sound.tap();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSpeaking();
      return;
    }
    if (current === 'quiz' || current === 'summary') acquireWakeLock();
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    $('install-btn').hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    $('install-btn').hidden = true;
  });
  $('install-btn').addEventListener('click', async () => {
    if (!deferredInstall) return;
    try {
      deferredInstall.prompt();
      await deferredInstall.userChoice;
    } catch { /* ignore */ }
    deferredInstall = null;
    $('install-btn').hidden = true;
  });
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
  window.addEventListener('pagehide', stopSpeaking);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!secure) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

function init() {
  buildBuddyOptions();
  bindEvents();
  registerServiceWorker();
  if (!state.buddy) {
    openBuddyPicker(false);
  } else {
    goHome();
  }
}

init();
