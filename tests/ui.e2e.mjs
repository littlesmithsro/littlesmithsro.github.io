// End-to-end UI test for Počítajko: starts a static server, launches headless
// Chrome over CDP, plays real rounds with real coordinate clicks (so overlays and
// layout are exercised too), checks persistence, parent zone, collection and
// tablet layouts in both orientations.
//
// Run:  node tests/ui.e2e.mjs
// Optional env: CHROME_PATH, SHOT_DIR

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = process.env.SHOT_DIR || path.join(os.tmpdir(), 'pocitajko-e2e-shots');
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Static server
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const filePath = path.resolve(ROOT, '.' + rel);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    const data = fs.readFileSync(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}/`;

// ---------------------------------------------------------------------------
// Headless Chrome + minimal CDP client
// ---------------------------------------------------------------------------
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pocitajko-profile-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--mute-audio',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--remote-allow-origins=*',
  '--remote-debugging-port=0',
  `--user-data-dir=${profileDir}`,
  '--window-size=768,1024',
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

function waitForDevtoolsUrl(timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`Chrome did not expose DevTools URL. Output:\n${buf.slice(-800)}`)), timeoutMs);
    chrome.stderr.on('data', (chunk) => {
      buf += chunk.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    chrome.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early with code ${code}. Output:\n${buf.slice(-800)}`));
    });
  });
}

const browserWsUrl = await waitForDevtoolsUrl();
const browserPort = new URL(browserWsUrl).port;
const targets = await (await fetch(`http://127.0.0.1:${browserPort}/json/list`)).json();
const pageTarget = targets.find((t) => t.type === 'page');
assert.ok(pageTarget, 'no page target in Chrome');

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  ready() {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (e) => reject(new Error('CDP websocket error')), { once: true });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

const cdp = new Cdp(pageTarget.webSocketDebuggerUrl);
await cdp.ready();
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
await cdp.send('Network.enable');

const pageErrors = [];
cdp.on('Runtime.exceptionThrown', (p) => {
  pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception');
});
cdp.on('Runtime.consoleAPICalled', (p) => {
  if (p.type === 'error') pageErrors.push('console.error: ' + p.args.map((a) => a.value ?? a.description).join(' '));
});
cdp.on('Log.entryAdded', (p) => {
  if (p.entry.level === 'error') pageErrors.push(`log: ${p.entry.text} ${p.entry.url || ''}`);
});

async function evaluate(expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) {
    throw new Error(`Page JS error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
  }
  return res.result.value;
}

async function waitFor(expression, { timeout = 6000, label = expression, interval = 60 } = {}) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const v = await evaluate(expression);
      if (v) return v;
    } catch (e) {
      lastErr = e;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for: ${label}${lastErr ? ` (last error: ${lastErr.message})` : ''}`);
}

async function setViewport(width, height, mobile = true) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile });
  await sleep(120);
}

async function goto(url) {
  await cdp.send('Page.navigate', { url });
  await waitFor(`document.readyState === 'complete' && !!document.body && !!document.body.dataset.screen`, {
    timeout: 10000,
    label: `app boot at ${url}`,
  });
  await sleep(260);
}

async function reloadApp() {
  await cdp.send('Page.reload', { ignoreCache: false });
  await waitFor(`document.readyState === 'complete' && !!document.body && !!document.body.dataset.screen`, {
    timeout: 10000,
    label: 'app boot after reload',
  });
  await sleep(320);
}

async function rectOf(selector) {
  const r = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, visible: cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && !el.disabled };
  })()`);
  if (!r) throw new Error(`Element not found: ${selector}`);
  return r;
}

// Real pointer click at the element's centre — fails if something covers it.
async function tap(selector) {
  const r = await rectOf(selector);
  if (!r.visible) throw new Error(`Element not tappable (hidden/disabled): ${selector}`);
  if (r.x < 0 || r.y < 0 || r.x > 4000 || r.y > 4000) throw new Error(`Element off-screen: ${selector}`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(80);
}

const shots = [];
async function shot(name) {
  await sleep(350);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(SHOTS, `${name}.png`);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  shots.push(file);
  console.log(`  📸 ${file}`);
}

const steps = [];
function step(name) {
  steps.push(name);
  console.log(`\n▶ ${name}`);
}

// ---------------------------------------------------------------------------
// Page-side probes
// ---------------------------------------------------------------------------
async function screenName() {
  return evaluate(`document.body.dataset.screen || null`);
}

async function waitScreen(name, timeout = 5000) {
  await waitFor(`document.body.dataset.screen === ${JSON.stringify(name)}`, { timeout, label: `screen ${name}` });
  await sleep(220);
}

async function readState() {
  return evaluate(`JSON.parse(localStorage.getItem('pocitajko.state.v1') || 'null')`);
}

async function setState(patch) {
  await evaluate(`(() => {
    const key = 'pocitajko.state.v1';
    const cur = JSON.parse(localStorage.getItem(key) || 'null') || {
      version: 1, buddy: 'unicorn', stars: 0, totalAnswered: 0, totalCorrect: 0,
      bestCombo: 0, roundsPlayed: 0, dayStreak: 0, lastPlayedDate: null, soundOn: true,
    };
    localStorage.setItem(key, JSON.stringify({ ...cur, ...${JSON.stringify(patch)} }));
  })()`);
  await reloadApp();
}

async function probeQuestion() {
  return evaluate(`(() => {
    const $ = (id) => document.getElementById(id);
    const eqParts = [...document.querySelectorAll('#q-equation > *')].map((e) => e.textContent.trim());
    const prompt = $('q-prompt').textContent.trim();
    const objs = document.querySelectorAll('#q-visual .obj').length;
    const ghosts = document.querySelectorAll('#q-visual .obj.ghost').length;
    const gones = document.querySelectorAll('#q-visual .obj.gone').length;
    const cmp = [...document.querySelectorAll('#q-visual .cmp-num')].map((e) => Number(e.textContent));
    const choices = [...document.querySelectorAll('#choices .choice')].map((b) => ({
      value: Number(b.dataset.value), disabled: b.disabled, cls: b.className,
    }));
    let answer = null;
    if (eqParts.length === 5) {
      const [a, op, b, , res] = eqParts;
      if (b === '?') answer = Number(res) - Number(a);
      else if (res === '?') answer = op === '+' ? Number(a) + Number(b) : Number(a) - Number(b);
    } else if (prompt.includes('väčšie')) {
      answer = Math.max(...cmp);
    } else if (prompt.includes('menšie')) {
      answer = Math.min(...cmp);
    } else if (prompt.includes('Koľko')) {
      answer = objs;
    }
    const pips = [...document.querySelectorAll('#pips .pip')];
    const delays = [...document.querySelectorAll('#q-visual .obj')].map((e) => parseFloat(getComputedStyle(e).animationDelay) || 0);
    return {
      screen: document.body.dataset.screen,
      prompt, eqParts, objs, ghosts, gones, cmp, choices, answer,
      retry: $('qcard').dataset.retry === '1',
      counting: document.querySelectorAll('#q-visual .obj.counting').length,
      maxDelay: delays.length ? Math.max(...delays) : 0,
      pipCount: pips.length,
      pipIndex: pips.findIndex((p) => p.classList.contains('now')),
      stars: Number($('quiz-stars').textContent),
      toast: $('toast').textContent,
      toastShown: $('toast').classList.contains('show'),
      bubble: $('quiz-bubble').textContent,
      quizBubble: $('quiz-bubble').textContent,
      bigVisual: $('q-visual').classList.contains('big'),
    };
  })()`);
}

async function choiceSelector(value) {
  return `#choices .choice[data-value="${value}"]`;
}

async function assertQuestionConsistent(q, label) {
  assert.ok(q.answer !== null && Number.isFinite(q.answer), `${label}: could not derive answer from DOM: ${JSON.stringify(q)}`);
  assert.ok(q.choices.some((c) => c.value === q.answer), `${label}: answer ${q.answer} missing among choices ${JSON.stringify(q.choices)}`);
  const values = q.choices.map((c) => c.value);
  assert.equal(new Set(values).size, values.length, `${label}: duplicate choice values ${values}`);
  assert.equal(q.pipCount, 10, `${label}: expected 10 pips`);
  assert.ok(q.choices.length === 2 || q.choices.length === 4, `${label}: unexpected choice count`);

  // The visual aid must show every object the equation talks about (no missing group, no giant animation delay).
  if (q.eqParts.length === 5) {
    const [a, op, b, , res] = q.eqParts;
    if (op === '+') {
      if (b === '?') {
        assert.equal(q.objs, Number(res), `${label}: missing-number visual should show ${res} objects`);
        assert.ok(q.ghosts > 0, `${label}: missing-number visual should have ghost objects`);
        assert.equal(q.ghosts, q.answer, `${label}: ghost count should equal the missing addend`);
      } else {
        assert.equal(q.objs, Number(a) + Number(b), `${label}: add visual should show ${a}+${b} objects`);
      }
    } else if (op === '−') {
      assert.equal(q.objs, Number(a), `${label}: sub visual should show ${a} objects`);
      assert.equal(q.gones, Number(b), `${label}: sub visual should mark ${b} objects as gone`);
    }
  } else if (q.prompt.includes('Koľko')) {
    assert.equal(q.objs, q.answer, `${label}: count visual should show ${q.answer} objects`);
  } else {
    assert.equal(q.cmp.length, 2, `${label}: compare should show two numbers`);
  }
  assert.ok(q.maxDelay <= 0.8, `${label}: object animation delay too long (${q.maxDelay}s)`);
}

// Answer the current question correctly and wait until the next question (or summary).
async function answerCorrectly(q, index) {
  await tap(await choiceSelector(q.answer));
  await waitFor(
    `(() => {
      if (document.body.dataset.screen === 'summary') return true;
      const pips = [...document.querySelectorAll('#pips .pip')];
      return pips.findIndex((p) => p.classList.contains('now')) === ${index + 1};
    })()`,
    { timeout: 4000, label: `advance to question ${index + 2}` },
  );
  await sleep(200);
}

// ---------------------------------------------------------------------------
// Layout / hit-target checks for the active screen
// ---------------------------------------------------------------------------
async function collectLayout() {
  return evaluate(`(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const screen = document.querySelector('.screen.active');
    const rect = (r) => ({ l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) });
    const visible = (el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0;
    };
    const buttons = [...screen.querySelectorAll('button')].filter(visible).map((el) => ({
      label: (el.getAttribute('aria-label') || el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 28) || el.id || el.className),
      rect: rect(el.getBoundingClientRect()),
    }));
    const rects = {};
    for (const sel of ['#qcard-hack', '.qcard', '#choices', '#q-visual', '#q-equation', '#summary-reward', '.summary-actions', '#again-btn', '#play-btn', '.buddy-wrap', '.collection-grid', '#parent-stats']) {
      const el = document.querySelector(sel.replace('#qcard-hack', '#screen-quiz .qcard'));
      if (el && screen.contains(el) && visible(el)) rects[sel] = rect(el.getBoundingClientRect());
    }
    const qcard = screen.querySelector('.qcard');
    const out = {
      vw, vh, screen: document.body.dataset.screen,
      screenScrollW: screen.scrollWidth, screenScrollH: screen.scrollHeight, screenClientH: screen.clientHeight,
      docScrollW: document.documentElement.scrollWidth, docScrollH: document.documentElement.scrollHeight,
      rects, buttons,
    };
    if (qcard) {
      out.qcard = { ...rect(qcard.getBoundingClientRect()), scrollH: qcard.scrollHeight, clientH: qcard.clientHeight };
      const objs = [...qcard.querySelectorAll('.obj, .cmp-num, .eq-num')].filter(visible);
      out.qcardChildrenOut = objs
        .map((el) => ({ cls: el.className, ...rect(el.getBoundingClientRect()) }))
        .filter((r) => r.l < -1 || r.t < -1 || r.r > vw + 1 || r.b > vh + 1);
    }
    return out;
  })()`);
}

function assertLayout(layout, label, { expectNoScroll = true } = {}) {
  const { vw, vh, screen, buttons, rects, qcard } = layout;
  assert.ok(vw > 0 && vh > 0, `${label}: bad viewport`);
  assert.ok(layout.docScrollW <= vw + 1, `${label}: horizontal overflow (doc ${layout.docScrollW} > ${vw})`);
  assert.ok(layout.screenScrollW <= vw + 1, `${label}: screen horizontal overflow (${layout.screenScrollW} > ${vw})`);
  if (expectNoScroll) {
    assert.ok(layout.screenScrollH <= vh + 2, `${label}: screen needs vertical scroll (${layout.screenScrollH} > ${vh})`);
  }
  for (const b of buttons) {
    assert.ok(b.rect.h >= 44, `${label}: tap target too short (${b.rect.h}px): ${b.label}`);
    assert.ok(b.rect.w >= 44, `${label}: tap target too narrow (${b.rect.w}px): ${b.label}`);
    assert.ok(b.rect.t >= -1 && b.rect.b <= vh + 1, `${label}: button outside viewport vertically: ${b.label} ${JSON.stringify(b.rect)} vh=${vh}`);
    assert.ok(b.rect.l >= -1 && b.rect.r <= vw + 1, `${label}: button outside viewport horizontally: ${b.label} ${JSON.stringify(b.rect)} vw=${vw}`);
  }
  if (qcard) {
    assert.ok(qcard.scrollH <= qcard.clientH + 3, `${label}: question card content clipped (${qcard.scrollH} > ${qcard.clientH})`);
    assert.equal((layout.qcardChildrenOut || []).length, 0, `${label}: question card children outside viewport: ${JSON.stringify(layout.qcardChildrenOut)}`);
    if (rects['#choices']) {
      const ch = rects['#choices'];
      // Portrait: stacked (choices below the card). Landscape: side by side.
      const stacked = qcard.b <= ch.t + 2;
      const sideBySide = qcard.r <= ch.l + 2;
      assert.ok(stacked || sideBySide, `${label}: qcard and choices overlap (qcard ${JSON.stringify(qcard)} choices ${JSON.stringify(ch)})`);
    }
  }
}

// ---------------------------------------------------------------------------
// Test run
// ---------------------------------------------------------------------------
let failed = false;
try {
  step('1 · Prvé načítanie: výber kamaráta');
  await setViewport(768, 1024);
  await goto(BASE);
  await evaluate(`localStorage.clear()`);
  await reloadApp();
  await waitScreen('buddy');
  assert.equal(await evaluate(`document.querySelectorAll('.buddy-opt').length`), 4, 'should offer 4 buddies');
  assert.equal(await evaluate(`document.getElementById('buddy-back').hidden`), true, 'back hidden on first run');
  const buddyLayout = await collectLayout();
  assertLayout(buddyLayout, 'buddy picker 768x1024');
  await shot('01-buddy-picker');

  step('2 · Výber kamaráta → domov');
  await tap('.buddy-opt[data-id="unicorn"]');
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-buddy').textContent.trim()`), '🦄');
  assert.equal(await evaluate(`document.getElementById('home-stars').textContent`), '0');
  assert.equal(await evaluate(`document.getElementById('home-level').textContent`), 'Úroveň 1 · Prvé kroky');
  assert.equal(await evaluate(`document.getElementById('home-progress').style.width`), '0%');
  const st0 = await readState();
  assert.equal(st0.buddy, 'unicorn');
  assert.equal(st0.stars, 0);
  const homeLayout = await collectLayout();
  assertLayout(homeLayout, 'home 768x1024');
  await shot('02-home-portrait');

  step('3 · Kolo 1: zlé odpovede, nápoveda, správne odpovede');
  await tap('#play-btn');
  await waitScreen('quiz');
  let q = await probeQuestion();
  await assertQuestionConsistent(q, 'Q1');
  const round1Answers = [q.answer];
  assert.equal(q.pipIndex, 0);
  assert.equal(q.pipCount, 10);
  assert.equal(q.stars, 0);
  assert.ok(q.bigVisual, 'count question visual should use big objects');
  const quizPortrait = await collectLayout();
  assertLayout(quizPortrait, 'quiz 768x1024 (count)');
  await shot('03-quiz-portrait-count');

  // Q1: one wrong answer, then the right one → no star
  const wrong1 = q.choices.find((c) => c.value !== q.answer).value;
  await tap(await choiceSelector(wrong1));
  let qAfterWrong = await probeQuestion();
  let wrongBtn = qAfterWrong.choices.find((c) => c.value === wrong1);
  assert.ok(wrongBtn.disabled, 'wrong choice must be disabled');
  assert.ok(wrongBtn.cls.includes('wrong'), 'wrong choice must be marked wrong');
  assert.ok(qAfterWrong.toastShown, 'feedback toast should be visible after wrong answer');
  assert.equal(qAfterWrong.screen, 'quiz');
  assert.equal(qAfterWrong.stars, 0);
  await tap(await choiceSelector(q.answer));
  await waitFor(`(() => { const p = [...document.querySelectorAll('#pips .pip')]; return document.body.dataset.screen === 'summary' || p.findIndex(x => x.classList.contains('now')) === 1; })()`, { timeout: 4000, label: 'advance after corrected Q1' });
  await sleep(200);
  let st1 = await readState();
  assert.equal(st1.stars, 0, 'wrong-then-correct gives no star');
  assert.equal(st1.totalAnswered, 1);
  assert.equal(st1.totalCorrect, 0);
  assert.equal(st1.roundsPlayed, 1);

  // Q2: two wrong answers → hint appears on the correct choice, then tap it
  q = await probeQuestion();
  await assertQuestionConsistent(q, 'Q2');
  round1Answers.push(q.answer);
  assert.equal(q.pipIndex, 1);
  const wrongVals = q.choices.filter((c) => c.value !== q.answer).map((c) => c.value).slice(0, 2);
  await tap(await choiceSelector(wrongVals[0]));
  await tap(await choiceSelector(wrongVals[1]));
  const hinted = await probeQuestion();
  const correctBtn = hinted.choices.find((c) => c.value === q.answer);
  assert.ok(correctBtn.cls.includes('hinted'), 'correct choice should be hinted after two misses');
  // Count-along: after two misses the objects light up one by one and the voice counts them.
  await sleep(950);
  const teachState = await probeQuestion();
  assert.ok(teachState.counting >= 1, `count-along should highlight objects one by one (counting=${teachState.counting})`);
  await shot('03b-quiz-hint');
  await tap(await choiceSelector(q.answer));
  await waitFor(`(() => { const p = [...document.querySelectorAll('#pips .pip')]; return document.body.dataset.screen === 'summary' || p.findIndex(x => x.classList.contains('now')) === 2; })()`, { timeout: 4000, label: 'advance after Q2' });
  await sleep(200);
  st1 = await readState();
  assert.equal(st1.stars, 0);
  assert.equal(st1.totalAnswered, 2);
  assert.equal(st1.totalCorrect, 0);

  // Q3..Q10 correct on the first try → 8 stars, still level 1 (8 < 10).
  // Missed Q1 (slot 0) must come back as a similar counting question at slot 3;
  // missed Q2 (slot 1) at slot 4 — and retries never chain further.
  for (let i = 2; i < 10; i++) {
    q = await probeQuestion();
    await assertQuestionConsistent(q, `Q${i + 1}`);
    assert.equal(q.pipIndex, i, `expected pip ${i}`);
    assert.equal(q.retry, i === 3 || i === 4, `Q${i + 1} retry flag should be ${i === 3 || i === 4}`);
    if (q.retry) assert.ok(q.prompt.includes('Koľko'), `retry Q${i + 1} should practise counting`);
    round1Answers.push(q.answer);
    await answerCorrectly(q, i);
  }
  // All 10 counting examples in one round are different: counts 1..10 exactly once,
  // even after the two retries replaced planned slots.
  assert.equal(new Set(round1Answers).size, 10, `round 1 repeated a count: ${round1Answers.join(',')}`);
  assert.deepEqual([...round1Answers].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await waitScreen('summary');
  let st = await readState();
  assert.equal(st.stars, 8, 'round 1 should earn 8 stars');
  assert.equal(st.totalAnswered, 10);
  assert.equal(st.totalCorrect, 8);
  assert.equal(st.bestCombo, 8);
  assert.equal(await evaluate(`document.getElementById('summary-earned').textContent`), '+8');
  assert.equal(await evaluate(`document.getElementById('summary-reward').hidden`), true, 'no level-up at 8 stars');
  assert.equal(await evaluate(`document.getElementById('summary-buddy').hidden`), false, 'buddy shown when no reward');
  assert.ok((await evaluate(`document.getElementById('summary-title').textContent`)).includes('Skvelá práca'), 'summary title for 8 stars');
  assert.ok((await evaluate(`document.getElementById('summary-progress-label').textContent`)).includes('2 ⭐'), '2 stars to next level');
  const summaryLayout = await collectLayout();
  assertLayout(summaryLayout, 'summary 768x1024 (no reward)');
  await shot('04-summary-no-reward');

  step('4 · Kolo 2: všetko správne → level up a nová samolepka');
  await tap('#again-btn');
  await waitScreen('quiz');
  for (let i = 0; i < 10; i++) {
    q = await probeQuestion();
    await assertQuestionConsistent(q, `round2 Q${i + 1}`);
    assert.equal(q.pipIndex, i);
    await answerCorrectly(q, i);
  }
  await waitScreen('summary');
  st = await readState();
  assert.equal(st.stars, 18);
  assert.equal(st.totalAnswered, 20);
  assert.equal(st.totalCorrect, 18);
  assert.equal(st.roundsPlayed, 2);
  assert.equal(await evaluate(`document.getElementById('summary-earned').textContent`), '+10');
  assert.equal(await evaluate(`document.getElementById('summary-reward').hidden`), false, 'level-up reward visible');
  assert.equal(await evaluate(`document.getElementById('reward-emoji').textContent`), '🐰');
  assert.equal(await evaluate(`document.getElementById('reward-name').textContent`), 'Zajačik');
  assert.ok((await evaluate(`document.getElementById('reward-level').textContent`)).includes('Úroveň 2 · Počítadlo'));
  assert.ok((await evaluate(`document.getElementById('summary-title').textContent`)).includes('Nová úroveň'));
  const rewardLayout = await collectLayout();
  assertLayout(rewardLayout, 'summary 768x1024 (reward)');
  await shot('05-summary-reward');

  step('5 · Domov po level-upe, zbierka');
  await tap('#summary-home');
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-stars').textContent`), '18');
  assert.equal(await evaluate(`document.getElementById('home-level').textContent`), 'Úroveň 2 · Počítadlo');
  assert.equal(await evaluate(`document.getElementById('collection-count').textContent`), '2/12');
  assert.ok((await evaluate(`document.getElementById('home-streak').textContent`)).startsWith('🔥 1 deň'));
  assert.equal(await evaluate(`document.getElementById('home-progress').style.width`), '80%');
  await tap('#collection-btn');
  await waitScreen('collection');
  const coll = await evaluate(`(() => ({
    pill: document.getElementById('collection-pill').textContent,
    total: document.querySelectorAll('#collection-grid .sticker').length,
    unlocked: document.querySelectorAll('#collection-grid .sticker.unlocked').length,
    locked: document.querySelectorAll('#collection-grid .sticker.locked').length,
    names: [...document.querySelectorAll('#collection-grid .sticker.unlocked .st-name')].map(e => e.textContent),
  }))()`);
  assert.deepEqual({ pill: coll.pill, total: coll.total, unlocked: coll.unlocked, locked: coll.locked, names: coll.names }, {
    pill: '2/12', total: 12, unlocked: 2, locked: 10, names: ['Kuriatko', 'Zajačik'],
  });
  const collLayout = await collectLayout();
  assertLayout(collLayout, 'collection 768x1024');
  await shot('06-collection');
  await tap('.sticker.unlocked[data-i="1"]');
  const boing = await evaluate(`document.querySelector('.sticker.unlocked[data-i="1"]').classList.contains('boing')`);
  assert.equal(boing, true, 'tapping a sticker animates it');
  await tap('#collection-back');
  await waitScreen('home');

  step('6 · Obnovenie stránky (localStorage) + service worker cache');
  await reloadApp();
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-stars').textContent`), '18');
  assert.equal(await evaluate(`document.getElementById('home-level').textContent`), 'Úroveň 2 · Počítadlo');
  assert.equal(await evaluate(`document.getElementById('home-buddy').textContent.trim()`), '🦄');
  const swInfo = await evaluate(`(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false };
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((res) => setTimeout(() => res(null), 4000)),
    ]);
    const keys = await caches.keys();
    let cached = false;
    if (keys.includes('pocitajko-v1')) {
      const cache = await caches.open('pocitajko-v1');
      cached = !!(await cache.match('./index.html')) && !!(await cache.match('./js/app.js'));
    }
    return { supported: true, active: !!reg, keys, cached };
  })()`);
  assert.equal(swInfo.supported, true);
  assert.equal(swInfo.active, true, 'service worker should be active');
  assert.ok(swInfo.keys.includes('pocitajko-v1'), 'cache bucket should exist');
  assert.equal(swInfo.cached, true, 'app shell should be cached for offline use');

  step('7 · Rodičovská zóna: brána, štatistiky, reset');
  await tap('#parent-open');
  await waitScreen('parent');
  assert.equal(await evaluate(`document.getElementById('parent-gate').hidden`), false);
  assert.equal(await evaluate(`document.getElementById('parent-stats').hidden`), true);
  await evaluate(`(() => { const i = document.getElementById('parent-answer'); i.value = '54'; })()`);
  await tap('#parent-submit');
  assert.equal(await evaluate(`document.getElementById('parent-err').hidden`), false, 'wrong gate answer shows error');
  assert.equal(await evaluate(`document.getElementById('parent-stats').hidden`), true);
  await evaluate(`(() => { const i = document.getElementById('parent-answer'); i.value = '56'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await sleep(150);
  assert.equal(await evaluate(`document.getElementById('parent-stats').hidden`), false, 'correct gate answer opens stats');
  const statsText = await evaluate(`document.getElementById('stats-grid').textContent`);
  assert.ok(statsText.includes('18'), 'stats show total stars');
  assert.ok(statsText.includes('2 · Počítadlo'), `stats should show the level name: ${statsText}`);
  assert.ok(statsText.includes('20'), 'stats show answered count');
  assert.ok(statsText.includes('90 %'), 'stats show first-try accuracy (18/20)');
  const typeText = await evaluate(`document.getElementById('type-grid').textContent`);
  assert.ok(typeText.includes('Počítanie'), `type stats should list counting: ${typeText}`);
  assert.ok(typeText.includes('18/20'), `type stats should show 18/20: ${typeText}`);
  assert.ok(typeText.includes('90 %'), `type stats should show 90 %: ${typeText}`);
  const installTip = await evaluate(`document.getElementById('install-tip').textContent`);
  assert.ok(installTip.includes('Pridať na plochu'), 'iPad install hint should be visible');
  const parentLayout = await collectLayout();
  assertLayout(parentLayout, 'parent 768x1024');
  await shot('07-parent');

  await tap('#reset-btn');
  assert.equal(await evaluate(`document.getElementById('reset-btn').textContent`), 'Naozaj? Klikni znova');
  assert.equal(await evaluate(`document.getElementById('reset-btn').classList.contains('armed')`), true);
  await tap('#reset-btn');
  await sleep(150);
  assert.equal(await evaluate(`document.getElementById('reset-btn').classList.contains('armed')`), false);
  const afterReset = await readState();
  assert.equal(afterReset.stars, 0);
  assert.equal(afterReset.totalAnswered, 0);
  assert.equal(afterReset.roundsPlayed, 0);
  assert.equal(afterReset.buddy, 'unicorn', 'reset keeps the chosen buddy');
  assert.ok((await evaluate(`document.getElementById('stats-grid').textContent`)).includes('0'));
  assert.ok((await evaluate(`document.getElementById('type-grid').textContent`)).includes('Zatiaľ žiadne príklady'), 'type stats reset with progress');
  await tap('#parent-back');
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-stars').textContent`), '0');
  assert.equal(await evaluate(`document.getElementById('home-level').textContent`), 'Úroveň 1 · Prvé kroky');

  step('8 · Zvuk, zmena kamaráta');
  assert.equal(await evaluate(`document.getElementById('sound-toggle').textContent`), '🔊');
  await tap('#sound-toggle');
  assert.equal(await evaluate(`document.getElementById('sound-toggle').textContent`), '🔇');
  assert.equal((await readState()).soundOn, false);
  await tap('#sound-toggle');
  assert.equal(await evaluate(`document.getElementById('sound-toggle').textContent`), '🔊');
  assert.equal((await readState()).soundOn, true);

  await tap('#home-buddy');
  await waitScreen('buddy');
  assert.equal(await evaluate(`document.getElementById('buddy-back').hidden`), false, 'back visible when changing buddy');
  await tap('.buddy-opt[data-id="panda"]');
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-buddy').textContent.trim()`), '🐼');
  assert.equal((await readState()).buddy, 'panda');

  step('8b · Úroveň 2: počítanie do 20, 10 rôznych príkladov, layout v oboch orientáciách');
  await setState({ stars: 10, buddy: 'panda' });
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-level').textContent`), 'Úroveň 2 · Počítadlo');
  await tap('#play-btn');
  await waitScreen('quiz');
  const answers2 = [];
  let landscapeChecked = false;
  for (let i = 0; i < 10; i++) {
    q = await probeQuestion();
    await assertQuestionConsistent(q, `level2 Q${i + 1}`);
    assert.equal(q.eqParts.length, 0, 'level 2 shows counting questions only');
    assert.ok(q.answer >= 5 && q.answer <= 20, `level 2 count out of range: ${q.answer}`);
    assert.equal(q.objs, q.answer, 'counting visual shows exactly the answer');
    assert.equal(q.retry, false);
    answers2.push(q.answer);
    assertLayout(await collectLayout(), `quiz 768x1024 level2 Q${i + 1} (count=${q.answer})`);
    if (!landscapeChecked && q.answer >= 12) {
      landscapeChecked = true;
      await setViewport(1024, 768);
      await sleep(220);
      assertLayout(await collectLayout(), `quiz 1024x768 level2 count=${q.answer}`);
      await shot('10b-level2-landscape');
      await setViewport(768, 1024);
      await sleep(220);
    }
    if (i === 0) await shot('10a-level2-portrait');
    await answerCorrectly(q, i);
  }
  assert.equal(new Set(answers2).size, 10, `level 2 round repeated a count: ${answers2.join(',')}`);
  assert.ok(answers2.some((a) => a > 10), 'level 2 round should include counts above 10');
  await waitScreen('summary');
  assert.equal(await evaluate(`document.getElementById('summary-earned').textContent`), '+10');
  await tap('#summary-home');
  await waitScreen('home');

  step('9 · Vyššia úroveň (3): príklady s rovnicou, landscape 1024×768, level-up na 4');
  await setViewport(1024, 768);
  await setState({ stars: 20, buddy: 'panda' });
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-level').textContent`), 'Úroveň 3 · Sčítanie do 6');
  const homeLandscape = await collectLayout();
  assertLayout(homeLandscape, 'home 1024x768');
  await shot('08-home-landscape');

  await tap('#play-btn');
  await waitScreen('quiz');
  q = await probeQuestion();
  assert.equal(q.eqParts.length, 5, 'level 3 must show an equation');
  assert.equal(q.eqParts[1], '+');
  assert.equal(q.eqParts[3], '=');
  assert.ok(q.choices.length === 4, 'add questions have 4 choices');
  await assertQuestionConsistent(q, 'level3 Q1');
  const quizLandscape = await collectLayout();
  assertLayout(quizLandscape, 'quiz 1024x768 (equation)');
  assert.ok(quizLandscape.rects['.qcard'].h > 200, 'qcard should fill left column');
  assert.ok(quizLandscape.rects['#choices'].h > 200, 'choices should fill right column');
  await shot('09-quiz-landscape');

  for (let i = 0; i < 10; i++) {
    if (i > 0) {
      q = await probeQuestion();
      await assertQuestionConsistent(q, `level3 Q${i + 1}`);
    }
    assert.equal(q.pipIndex, i);
    await answerCorrectly(q, i);
  }
  await waitScreen('summary');
  st = await readState();
  assert.equal(st.stars, 30);
  assert.equal(await evaluate(`document.getElementById('summary-reward').hidden`), false);
  assert.equal(await evaluate(`document.getElementById('reward-emoji').textContent`), '🐶');
  assert.equal(await evaluate(`document.getElementById('reward-name').textContent`), 'Šteniatko');
  assert.ok((await evaluate(`document.getElementById('reward-level').textContent`)).includes('Úroveň 4 · Sčítanie do 10'));
  const summaryLandscape = await collectLayout();
  assertLayout(summaryLandscape, 'summary 1024x768 (reward)');
  await shot('10-summary-landscape');

  step('10 · Úroveň 4 portrait 768×1024 + koniec kola cez domov');
  await setViewport(768, 1024);
  await sleep(250);
  await tap('#again-btn');
  await waitScreen('quiz');
  q = await probeQuestion();
  assert.equal(q.eqParts.length, 5);
  await assertQuestionConsistent(q, 'level4 Q1');
  const quiz4 = await collectLayout();
  assertLayout(quiz4, 'quiz 768x1024 (level 4)');
  await shot('11-quiz-portrait-eq');

  // Child protection: leaving mid-round asks first, and continuing keeps the same question.
  await tap('#quiz-home');
  await sleep(150);
  assert.equal(await evaluate(`document.getElementById('quit-modal').hidden`), false, 'home mid-round asks before leaving');
  assert.equal(await screenName(), 'quiz', 'still on quiz while the quit modal is open');
  const quitLayout = await collectLayout();
  assertLayout(quitLayout, 'quit modal 768x1024');
  await shot('11b-quit-modal');
  await tap('#quit-continue');
  await sleep(150);
  assert.equal(await evaluate(`document.getElementById('quit-modal').hidden`), true);
  assert.equal(await screenName(), 'quiz');
  const qAgain = await probeQuestion();
  assert.equal(qAgain.pipIndex, 0, 'continuing keeps the same question');
  await tap('#quiz-home');
  await sleep(150);
  await tap('#quit-leave');
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-stars').textContent`), '30');
  assert.equal(await evaluate(`document.getElementById('home-buddy').textContent.trim()`), '🐼');

  step('11 · Maximum: level 12, plná zbierka');
  await setState({ stars: 115, buddy: 'panda' });
  await waitScreen('home');
  assert.equal(await evaluate(`document.getElementById('home-level').textContent`), 'Úroveň 12 · Hviezdny majster');
  assert.equal(await evaluate(`document.getElementById('home-progress').style.width`), '100%');
  assert.ok((await evaluate(`document.getElementById('home-progress-label').textContent`)).includes('hviezdny majster'));
  const homeMax = await collectLayout();
  assertLayout(homeMax, 'home max 768x1024');
  await shot('12-home-max');
  await tap('#collection-btn');
  await waitScreen('collection');
  assert.equal(await evaluate(`document.getElementById('collection-pill').textContent`), '12/12');
  assert.equal(await evaluate(`document.querySelectorAll('#collection-grid .sticker.unlocked').length`), 12);
  const collMax = await collectLayout();
  assertLayout(collMax, 'collection max 768x1024');
  await shot('13-collection-max');

  step('12 · Konfety pod obsah, žiadne chyby v konzole');
  const zIndexes = await evaluate(`({ confetti: Number(getComputedStyle(document.getElementById('confetti')).zIndex), app: Number(getComputedStyle(document.getElementById('app')).zIndex) })`);
  assert.ok(zIndexes.confetti < zIndexes.app, `confetti must sit behind the UI (confetti=${zIndexes.confetti}, app=${zIndexes.app})`);
  assert.deepEqual(pageErrors, [], `page errors: ${JSON.stringify(pageErrors, null, 2)}`);

  console.log(`\n✅ UI E2E passed (${steps.length} sections)`);
} catch (err) {
  failed = true;
  console.error(`\n❌ UI E2E failed: ${err.message}\n${err.stack || ''}`);
  if (pageErrors.length) console.error('Page errors:', pageErrors);
} finally {
  cdp.close();
  chrome.kill('SIGTERM');
  server.close();
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
  console.log(`\nScreenshots: ${SHOTS}`);
  if (failed) process.exitCode = 1;
}
