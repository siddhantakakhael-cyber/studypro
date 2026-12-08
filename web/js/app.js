// StudyPro — app boot, router and all screens
import { store } from './store.js';
import { applyI18n } from './i18n.js';
import { getCurrentAffairs, getPYQs, askAI, aiIsLive, classifyQuestion, clearAICache, aiCacheSize, testAIConnection } from './api.js';
import { EXAMS, SUBJECTS } from './data/exams.js';
import { NOTES } from './data/notes.js';
import { VOCAB, MOTIVATION } from './data/vocab.js';
import { startQuiz, wireQuizChrome, escapeHTML } from './quiz.js';
import { initDevConsole } from './devconsole.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const state = {
  pyqs: [],
  ca: null,
  caSource: 'offline',
  pyqPage: 0,
  pyqFiltered: [],
  examFilter: 'All',
  chatHistory: [],
  deferredPrompt: null,
};

/* ================= Toast & banner ================= */
let toastTimer = null;
export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); }, 3200);
}
function netBanner(online) {
  const el = $('#netBanner');
  if (online) { el.classList.add('hidden'); }
  else { el.textContent = '⚡ You are offline — showing bundled content. Live CA sync resumes when online.'; el.classList.remove('hidden'); }
}

/* ================= Router ================= */
function goTo(name) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.dataset.nav === name));
  $$('.bottom-nav .nav-btn').forEach(b => b.classList.toggle('active', b.dataset.nav === name));
  if (name === 'profile') renderProfile();
  if (name === 'ai') renderCoachStats();
}

/* ================= Countdown ================= */
function tickCountdown() {
  const target = new Date((store.state.profile.targetDate || '2027-07-15') + 'T00:00:00');
  const now = new Date();
  let diff = Math.max(0, target - now);
  const days = Math.floor(diff / 86400000); diff %= 86400000;
  const hrs = Math.floor(diff / 3600000); diff %= 3600000;
  const mins = Math.floor(diff / 60000);
  $('#cdDays').textContent = days;
  $('#cdHours').textContent = String(hrs).padStart(2, '0');
  $('#cdMins').textContent = String(mins).padStart(2, '0');
  $('#countdownExam').textContent = EXAMS.find(e => e.id === store.state.profile.targetExam)?.name || store.state.profile.targetExam;
}

/* ================= Home ================= */
function renderHome() {
  const s = store.state.stats;
  const today = store.todayKey();
  $('#streakCount').textContent = s.streak;
  // greeting
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  $('#greetLine').textContent = `${greet}, ${store.state.profile.name || 'Aspirant'}! 💪`;
  // daily target ring
  const goal = store.state.profile.dailyGoal || 40;
  const solvedToday = s.activity[today]?.solved || 0;
  const pct = Math.min(100, Math.round((solvedToday / goal) * 100));
  $('#targetPct').textContent = pct + '%';
  $('#targetDone').textContent = solvedToday;
  $('#targetGoal').textContent = goal;
  $('#targetBar').style.width = pct + '%';
  $('#targetRing').style.strokeDashoffset = String(326.7 * (1 - pct / 100));
  const correctToday = s.activity[today]?.correct || 0;
  $('#qaToday').textContent = correctToday;
  if (s.studyDate === today) $('#studyMinutes').textContent = s.studyMinutesToday;
  else $('#studyMinutes').textContent = 0;
  // mistake count
  $('#mistakeCountHome').textContent = `${store.state.mistakes.length} saved`;
  // motivation
  const dayIdx = new Date().getDate() % MOTIVATION.length;
  $('#motivationQuote').textContent = MOTIVATION[dayIdx].q;
  $('#motivationAuthor').textContent = MOTIVATION[dayIdx].a;
  // pending chapters
  const pending = NOTES.filter(n => !store.isChapterDone(`${n.subject}|${n.id}`)).slice(0, 4);
  $('#pendingChapters').innerHTML = pending.length
    ? pending.map(n => `<button class="pending-item" data-note="${n.id}" style="text-align:left;cursor:pointer;width:100%;background:var(--card)">
        <span class="dot"></span><span style="flex:1;font-size:.82rem"><b>${escapeHTML(n.subject)}</b> · ${escapeHTML(n.title)}</span><span class="muted small">${n.minutes} min ›</span></button>`).join('')
    : '<div class="empty">🎉 All chapters completed! Revision time — check AI → Revision Coach.</div>';
  $$('#pendingChapters [data-note]').forEach(b => b.addEventListener('click', () => openNotes(b.dataset.note)));
  if (state.ca) renderHomeCA();
}

function renderHomeCA() {
  const items = (state.ca?.news || []).slice(0, 3);
  $('#homeCA').innerHTML = items.length
    ? items.map(caItemHTML).join('')
    : '<div class="empty">Could not load news. Pull to refresh in Study → Current Affairs.</div>';
}

function caItemHTML(n) {
  const cat = (n.category || 'national').toLowerCase();
  const date = n.published ? new Date(n.published).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const inner = `
    <div class="ca-cat">${escapeHTML(cat)}</div>
    <div class="ca-title">${escapeHTML(n.title)}</div>
    ${n.summary ? `<div class="ca-summary">${escapeHTML(n.summary)}</div>` : ''}
    <div class="ca-meta">${escapeHTML(n.source || 'StudyPro')} · ${escapeHTML(date)}</div>`;
  return n.url && /^https?:/.test(n.url)
    ? `<a class="ca-item" href="${escapeHTML(n.url)}" target="_blank" rel="noopener">${inner}</a>`
    : `<div class="ca-item">${inner}</div>`;
}

/* ================= Study screen ================= */
const PYQ_PAGE_SIZE = 12;

function allQuestions() {
  const custom = (store.state.customQuestions || []).map(q => ({ ...q, exam: q.exam || 'Custom' }));
  return [...state.pyqs, ...custom];
}

function renderExamChips() {
  const exams = ['All', ...new Set(allQuestions().map(q => q.exam).filter(Boolean))];
  $('#examChips').innerHTML = exams.map(e => `<button class="exam-chip ${e === state.examFilter ? 'active' : ''}" data-exam="${escapeHTML(e)}">${escapeHTML(e)}</button>`).join('');
  $$('#examChips .exam-chip').forEach(b => b.addEventListener('click', () => {
    state.examFilter = b.dataset.exam;
    renderExamChips();
    applyPyqFilters();
  }));
}

function applyPyqFilters(resetPage = true) {
  const q = ($('#pyqSearch').value || '').toLowerCase().trim();
  const subj = $('#pyqSubject').value;
  const exam = $('#pyqExam').value;
  const inText = (s) => (s || '').toLowerCase().includes(q);
  state.pyqFiltered = allQuestions().filter(item => {
    if (subj !== 'all' && item.subject !== subj) return false;
    if (exam !== 'all' && item.exam !== exam) return false;
    if (state.examFilter !== 'All' && item.exam !== state.examFilter) return false;
    if (!q) return true;
    return inText(item.question) || inText(item.topic) || inText(item.subject) || (item.options || []).some(inText);
  });
  if (resetPage) state.pyqPage = 0;
  $('#pyqCount').textContent = state.pyqFiltered.length;
  renderPyqList();
}

function renderPyqList() {
  const end = (state.pyqPage + 1) * PYQ_PAGE_SIZE;
  const slice = state.pyqFiltered.slice(0, end);
  $('#pyqList').innerHTML = slice.length ? slice.map(q => pyqItemHTML(q)).join('') : '<div class="empty">No questions match. Try clearing filters.</div>';
  $('#pyqMore').style.display = end >= state.pyqFiltered.length ? 'none' : 'inline-flex';
  // wire interactions
  $$('#pyqList .pyq-item').forEach(el => {
    el.querySelector('.pyq-reveal')?.addEventListener('click', () => el.classList.toggle('revealed'));
    el.querySelector('.pyq-bookmark')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = store.toggleBookmark(el.dataset.id);
      el.querySelector('.pyq-bookmark').classList.toggle('on', on);
      toast(on ? '🔖 Bookmarked for revision' : 'Removed from bookmarks');
    });
    el.querySelector('.pyq-mistake')?.addEventListener('click', () => {
      const q = allQuestions().find(x => x.id === el.dataset.id);
      if (q) { store.addMistake(q, null); toast('📕 Added to Mistake Notebook'); }
    });
  });
}

function pyqItemHTML(q) {
  const bookmarked = store.isBookmarked(q.id);
  return `<div class="pyq-item" data-id="${escapeHTML(q.id)}">
    <div class="pyq-meta">
      <span class="tag">${escapeHTML(q.exam || 'PYQ')}</span>
      ${q.year ? `<span class="tag yr">${q.year}</span>` : ''}
      <span class="tag subj">${escapeHTML(q.subject || '')}</span>
      <span>${escapeHTML(q.difficulty || '')}</span>
      ${q.verified ? '<span class="tag" style="background:#e7f5ec;color:#166534;border-color:#bbf0cf">✓ Real PYQ</span>' : ''}
    </div>
    <div class="pyq-q">${escapeHTML(q.question)}</div>
    <div class="pyq-toggle"><button class="chip-btn pyq-reveal">👁 Show answer</button></div>
    <div class="pyq-answer">
      <b>Answer:</b> ${escapeHTML(q.options?.[q.answer] ?? '')}<br>
      ${q.explanation ? `<span class="muted">${escapeHTML(q.explanation)}</span>` : ''}
      ${q.source ? `<div class="small muted" style="margin:2px 0 6px">📚 Source: ${escapeHTML(q.source)}</div>` : ''}
      <div class="pyq-actions">
        <button class="chip-btn pyq-bookmark ${bookmarked ? 'on' : ''}">🔖 Bookmark</button>
        <button class="chip-btn pyq-mistake">📕 Add to mistakes</button>
      </div>
    </div>
  </div>`;
}

function populateFilterSelects() {
  const subjects = ['all', ...new Set(allQuestions().map(q => q.subject).filter(Boolean))];
  const exams = ['all', ...new Set(allQuestions().map(q => q.exam).filter(Boolean))];
  $('#pyqSubject').innerHTML = subjects.map(s => `<option value="${escapeHTML(s)}">${s === 'all' ? 'All subjects' : escapeHTML(s)}</option>`).join('');
  $('#pyqExam').innerHTML = exams.map(e => `<option value="${escapeHTML(e)}">${e === 'all' ? 'All exams' : escapeHTML(e)}</option>`).join('');
  const genSubjects = ['any', ...new Set(allQuestions().map(q => q.subject).filter(Boolean))];
  $('#genSubject').innerHTML = genSubjects.map(s => `<option value="${escapeHTML(s)}">${s === 'any' ? 'Mixed (all subjects)' : escapeHTML(s)}</option>`).join('');
  $('#admSubject').innerHTML = SUBJECTS.map(s => `<option value="${s.id}">${s.id}</option>`).join('');
}

function renderSubjectGrid() {
  $('#subjectGrid').innerHTML = SUBJECTS.map(s => {
    const chapters = NOTES.filter(n => n.subject === s.id);
    const done = chapters.filter(n => store.isChapterDone(`${n.subject}|${n.id}`)).length;
    return `<button class="subject-card" data-subject="${s.id}">
      <div class="subject-ico">${s.emoji}</div>
      <div class="subject-name">${s.id}</div>
      <div class="subject-meta">${chapters.length} chapters · ${done}/${chapters.length} done</div>
    </button>`;
  }).join('');
  $$('#subjectGrid .subject-card').forEach(b => b.addEventListener('click', () => openNotes(null, b.dataset.subject)));
}

function openNotes(noteId, subjectFilter) {
  const list = NOTES.filter(n => (noteId ? n.id === noteId : true) && (!subjectFilter || n.subject === subjectFilter));
  if (!list.length) { toast('Notes coming soon for this subject'); return; }
  if (list.length === 1) return showNotesChapter(list[0]);
  $('#notesTitle').textContent = subjectFilter || 'Notes';
  $('#notesBody').innerHTML = `<div class="pyq-list">${list.map(n => `
    <button class="pending-item" data-open-note="${n.id}" style="width:100%;background:var(--card);cursor:pointer;text-align:left">
      <span class="dot ${store.isChapterDone(`${n.subject}|${n.id}`) ? 'done' : ''}"></span>
      <span style="flex:1"><b>${escapeHTML(n.title)}</b><br><span class="muted small">${n.minutes} min read · ${n.important.length} important Qs</span></span>
      <span class="chev">›</span></button>`).join('')}</div>`;
  $('#notesBookmark').style.visibility = 'hidden';
  $('#markChapterDoneBtn').style.display = 'none';
  $$('#notesBody [data-open-note]').forEach(b => b.addEventListener('click', () => showNotesChapter(NOTES.find(n => n.id === b.dataset.openNote))));
  $('#notesOverlay').classList.remove('hidden');
}

function showNotesChapter(n) {
  if (!n) return;
  $('#notesTitle').textContent = `${n.subject}: ${n.title}`;
  $('#markChapterDoneBtn').style.display = '';
  $('#notesBookmark').style.visibility = 'visible';
  $('#notesBookmark').textContent = store.isNoteBookmarked(n.id) ? '⭐' : '🔖';
  $('#markChapterDoneBtn').textContent = store.isChapterDone(`${n.subject}|${n.id}`) ? '✓ Completed (tap to unmark)' : '✓ Mark chapter as completed';
  $('#notesBody').innerHTML = `
    <div class="note-block"><div class="note-h">Short Notes</div>${n.notes.map(x => `<div class="note-li">• ${x}</div>`).join('')}</div>
    ${n.formulas.length ? `<div class="note-block"><div class="note-h">Formulas & Tricks</div>${n.formulas.map(f => `<div class="note-li"><span class="formula">${escapeHTML(f)}</span></div>`).join('')}</div>` : ''}
    <div class="note-block"><div class="note-h">Important Questions</div>${n.important.map(q => `<div class="imp-q">❓ ${escapeHTML(q)}</div>`).join('')}</div>`;
  $('#notesBody').scrollTop = 0;
  $('#notesOverlay').classList.remove('hidden');
  $('#markChapterDoneBtn').onclick = () => {
    const key = `${n.subject}|${n.id}`;
    if (store.isChapterDone(key)) { delete store.state.chaptersDone[key]; store.save(); toast('Marked as pending'); }
    else { store.markChapterDone(key); toast('✅ Chapter completed!'); }
    renderSubjectGrid(); renderHome(); showNotesChapter(n);
  };
  $('#notesBookmark').onclick = () => {
    const on = store.toggleNoteBookmark(n.id);
    $('#notesBookmark').textContent = on ? '⭐' : '🔖';
    toast(on ? '⭐ Chapter starred' : 'Star removed');
  };
}

function renderCALists() {
  if (!state.ca) return;
  const cat = $('#caCategory').value;
  const range = $('#caRange').value;
  const now = new Date();
  const inRange = (iso) => {
    if (range === 'all' || !iso) return true;
    const d = new Date(iso);
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (range === 'today') return d >= startOfDay;
    if (range === 'week') { const w = new Date(startOfDay); w.setDate(w.getDate() - 7); return d >= w; }
    if (range === 'month') { const m = new Date(startOfDay); m.setDate(m.getDate() - 30); return d >= m; }
    return true;
  };
  const news = (state.ca.news || []).filter(n => (cat === 'all' || (n.category || '').toLowerCase() === cat) && inRange(n.published));
  $('#caFullList').innerHTML = news.length ? news.map(caItemHTML).join('') : '<div class="empty">No items in this filter. The daily sync runs at 06:00 IST — tap 🔄 to check now.</div>';
  $('#caUpdatedLine').textContent = `Content API ${state.caSource === 'live' ? '🟢 live' : '🟠 offline snapshot'} · updated ${state.ca.meta?.updated ? new Date(state.ca.meta.updated).toLocaleString('en-IN') : 'unknown'}`;
  // important days
  $('#importantDays').innerHTML = (state.ca.importantDays || []).map(d => `
    <div class="day-cell"><div class="day-date">📅 ${escapeHTML(d.day)}</div><div class="day-name">${escapeHTML(d.name)}</div><div class="day-fact">${escapeHTML(d.fact)}</div></div>`).join('');
  // schemes
  $('#schemesList').innerHTML = (state.ca.schemes || []).map(s => `
    <div class="scheme-card"><div class="scheme-name">🏛️ ${escapeHTML(s.name)}</div>
      <div class="scheme-benefit">${escapeHTML(s.benefit)}</div>
      <div class="scheme-meta"><span>🚀 ${escapeHTML(s.launched)}</span><span>🏢 ${escapeHTML(s.ministry)}</span><span class="tag">${escapeHTML(s.examTag)}</span></div>
    </div>`).join('');
}

/* ================= Test screen ================= */
const GRAND_MOCKS = [
  { id: 'grand1', num: '1', name: 'StudyPro Grand Mock #1 (Full Syllabus)', meta: '50 real PYQs · 60 min · −0.25 · 100% previous-year questions' },
  { id: 'grand2', num: '2', name: 'StudyPro Grand Mock #2 (SSC Pattern)', meta: '50 real PYQs · 60 min · −0.25 · SSC weightage · zero invented questions' },
  { id: 'grand3', num: '3', name: 'StudyPro Grand Mock #3 (Railway Pattern)', meta: '50 real PYQs · 60 min · −0.25 · RRB weightage · zero invented questions' },
];
const PAPER_DEFS = [
  { id: 'paper-cgl2022', label: 'SSC CGL 2022', filter: q => q.exam === 'SSC CGL' && q.year === 2022 },
  { id: 'paper-cgl2019', label: 'SSC CGL 2019', filter: q => q.exam === 'SSC CGL' && q.year === 2019 },
  { id: 'paper-cgl2018', label: 'SSC CGL 2018', filter: q => q.exam === 'SSC CGL' && q.year === 2018 },
  { id: 'paper-chsl', label: 'SSC CHSL PYQs', filter: q => q.exam === 'SSC CHSL' },
  { id: 'paper-chsl2021', label: 'SSC CHSL 2021', filter: q => q.exam === 'SSC CHSL' && q.year === 2021 },
  { id: 'paper-chsl2020', label: 'SSC CHSL 2020', filter: q => q.exam === 'SSC CHSL' && q.year === 2020 },
  { id: 'paper-mts', label: 'SSC MTS PYQs', filter: q => q.exam === 'SSC MTS' },
  { id: 'paper-gd', label: 'SSC GD PYQs', filter: q => q.exam === 'SSC GD' },
  { id: 'paper-ntpc', label: 'Railway NTPC PYQs', filter: q => q.exam === 'RRB NTPC' },
  { id: 'paper-gd-rrb', label: 'Railway Group D PYQs', filter: q => q.exam === 'RRB Group D' },
  { id: 'paper-alp', label: 'Railway ALP PYQs', filter: q => q.exam === 'RRB ALP' },
  { id: 'paper-upsc', label: 'UPSC (CDS) PYQs', filter: q => q.exam === 'UPSC CDS' },
  { id: 'paper-bank', label: 'Banking PO PYQs', filter: q => q.exam === 'Banking PO' },
  { id: 'paper-bankclerk', label: 'Banking Clerk PYQs', filter: q => q.exam === 'Banking Clerk' },
];

function renderMockLists() {
  $('#mockTestList').innerHTML = GRAND_MOCKS.map(m => {
    const best = store.state.bestScores[m.id];
    return `<button class="mock-item" data-mock="${m.id}">
      <div class="mock-num">${m.num}</div>
      <div style="flex:1;min-width:0"><div class="mock-name">${m.name}</div><div class="mock-meta">${m.meta}</div>${best !== undefined ? `<div class="mock-best">⭐ Best: ${best}%</div>` : ''}</div>
      <div class="chev" style="color:#ffd54f">▶</div></button>`;
  }).join('');
  $$('#mockTestList .mock-item').forEach(b => b.addEventListener('click', () => {
    const qs20 = pickRandom(allQuestions(), 50);
    const mock = GRAND_MOCKS.find(m => m.id === b.dataset.mock);
    startQuiz(qs20, { testId: mock.id, timeLimitMin: 60, negativeMarking: true, shuffle: true });
  }));

  $('#subjectTestList').innerHTML = SUBJECTS.map(s => `<button class="subject-chip" data-subj="${s.id}">${s.emoji} ${s.id}</button>`).join('') +
    (store.state.customQuestions.length ? `<button class="subject-chip" data-subj="__custom">🛠 Custom Bank (${store.state.customQuestions.length})</button>` : '');
  $$('#subjectTestList .subject-chip').forEach(b => b.addEventListener('click', () => {
    const subj = b.dataset.subj;
    const pool = subj === '__custom' ? store.state.customQuestions : allQuestions().filter(q => q.subject === subj);
    if (pool.length < 3) { toast('Not enough questions yet — admin can add more'); return; }
    startQuiz(pickRandom(pool, Math.min(10, pool.length)), { testId: 'subject-' + subj, timeLimitMin: 12, negativeMarking: true });
  }));

  $('#paperList').innerHTML = PAPER_DEFS.map(p => {
    const count = allQuestions().filter(p.filter).length;
    return `<button class="subject-chip" data-paper="${p.id}">📜 ${p.label} <small style="opacity:.75">(${count})</small></button>`;
  }).join('');
  $$('#paperList .subject-chip').forEach(b => b.addEventListener('click', () => {
    const def = PAPER_DEFS.find(p => p.id === b.dataset.paper);
    const pool = allQuestions().filter(def.filter);
    if (pool.length < 2) { toast('Only ' + pool.length + ' questions tagged — try another paper'); return; }
    startQuiz(pool, { testId: def.id, timeLimitMin: Math.max(5, pool.length * 1.5), negativeMarking: true });
  }));

  renderLeaderboard();
}

function pickRandom(arr, n) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy.slice(0, n);
}

const LEADERBOARD_SEED = [
  { name: 'Priya Sharma · Delhi', pts: 4820 }, { name: 'Rahul Verma · Patna', pts: 4310 },
  { name: 'Ananya Iyer · Chennai', pts: 3950 }, { name: 'Sourav Behera · Bhubaneswar', pts: 3480 },
  { name: 'Debasish Mohanty · Cuttack', pts: 3120 }, { name: 'Meera Joshi · Pune', pts: 2740 },
  { name: 'Vikram Singh · Jaipur', pts: 2310 }, { name: 'Sunita Naik · Sambalpur', pts: 1980 },
  { name: 'Arjun Patel · Ahmedabad', pts: 1440 }, { name: 'Kavya Reddy · Hyderabad', pts: 1020 },
];

function renderLeaderboard() {
  const me = { name: `You · ${store.state.profile.name || 'Aspirant'}`, pts: store.state.stats.points, you: true };
  const rows = [...LEADERBOARD_SEED, me].sort((a, b) => b.pts - a.pts);
  $('#leaderboard').innerHTML = rows.map((r, i) => `
    <div class="lb-row ${r.you ? 'you' : ''}"><div class="lb-rank">#${i + 1}</div><div class="lb-name">${escapeHTML(r.name)}</div><div class="lb-pts">${r.pts} pts</div></div>`).join('');
}

/* ================= AI Teacher ================= */
const QUICK_DOUBTS = [
  'Explain Article 32 in Hindi', 'PM-KISAN kitna deta hai?', 'Average speed formula',
  'CI−SI ka shortcut?', 'Fundamental Duties list', 'प्लासी का युद्ध कब हुआ?',
];

function mdLite(text) {
  // escape, then **bold** → <b>, *italic* → <i>, newline → <br>
  let t = escapeHTML(text);
  t = t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/\n/g, '<br>');
  return t;
}

function addChatMsg(role, html) {
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.innerHTML = html;
  $('#chatMessages').appendChild(div);
  $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;
  return div;
}

function renderAIStatus() {
  const live = aiIsLive();
  const el = $('#aiStatus');
  el.textContent = live ? 'OPENROUTER LIVE' : 'OFFLINE TUTOR';
  el.classList.toggle('live', live);
  $('#aiModeHint').textContent = live
    ? `OpenRouter live · model ${store.state.endpoints.aiModel || 'meta-llama/llama-3.3-70b-instruct:free'} · answers come from your OpenRouter key`
    : 'Offline tutor — add your OpenRouter key in Profile → API Settings for live answers (free models available)';
}

async function sendChat(text) {
  const input = (text ?? $('#chatInput').value).trim();
  if (!input) return;
  addChatMsg('user', escapeHTML(input));
  $('#chatInput').value = '';
  state.chatHistory.push({ role: 'user', content: input });
  const typing = addChatMsg('ai typing', 'StudyPro AI is thinking…');
  try {
    const { text: answer, fromCache, model } = await askAI(input, state.chatHistory.slice(0, -1), { webSearch: store.state.profile.webSearch });
    typing.classList.remove('typing');
    typing.innerHTML = mdLite(answer) + (fromCache
      ? '<div class="small muted" style="margin-top:6px">⚡ Served from on-device cache (saved AI answers never need re-fetch)</div>'
      : (model && model !== 'offline' ? `<div class="small muted" style="margin-top:6px">🌐 ${escapeHTML(model)}</div>` : ''));
    state.chatHistory.push({ role: 'assistant', content: answer });
  } catch (e) {
    typing.classList.remove('typing');
    const msg = String(e && e.message || e);
    let hint = '';
    if (/HTTP 401/.test(msg)) hint = ' — your key is wrong or expired. Get a fresh one at openrouter.ai';
    else if (/HTTP 402/.test(msg)) hint = ' — OpenRouter says no credits. Free models still need a valid key; check openrouter.ai/credits';
    else if (/HTTP 404/.test(msg)) hint = ' — that model id was not found. Try default free model: meta-llama/llama-3.3-70b-instruct:free';
    else if (/HTTP 429/.test(msg)) hint = ' — rate limited. Free models are limited; wait a minute or swap model in Profile → API Settings';
    else if (/HTTP 0|Failed to fetch|NetworkError/i.test(msg)) hint = ' — network problem. Check internet, or remove key to use the offline tutor';
    typing.innerHTML = `⚠️ AI API failed (${escapeHTML(msg)})${escapeHTML(hint) ? '<br><span class="muted small">' + escapeHTML(hint) + '</span>' : ''}<br><span class="muted small">Tip: Profile → API & Content Settings → 🔌 Test connection to see the exact reason.</span>`;
  }
}

function initChat() {
  addChatMsg('ai', 'Namaste! 🙏 I am your <b>StudyPro AI Personal Teacher</b>.\n\nAsk me anything — Polity, History, Maths formulas, Science, Hindi grammar, exam strategy. I answer in Hindi, English or Hinglish.\n\nTip: tap a suggestion below or type your doubt.');
  $('#quickDoubts').innerHTML = QUICK_DOUBTS.map(q => `<button class="subject-chip">${escapeHTML(q)}</button>`).join('');
  $$('#quickDoubts .subject-chip').forEach(b => b.addEventListener('click', () => sendChat(b.textContent)));
  $('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); sendChat(); });
  // Voice input via Web Speech API (graceful fallback)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  $('#voiceBtn').addEventListener('click', () => {
    if (!SR) { toast('🎙️ Voice input not supported in this WebView — type instead'); return; }
    const rec = new SR();
    rec.lang = store.state.profile.language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false; rec.maxAlternatives = 1;
    toast('🎙️ Listening… speak your doubt');
    rec.onresult = (ev) => { $('#chatInput').value = ev.results[0][0].transcript; sendChat(); };
    rec.onerror = () => toast('Voice capture failed — try again');
    rec.start();
  });
}

function renderCoachStats() {
  $('#dueCount').textContent = store.dueQuestionIds().length;
  $('#bookmarkCount').textContent = store.state.bookmarks.length;
  $('#mistakeCount').textContent = store.state.mistakes.length;
}

function generatePlan() {
  const hours = Number($('#hrsVal').textContent) || 3;
  const exam = EXAMS.find(e => e.id === store.state.profile.targetExam) || EXAMS[0];
  const daysLeft = Math.max(1, Math.ceil((new Date((store.state.profile.targetDate || exam.date)) - new Date()) / 86400000));
  // Weak-first subject ordering from recorded stats
  const stats = store.state.stats.subjectStats;
  const weak = Object.entries(stats)
    .map(([s, v]) => ({ s, acc: v.solved ? v.correct / v.solved : 1 }))
    .sort((a, b) => a.acc - b.acc).map(x => x.s);
  const pool = [...new Set([...weak, ...SUBJECTS.map(s => s.id)])];
  const theoryMin = Math.round(hours * 0.45 * 60);
  const practiceMin = Math.round(hours * 0.45 * 60);
  const reviseMin = hours * 60 - theoryMin - practiceMin;
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const blocks = [];
  for (let i = 0; i < 7; i++) {
    const main = pool[i % pool.length];
    const second = pool[(i + 1) % pool.length];
    const isSunday = days[i] === 'Sun';
    blocks.push(`<div class="plan-day"><div class="plan-day-head">Day ${i + 1} · ${days[i]} — ${isSunday ? 'Weekly Mock + Analysis' : escapeHTML(main) + ' focus'}</div>
      <ul>
        ${isSunday
          ? `<li>⏱ ${hours}h: Full-length Grand Mock (Test tab) with −0.25 negative marking</li><li>🔍 Analyse every wrong question → 📕 Mistake Notebook</li><li>🔁 Revise flagged formulas & vocab for 20 min</li>`
          : `<li>📖 ${theoryMin} min: ${escapeHTML(main)} — short notes + 5 PYQs (Study → PYQs)</li>
             <li>✏️ ${practiceMin} min: ${escapeHTML(second)} PYQs — solve against timer</li>
             <li>🔁 ${reviseMin} min: Spaced revision (AI → Revision Coach) + mistake notebook</li>`}
      </ul></div>`);
  }
  $('#planOutput').innerHTML = `<div class="card" style="border-color:rgba(96,165,250,.3)"><div class="card-title">🎯 ${escapeHTML(exam.name)} · ${daysLeft} days left · ${hours}h/day</div>
    <div class="muted small" style="margin-top:4px">Plan weightage ∝ your weakest subjects. Weak first: ${escapeHTML(weak.slice(0, 3).join(', ') || 'not enough data yet — all subjects get equal time')}.</div></div>` + blocks.join('');
}

/* ================= Profile ================= */
function renderProfile() {
  const p = store.state.profile, s = store.state.stats;
  $('#profileName').value = p.name;
  $('#avatarInitial').textContent = (p.name || 'A').trim().charAt(0).toUpperCase() || 'A';
  $('#profileExamLine').textContent = `Target: ${p.targetExam} · ${p.targetDate}`;
  const sel = $('#targetExam');
  if (!sel.options.length) sel.innerHTML = EXAMS.map(e => `<option value="${e.id}">${e.emoji} ${e.name}</option>`).join('');
  sel.value = p.targetExam;
  $('#targetDate').value = p.targetDate;
  $('#goalVal').textContent = p.dailyGoal;
  $('#languageSelect').value = p.language;
  // stats
  const acc = s.solved ? Math.round((s.correct / s.solved) * 100) : 0;
  $('#statAccuracy').textContent = acc + '%';
  $('#statSolved').textContent = s.solved;
  $('#statPoints').textContent = s.points;
  $('#statBestStreak').textContent = s.bestStreak;
  $('#pointsVal').textContent = s.points;
  // badges
  const defs = store.badgeDefs();
  $('#badgeRow').innerHTML = defs.map(b => `<span class="badge ${store.state.badges.includes(b.id) ? '' : 'locked'}" title="${escapeHTML(b.name)}">${b.emoji} ${escapeHTML(b.name)}</span>`).join('');
  // heatmap last 35 days
  const cells = [];
  for (let i = 34; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const solved = s.activity[key]?.solved || 0;
    const lvl = solved === 0 ? 0 : solved < 5 ? 1 : solved < 15 ? 2 : solved < 30 ? 3 : 4;
    cells.push(`<i class="hm d${lvl}" title="${key}: ${solved} solved"></i>`);
  }
  $('#streakHeatmap').innerHTML = cells.join('');
  // subject-wise performance
  const entries = Object.entries(s.subjectStats);
  $('#subjectPerf').innerHTML = entries.length
    ? entries.map(([subj, v]) => {
      const a = v.solved ? Math.round((v.correct / v.solved) * 100) : 0;
      return `<div class="sp-row"><div class="sp-name">${escapeHTML(subj)}</div><div class="sp-bar"><div class="sp-fill ${a < 50 ? 'weak' : ''}" style="width:${a}%"></div></div><div class="sp-val">${a}%</div></div>`;
    }).join('')
    : '<div class="muted small">Attempt a few quizzes — your subject-wise report will appear here.</div>';
  // endpoints
  $('#caEndpoint').value = store.state.endpoints.ca;
  $('#pyqEndpoint').value = store.state.endpoints.pyq;
  $('#aiEndpoint').value = store.state.endpoints.aiBase;
  $('#aiKey').value = store.state.endpoints.aiKey;
  $('#aiModel').value = store.state.endpoints.aiModel;
  $('#reminderToggle').checked = !!p.reminder;
  $('#reminderTime').value = p.reminderTime || '19:00';
  $('#webSearchToggle').checked = !!p.webSearch;
  $('#aiCacheLine').textContent = `🧠 AI cache: ${aiCacheSize()} answer(s) stored on this device`;
}

/* ================= Mistake notebook ================= */
function renderMistakes() {
  const list = store.state.mistakes;
  $('#mistakeList').innerHTML = list.length
    ? list.slice().reverse().map(m => `
      <div class="pyq-item"><div class="pyq-meta"><span class="tag subj">${escapeHTML(m.subject)}</span><span class="tag yr">${escapeHTML(m.date)}</span></div>
        <div class="pyq-q">${escapeHTML(m.question)}</div>
        <div class="pyq-answer" style="display:block"><b style="color:#fca5a5">Your answer:</b> ${escapeHTML(m.yourAns)}<br>
        <b style="color:#86efac">Correct:</b> ${escapeHTML(m.correctAns)}${m.explanation ? `<br><span class="muted">${escapeHTML(m.explanation)}</span>` : ''}</div>
      </div>`).join('')
    : '<div class="empty">No mistakes yet — your error log is empty. Great going! 🎉</div>';
}

/* ================= Boot ================= */
async function boot() {
  document.documentElement.removeAttribute('data-theme');
  applyI18n(store.state.profile.language);

  // navigation
  $$('.bottom-nav .nav-btn').forEach(b => b.addEventListener('click', () => goTo(b.dataset.nav)));
  $$('[data-goto]').forEach(el => el.addEventListener('click', () => {
    const target = el.dataset.goto;
    if (target === 'currentAffairs') { goTo('study'); setStudyTab('ca'); }
    else if (['pyq', 'notes', 'schemes'].includes(target)) { goTo('study'); setStudyTab(target); }
    else if (target === 'mock') { goTo('test'); }
    else if (target === 'revision') { goTo('ai'); switchAITab('coach'); }
    else if (target === 'mistakes') { $('#mistakeOverlay').classList.remove('hidden'); renderMistakes(); }
    else if (target === 'vocab') { openVocab(); }
    else goTo(target);
  }));

  // net status
  netBanner(navigator.onLine);
  window.addEventListener('online', () => netBanner(true));
  window.addEventListener('offline', () => netBanner(false));

  // daily 20
  $('#daily20Card').addEventListener('click', () => {
    const pool = allQuestions();
    startQuiz(pickRandom(pool, 20), { testId: 'daily20', timeLimitMin: 20, negativeMarking: false });
  });
  $('#logStudyBtn').addEventListener('click', () => { store.addStudyMinutes(15); renderHome(); toast('📖 +15 min logged · +5 pts'); });
  $('#setGoalBtn').addEventListener('click', () => {
    const next = [20, 40, 60, 80, 100, 120];
    const cur = store.state.profile.dailyGoal;
    const idx = next.indexOf(cur);
    store.state.profile.dailyGoal = next[(idx + 1) % next.length];
    store.save(); renderHome(); toast(`Daily goal: ${store.state.profile.dailyGoal} questions`);
  });

  // study tabs + exam chips
  $$('.tabs [data-studytab]').forEach(b => b.addEventListener('click', () => setStudyTab(b.dataset.studytab)));
  $('#pyqSearch').addEventListener('input', () => applyPyqFilters());
  $('#pyqSubject').addEventListener('change', () => applyPyqFilters());
  $('#pyqExam').addEventListener('change', () => applyPyqFilters());
  $('#pyqMore').addEventListener('click', () => { state.pyqPage += 1; renderPyqList(); });
  $('#webSearchToggle').addEventListener('change', (e) => {
    store.state.profile.webSearch = e.target.checked; store.save();
    toast(e.target.checked ? '🌐 Web search ON — AI answers will use Google via OpenRouter (:online)' : '🌐 Web search OFF — AI answers from model knowledge only');
  });
  $('#clearAICacheBtn').addEventListener('click', () => {
    const n = clearAICache(); store.save();
    $('#aiCacheLine').textContent = '🧠 AI cache: 0 answer(s) stored on this device';
    toast(`🗑 Cleared ${n} cached AI answer(s)`);
  });
  $('#caCategory').addEventListener('change', renderCALists);
  $('#caRange').addEventListener('change', renderCALists);
  $('#caRefresh').addEventListener('click', async () => { await refreshContent(true); });
  $('#caQuizBtn').addEventListener('click', () => {
    const quiz = state.ca?.quiz || [];
    if (!quiz.length) { toast('CA quiz unavailable offline'); return; }
    startQuiz(quiz.map(q => ({ ...q, subject: 'Current Affairs' })), { testId: 'ca-quiz', timeLimitMin: 10, negativeMarking: false });
  });

  // wire quiz chrome (global)
  wireQuizChrome(() => { renderHome(); });
  document.addEventListener('studypro:open-mistakes', () => { $('#mistakeOverlay').classList.remove('hidden'); renderMistakes(); });

  // test screen buttons are rendered dynamically; leaderboard static
  // AI tabs
  $$('.ai-tabs [data-aitab]').forEach(b => b.addEventListener('click', () => switchAITab(b.dataset.aitab)));
  let planHours = 3, genQ = 10;
  $('#hrsMinus').addEventListener('click', () => { planHours = Math.max(1, planHours - 1); $('#hrsVal').textContent = planHours; });
  $('#hrsPlus').addEventListener('click', () => { planHours = Math.min(12, planHours + 1); $('#hrsVal').textContent = planHours; });
  $('#genQMinus').addEventListener('click', () => { genQ = Math.max(5, genQ - 5); $('#genQVal').textContent = genQ; });
  $('#genQPlus').addEventListener('click', () => { genQ = Math.min(50, genQ + 5); $('#genQVal').textContent = genQ; });
  $('#genPlanBtn').addEventListener('click', generatePlan);
  $('#genTestBtn').addEventListener('click', () => {
    const subj = $('#genSubject').value, diff = $('#genDifficulty').value;
    let pool = allQuestions().filter(q => subj === 'any' || q.subject === subj);
    if (diff !== 'any') pool = pool.filter(q => q.difficulty === diff);
    if (pool.length < 3) { toast('Not enough questions for that filter — widen it'); return; }
    startQuiz(pickRandom(pool, Math.min(genQ, pool.length)), { testId: 'ai-generated', timeLimitMin: Math.ceil(genQ * 1.2), negativeMarking: true });
  });
  $('#startRevisionBtn').addEventListener('click', () => {
    const due = store.dueQuestionIds();
    const pool = allQuestions().filter(q => due.includes(q.id));
    const session = pool.length ? pool : pickRandom(allQuestions().filter(q => store.state.bookmarks.includes(q.id)), 15);
    if (!session.length) { toast('Nothing due — bookmark questions from PYQ bank first'); return; }
    startQuiz(session, { testId: 'revision', timeLimitMin: 15, negativeMarking: false });
  });

  // notes overlay chrome
  $('#notesClose').addEventListener('click', () => $('#notesOverlay').classList.add('hidden'));

  // profile actions
  $('#profileName').addEventListener('change', (e) => { store.state.profile.name = e.target.value.trim() || 'Aspirant'; store.save(); renderHome(); });
  $('#targetExam').addEventListener('change', (e) => {
    store.state.profile.targetExam = e.target.value;
    const ex = EXAMS.find(x => x.id === e.target.value);
    if (ex) store.state.profile.targetDate = ex.date;
    store.save(); tickCountdown(); renderProfile(); renderHome();
  });
  $('#targetDate').addEventListener('change', (e) => { store.state.profile.targetDate = e.target.value; store.save(); tickCountdown(); });
  $('#goalMinus').addEventListener('click', () => { store.state.profile.dailyGoal = Math.max(5, store.state.profile.dailyGoal - 5); store.save(); $('#goalVal').textContent = store.state.profile.dailyGoal; });
  $('#goalPlus').addEventListener('click', () => { store.state.profile.dailyGoal = Math.min(200, store.state.profile.dailyGoal + 5); store.save(); $('#goalVal').textContent = store.state.profile.dailyGoal; });
  $('#languageSelect').addEventListener('change', (e) => { store.state.profile.language = e.target.value; store.save(); applyI18n(e.target.value); toast(e.target.value === 'hi' ? 'भाषा हिन्दी में बदली गई ✅' : 'Language switched to English ✅'); });

  // API settings
  const ep = store.state.endpoints;
  const bind = (id, key) => $(id).addEventListener('change', (e) => { ep[key] = e.target.value.trim(); store.save(); if (key === 'aiKey' || key === 'aiBase' || key === 'aiModel') renderAIStatus(); });
  bind('#caEndpoint', 'ca'); bind('#pyqEndpoint', 'pyq'); bind('#aiEndpoint', 'aiBase'); bind('#aiKey', 'aiKey'); bind('#aiModel', 'aiModel');
  // save the key instantly as the user types/pastes it (change fires only on blur)
  $('#aiKey').addEventListener('input', (e) => { ep.aiKey = e.target.value.trim(); store.save(); renderAIStatus(); });
  $('#testAiBtn').addEventListener('click', async () => {
    const note = $('#aiTestResult');
    if (!aiIsLive()) { note.textContent = '⚠️ Paste your OpenRouter key first, then tap Test.'; note.style.color = 'var(--accent)'; return; }
    const btn = $('#testAiBtn');
    const orig = btn.textContent;
    btn.disabled = true; btn.textContent = '🔌 Testing…';
    note.textContent = 'Contacting ' + (ep.aiBase || 'https://openrouter.ai/api/v1') + ' …'; note.style.color = 'var(--text-soft)';
    const out = await testAIConnection();
    if (out.ok) {
      note.textContent = `✅ Connected — ${out.model} responded (${out.detail}). Live AI is ready.`;
      note.style.color = '#166534';
    } else {
      let hint = '';
      if (out.status === 401) hint = ' → key galat hai ya expire ho gayi — openrouter.ai par naya key banayein';
      else if (out.status === 402) hint = ' → OpenRouter par credits/allowed usage check karein (free models bhi key se bind hote hain)';
      else if (out.status === 404) hint = ' → model id galat hai — meta-llama/llama-3.3-70b-instruct:free try karein';
      else if (out.status === 429) hint = ' → rate limit — thodi der baad try karein ya model badlein';
      else if (out.status === 0) hint = ' → network problem — internet check karein';
      note.textContent = `❌ Failed (${out.status || 'network'}): ${out.detail.slice(0, 160)}${hint}`;
      note.style.color = '#b91c1c';
    }
    btn.disabled = false; btn.textContent = orig;
  });
  $('#resetApiBtn').addEventListener('click', () => {
    store.state.endpoints = {
      ...store.state.endpoints,
      ca: 'https://raw.githubusercontent.com/siddhantakakhael-cyber/studypro/main/content/current-affairs.json',
      pyq: 'https://raw.githubusercontent.com/siddhantakakhael-cyber/studypro/main/content/pyq.json',
      aiBase: 'https://openrouter.ai/api/v1',
      aiModel: 'meta-llama/llama-3.3-70b-instruct:free',
    };
    store.save(); renderProfile(); renderAIStatus(); toast('Endpoints reset to OpenRouter defaults');
  });
  $('#refreshContentBtn').addEventListener('click', () => refreshContent(true));

  // reminders
  $('#reminderToggle').addEventListener('change', (e) => { store.state.profile.reminder = e.target.checked; store.save(); });
  $('#reminderTime').addEventListener('change', (e) => { store.state.profile.reminderTime = e.target.value; store.save(); });
  setInterval(checkReminder, 30000);

  // data management
  $('#exportDataBtn').addEventListener('click', () => {
    const blob = new Blob([store.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'studypro-progress.json'; a.click();
    URL.revokeObjectURL(a.href);
    toast('Progress exported (AI key excluded)');
  });
  $('#resetDataBtn').addEventListener('click', () => {
    if (confirm('Reset ALL progress, bookmarks, mistakes, badges and settings?')) { store.reset(); location.reload(); }
  });

  // admin panel
  $('#adminGearBtn').addEventListener('click', () => { updateAdminCount(); $('#adminOverlay').classList.remove('hidden'); });
  $('#adminClose').addEventListener('click', () => $('#adminOverlay').classList.add('hidden'));
  $('#admClassifyBtn').addEventListener('click', async () => {
    const q = $('#admQuestion').value.trim();
    const note = $('#admClassifyNote');
    if (!q) { toast('Type the question first, then tap AI classify'); return; }
    if (!aiIsLive()) { note.textContent = '⚠️ Add your OpenRouter key in Profile → API Settings for AI classify — or tag subject manually.'; return; }
    const btn = $('#admClassifyBtn');
    const orig = btn.textContent;
    btn.disabled = true; btn.textContent = '✨ Classifying…';
    try {
      const out = await classifyQuestion(q);
      if (!out) { note.textContent = '⚠️ AI could not classify — try again or tag manually.'; return; }
      admClassified = out;
      $('#admSubject').value = out.subject;
      note.textContent = `✨ AI tagged: ${out.subject} · ${out.difficulty} · ${out.topic} — please verify the answer before adding.`;
    } finally { btn.disabled = false; btn.textContent = orig; }
  });
  $('#admAddBtn').addEventListener('click', addCustomQuestion);
  $('#admExportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ meta: { title: 'StudyPro Custom Question Bank', exported: new Date().toISOString() }, questions: store.state.customQuestions }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'studypro-custom-bank.json'; a.click(); URL.revokeObjectURL(a.href);
  });
  $('#admClearBtn').addEventListener('click', () => {
    if (confirm('Clear all custom questions?')) { store.state.customQuestions = []; store.save(); updateAdminCount(); renderMockLists(); populateFilterSelects(); toast('Custom bank cleared'); }
  });

  // mistake overlay chrome
  $('#mistakeClose').addEventListener('click', () => $('#mistakeOverlay').classList.add('hidden'));
  $('#mistakeClearBtn').addEventListener('click', () => { if (confirm('Clear the entire mistake notebook?')) { store.clearMistakes(); renderMistakes(); renderHome(); } });
  $('#vocabClose').addEventListener('click', () => $('#vocabOverlay').classList.add('hidden'));

  // hidden dev console (OpenCode bridge) — wires the 7-tap unlock gesture itself
  initDevConsole();

  // init dynamic content
  initChat();
  tickCountdown();
  setInterval(tickCountdown, 60000);
  store.save();       // persist defaults on first launch
  renderProfile();    // pre-render profile so it's instant on open

  // load content from API (live → offline fallback)
  await refreshContent(false);
  renderHome();
  renderMockLists();
  renderSubjectGrid();
}

function setStudyTab(name) {
  $$('.tabs [data-studytab]').forEach(t => t.classList.toggle('active', t.dataset.studytab === name));
  $('#pane-pyq').classList.toggle('hidden', name !== 'pyq');
  $('#pane-notes').classList.toggle('hidden', name !== 'notes');
  $('#pane-ca').classList.toggle('hidden', name !== 'ca');
  $('#pane-schemes').classList.toggle('hidden', name !== 'schemes');
}

function switchAITab(name) {
  $$('.ai-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.aitab === name));
  $('#ai-chat-pane').classList.toggle('hidden', name !== 'chat');
  $('#ai-planner-pane').classList.toggle('hidden', name !== 'planner');
  $('#ai-generator-pane').classList.toggle('hidden', name !== 'generator');
  $('#ai-coach-pane').classList.toggle('hidden', name !== 'coach');
}

function openVocab() {
  const todayIdx = new Date().getDate() % VOCAB.length;
  const wordOfDay = VOCAB[todayIdx];
  $('#vocabBody').innerHTML = `
    <div class="card" style="border-color:rgba(255,213,79,.35);margin-bottom:10px">
      <div class="note-h" style="color:var(--gold)">Word of the Day</div>
      <div style="font-size:1.6rem;font-weight:900">${escapeHTML(wordOfDay.word)}</div>
      <div class="small" style="margin-top:4px">${escapeHTML(wordOfDay.meaning)}</div>
      <div class="small muted" style="margin-top:2px">हिन्दी: ${escapeHTML(wordOfDay.hindi)}</div>
      <div class="small" style="margin-top:8px;font-style:italic;color:#c8d3f5">“${escapeHTML(wordOfDay.example)}”</div>
    </div>
    <div class="note-h">Full Word Bank</div>
    ${VOCAB.map(v => `<div class="pyq-item" style="margin-bottom:8px"><div style="font-weight:800">${escapeHTML(v.word)} <span class="muted small">— ${escapeHTML(v.hindi)}</span></div><div class="small" style="margin-top:2px">${escapeHTML(v.meaning)}</div><div class="small muted" style="margin-top:2px;font-style:italic">${escapeHTML(v.example)}</div></div>`).join('')}`;
  $('#vocabOverlay').classList.remove('hidden');
}

async function refreshContent(manual) {
  const [caRes, pyqRes] = await Promise.all([
    getCurrentAffairs().catch(() => null),
    getPYQs().catch(() => null),
  ]);
  if (caRes) { state.ca = caRes; state.caSource = caRes._source || 'offline'; renderCALists(); renderHomeCA(); }
  if (pyqRes) {
    state.pyqs = pyqRes.questions;
    populateFilterSelects(); renderExamChips(); applyPyqFilters(); renderMockLists();
  }
  renderAIStatus();
  if (manual) toast(state.caSource === 'live' ? '🟢 Live content synced from API' : '🟠 Offline snapshot loaded (API unreachable)');
}

function checkReminder() {
  const p = store.state.profile;
  if (!p.reminder) return;
  const now = new Date();
  const [hh, mm] = (p.reminderTime || '19:00').split(':').map(Number);
  if (now.getHours() === hh && now.getMinutes() === mm) {
    const key = 'studypro.reminderFired.' + now.toISOString().slice(0, 10);
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    toast('📚 Study time! Complete your daily 20 questions now.');
    if ('Notification' in window && Notification.permission === 'granted') new Notification('StudyPro', { body: '📚 Daily 20 Questions are waiting. Jai Hind!' });
    else if ('Notification' in window && Notification.permission !== 'denied') Notification.requestPermission();
  }
}

function updateAdminCount() { $('#admCountLine').textContent = `${store.state.customQuestions.length} custom questions saved on this device`; }

let admClassified = null; // set by "✨ AI classify" — applied to the next custom question saved
function addCustomQuestion() {
  const q = $('#admQuestion').value.trim();
  const opts = [$('#admA').value, $('#admB').value, $('#admC').value, $('#admD').value].map(s => s.trim());
  if (!q || opts.some(o => !o)) { toast('Fill the question and all 4 options'); return; }
  store.state.customQuestions.push({
    id: 'custom-' + Date.now(),
    exam: 'Custom',
    year: new Date().getFullYear(),
    subject: $('#admSubject').value,
    topic: admClassified?.topic || 'Custom',
    difficulty: admClassified?.difficulty || 'medium',
    question: q,
    options: opts,
    answer: Number($('#admAnswer').value),
    explanation: $('#admExplanation').value.trim(),
  });
  store.save(); updateAdminCount(); populateFilterSelects(); renderExamChips(); applyPyqFilters(); renderMockLists();
  admClassified = null; $('#admClassifyNote').textContent = 'AI classify uses your OpenRouter key to tag the question; answer stays verified by you.';
  $('#admQuestion').value = ''; $('#admA').value = ''; $('#admB').value = ''; $('#admC').value = ''; $('#admD').value = ''; $('#admExplanation').value = '';
  toast('✅ Question added to custom bank');
}

// expose for debugging in console
window.StudyPro = { store, get pyqs() { return state.pyqs; } };

boot().catch(err => { console.error(err); toast('Startup hiccup — content partially loaded'); });
