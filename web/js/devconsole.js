// StudyPro — hidden dev console (unlock: 7 taps on the "AI SMART STUDY" brand tag).
// Bridge to a real OpenCode headless server (PC / Termux-Ubuntu on this device) + local study commands.
// The APK itself contains NO OpenCode — this console talks to YOUR own `opencode serve`.
import { store } from './store.js';

const CFG_KEY = 'studypro.opencode.v1';
const UNLOCK_KEY = 'studypro.devConsole.v1';
const $ = (s) => document.querySelector(s);

const defaults = () => ({ base: 'http://127.0.0.1:4096', user: 'opencode', pass: '', agent: 'build', dir: '', sessionId: null });
function loadCfg() { try { return { ...defaults(), ...JSON.parse(localStorage.getItem(CFG_KEY) || '{}') }; } catch { return defaults(); } }
function saveCfg(c) { try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch { /* ignore */ } }
export const isUnlocked = () => localStorage.getItem(UNLOCK_KEY) === '1';
const setUnlocked = (v) => localStorage.setItem(UNLOCK_KEY, v ? '1' : '0');

function out(text, cls = '') {
  const d = document.createElement('div');
  d.className = 'dev-line' + (cls ? ' ' + cls : '');
  d.textContent = text;
  const box = $('#devOut');
  box.appendChild(d);
  box.scrollTop = box.scrollHeight;
  return d;
}
function infoLine() {
  const c = loadCfg();
  out(`bridge: ${c.base} · agent: ${c.agent}${c.dir ? ' · dir: ' + c.dir : ''}${c.sessionId ? ' · session: ' + c.sessionId.slice(0, 12) + '…' : ''}${c.pass ? ' · auth: set' : ' · auth: (no password)'}`, 'dev-dim');
}
function help() {
  [
    'COMMANDS', 
    '/help                — this list',
    '/ping                — check OpenCode server (GET /global/health)',
    '<anything else>      — send to OpenCode agent (waits for full reply)',
    '/plan <prompt>       — same, via read-only plan agent',
    '/build <prompt>      — same, via build agent (default)',
    '/config              — show bridge config (password masked)',
    '/config <url> [user] [password]  — point at your opencode serve',
    '/dir <path>          — scope agent to a directory (X-Opencode-Directory)',
    '/agent <build|plan>  — default agent',
    '/session new|list    — manage OpenCode sessions',
    '/lock                — hide & lock this console again',
    '/clear               — clear the screen',
    'LOCAL (always works, even offline)',
    'stats                — your solved/correct/accuracy',
    'streak               — current streak + best',
    'pyq <keyword>        — search the 126 real PYQs (top 5)',
    'cache                — AI cache size · cache clear — empty it',
    'mistakes             — mistake notebook size',
    'NOTE: the console runs YOUR OpenCode with FULL agent power on',
    '      YOUR machine/Termux. Keep `opencode serve` on 127.0.0.1',
    '      and always set OPENCODE_SERVER_PASSWORD.',
  ].forEach(l => out(l, 'dev-dim'));
}

function basicAuth(user, pass) {
  const raw = `${user}:${pass}`;
  try { return btoa(raw); } catch { return btoa(unescape(encodeURIComponent(raw))); }
}
async function ocFetch(path, { method = 'GET', body, timeoutMs = 180000 } = {}) {
  const c = loadCfg();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (c.pass) headers['Authorization'] = 'Basic ' + basicAuth(c.user, c.pass);
    if (c.dir) headers['X-Opencode-Directory'] = c.dir;
    const res = await fetch(c.base.replace(/\/+$/, '') + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal,
    });
    let text = '';
    try { text = await res.text(); } catch { /* empty */ }
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-json (e.g. 204) */ }
    return { ok: res.ok, status: res.status, json, text };
  } finally { clearTimeout(timer); }
}
async function ocEnsureSession() {
  const c = loadCfg();
  if (c.sessionId) return c.sessionId;
  const res = await ocFetch('/session', { method: 'POST', body: {}, timeoutMs: 15000 });
  if (!res.ok || !res.json || !res.json.id) {
    throw new Error(`session create failed (HTTP ${res.status}) ${String(res.text || '').slice(0, 140)}`);
  }
  c.sessionId = res.json.id;
  saveCfg(c);
  return c.sessionId;
}
function printMessagePayload(json) {
  // POST /session/:id/message returns { info, parts } (some versions: array)
  let payload = json;
  if (Array.isArray(payload)) payload = payload[payload.length - 1];
  const parts = (payload && payload.parts) || [];
  const texts = parts.filter(p => p && p.type === 'text' && (p.text || p.content)).map(p => p.text ?? p.content);
  if (texts.length) texts.forEach(t => out(String(t)));
  else out('(agent replied with no text parts — check the OpenCode side)', 'dev-dim');
}
async function ocSend(prompt, agentOverride) {
  const c = loadCfg();
  const agent = agentOverride || c.agent || 'build';
  const pending = out(`⏳ OpenCode (${agent}) working… (can take a minute for code tasks)`, 'dev-warn');
  const t0 = Date.now();
  try {
    const sid = await ocEnsureSession();
    const res = await ocFetch(`/session/${sid}/message`, {
      method: 'POST',
      body: { agent, parts: [{ type: 'text', text: prompt }] },
    });
    pending.remove();
    if (res.status === 401) { out('❌ 401 — OpenCode password galat hai. /config <url> <user> <password> try karo.', 'dev-err'); return; }
    if (!res.ok) { out(`❌ OpenCode HTTP ${res.status}: ${String(res.text || '').slice(0, 300)}`, 'dev-err'); return; }
    out(`— ${((Date.now() - t0) / 1000).toFixed(1)}s —`, 'dev-dim');
    printMessagePayload(res.json);
  } catch (e) {
    pending.remove();
    const msg = String((e && e.message) || e);
    if (/aborted/i.test(msg)) out('⏱️ timed out after 3 min — task is long; check `opencode serve` logs, or split it with /plan.', 'dev-err');
    else out(`❌ OpenCode tak nahi pahunch paaya: ${msg}`, 'dev-err'), out('Start it first:  Termux/Ubuntu/PC →  OPENCODE_SERVER_PASSWORD=… opencode serve --port 4096', 'dev-dim');
  }
}

async function runCommand(raw) {
  const line = String(raw || '').trim();
  if (!line) return;
  out('studypro $ ' + line, 'dev-echo');
  const [head, ...restParts] = line.split(/\s+/);
  const rest = restParts.join(' ').trim();
  const cmd = head.toLowerCase();

  if (cmd === '/help' || cmd === 'help') return help();
  if (cmd === '/clear' || cmd === 'clear') { $('#devOut').innerHTML = ''; return; }
  if (cmd === '/lock' || cmd === 'lock') { setUnlocked(false); hideConsole(); toastUnavailable(); return; }
  if (cmd === '/ping') {
    const res = await ocFetch('/global/health', { timeoutMs: 5000 }).catch(e => ({ ok: false, status: 0, text: String(e) }));
    if (res.ok) out(`✅ OpenCode healthy — ${JSON.stringify(res.json || {}).slice(0, 120)}`, 'dev-ok');
    else if (res.status === 401) out('✅/❌ Server zinda hai par password galat (401). /config se sahi password do.', 'dev-warn');
    else out(`❌ unreachable (HTTP ${res.status}). Is device par chala do: OPENCODE_SERVER_PASSWORD=… opencode serve --port 4096`, 'dev-err');
    return;
  }
  if (cmd === '/config') {
    const c = loadCfg();
    if (!rest) { out(`base: ${c.base}\nuser: ${c.user}\npass: ${c.pass ? 'set (length ' + c.pass.length + ')' : '(none)'}\nagent: ${c.agent}\ndir: ${c.dir || '(server default)'}\nsession: ${c.sessionId || '(none yet)'}`, 'dev-dim'); return; }
    const parts = rest.split(/\s+/);
    c.base = parts[0];
    if (parts[1]) c.user = parts[1];
    if (parts.length > 2) c.pass = parts.slice(2).join(' ');
    c.sessionId = null; // fresh server/identity
    saveCfg(c);
    out('✅ bridge config saved (session reset). Try /ping', 'dev-ok');
    return;
  }
  if (cmd === '/dir') { const c = loadCfg(); c.dir = rest; saveCfg(c); out(rest ? `✅ agent directory → ${rest}` : '✅ directory header cleared', 'dev-ok'); return; }
  if (cmd === '/agent') { const c = loadCfg(); const v = rest.toLowerCase(); if (!/^(build|plan)$/.test(v)) { out('usage: /agent build  |  /agent plan', 'dev-warn'); return; } c.agent = v; saveCfg(c); out(`✅ default agent → ${v}`, 'dev-ok'); return; }
  if (cmd === '/session') {
    const c = loadCfg();
    if (rest === 'new') { c.sessionId = null; saveCfg(c); out('✅ next prompt opens a fresh session', 'dev-ok'); return; }
    if (rest === 'list') { const res = await ocFetch('/session', { timeoutMs: 8000 }); if (!res.ok) { out(`❌ HTTP ${res.status}`, 'dev-err'); return; } const list = Array.isArray(res.json) ? res.json : (res.json?.sessions || []); list.slice(0, 10).forEach(s => out(`• ${s.id}  ${s.title || ''}  ${s.time?.updated ? new Date(s.time.updated).toLocaleString() : ''}`, 'dev-dim')); if (!list.length) out('(no sessions)', 'dev-dim'); return; }
    infoLine(); return;
  }
  if (cmd === '/plan' && rest) return ocSend(rest, 'plan');
  if (cmd === '/build' && rest) return ocSend(rest, 'build');

  // ---- local study commands (work offline) ----
  if (cmd === 'stats') { const s = store.state.stats; const acc = s.solved ? Math.round((s.correct / s.solved) * 100) : 0; out(`solved: ${s.solved} · correct: ${s.correct} · accuracy: ${acc}% · points: ${s.points}`, 'dev-ok'); return; }
  if (cmd === 'streak') { out(`current streak: ${store.state.stats.streak} days · best: ${store.state.stats.bestStreak} · freezes used: ${store.state.stats.freezesUsed || 0}`, 'dev-ok'); return; }
  if (cmd === 'cache') {
    if (rest === 'clear') { const n = (() => { try { const raw = localStorage.getItem('studypro.aicache.v1') || '{}'; const k = Object.keys(JSON.parse(raw)).length; localStorage.removeItem('studypro.aicache.v1'); return k; } catch { return 0; } })(); out(`✅ cleared ${n} cached AI answer(s)`, 'dev-ok'); return; }
    try { const k = Object.keys(JSON.parse(localStorage.getItem('studypro.aicache.v1') || '{}')).length; out(`AI cache: ${k} answer(s) on this device — 'cache clear' to empty`, 'dev-ok'); } catch { out('AI cache: 0', 'dev-ok'); }
    return;
  }
  if (cmd === 'mistakes') { out(`mistake notebook: ${store.state.mistakes.length} item(s)`, 'dev-ok'); return; }
  if (cmd === 'pyq' && rest) {
    const bank = (window.StudyPro && window.StudyPro.pyqs) ? window.StudyPro.pyqs : [];
    const q = rest.toLowerCase();
    const hits = bank.filter(x => (x.question || '').toLowerCase().includes(q) || (x.topic || '').toLowerCase().includes(q) || (x.subject || '').toLowerCase().includes(q)).slice(0, 5);
    if (!hits.length) { out(`no PYQ matching "${rest}" in the real bank (${bank.length} loaded)`, 'dev-dim'); return; }
    hits.forEach((x, i) => out(`${i + 1}. [${x.exam} ${x.year || ''}] ${x.question}`, 'dev-ok'));
    return;
  }

  // ---- default: send to OpenCode ----
  return ocSend(line);
}
function toastUnavailable() { /* dev console hides itself; toast optional */ const t = $('#toast'); if (t) { t.textContent = '🔒 Dev console locked'; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 1800); } }

export function showConsole() { const o = $('#devConsole'); o.classList.remove('hidden'); const outBox = $('#devOut'); if (!outBox.childElementCount) { out('StudyPro dev console — hidden power tool. /help for commands.', 'dev-ok'); infoLine(); } setTimeout(() => $('#devInput').focus(), 60); }
export function hideConsole() { $('#devConsole').classList.add('hidden'); }

export function initDevConsole() {
  const overlay = $('#devConsole');
  if (!overlay) return;
  $('#devClose').addEventListener('click', hideConsole);
  $('#devForm').addEventListener('submit', (e) => { e.preventDefault(); const inp = $('#devInput'); const v = inp.value; inp.value = ''; runCommand(v); });

  // 7-tap unlock on the brand tag (within 2.5s window)
  const tag = document.querySelector('.brand-tag');
  if (tag) {
    let taps = [];
    tag.style.cursor = 'default';
    tag.addEventListener('click', () => {
      const now = Date.now();
      taps = taps.filter(t => now - t < 2500);
      taps.push(now);
      if (taps.length >= 7) {
        taps = [];
        if (isUnlocked()) { setUnlocked(false); hideConsole(); toastUnavailable(); }
        else { setUnlocked(true); const t = $('#toast'); if (t) { t.textContent = '🔓 Dev console unlocked'; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 1600); } showConsole(); }
      } else if (taps.length >= 4) {
        const t = $('#toast'); if (t) { t.textContent = `${7 - taps.length} taps to dev console…`; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 900); }
      }
    });
  }
  window.StudyPro = Object.assign(window.StudyPro || {}, { devConsole: { show: showConsole, hide: hideConsole, isUnlocked } });
}
