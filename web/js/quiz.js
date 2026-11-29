// Quiz & Mock Test engine — timer, negative marking (−0.25), palette, review, analysis
import { store } from './store.js';

const NEGATIVE = 0.25;
const MARKS_CORRECT = 1;

const qs = (sel) => document.querySelector(sel);
const qsa = (sel) => [...document.querySelectorAll(sel)];

const quiz = {
  questions: [],
  index: 0,
  answers: {},   // idx -> optionIndex
  marked: {},    // idx -> true
  secondsLeft: 0,
  timerId: null,
  opts: {},
  finished: false,
};

const $timer = () => qs('#quizTimer');

function fmtTime(s) {
  const m = Math.floor(s / 60).toString().padStart(2, '0');
  const sec = (s % 60).toString().padStart(2, '0');
  return `⏱ ${m}:${sec}`;
}

export function startQuiz(questions, opts = {}) {
  if (!questions.length) return false;
  quiz.questions = opts.shuffle === false ? [...questions] : shuffle([...questions]);
  quiz.index = 0;
  quiz.answers = {};
  quiz.marked = {};
  quiz.opts = Object.assign({ title: 'Test', testId: 'custom', timeLimitMin: Math.max(5, questions.length), negativeMarking: true }, opts);
  quiz.secondsLeft = quiz.opts.timeLimitMin * 60;
  quiz.finished = false;

  qs('#quizOverlay').classList.remove('hidden');
  qs('#resultOverlay').classList.add('hidden');
  qs('#quizTotal').textContent = quiz.questions.length;
  renderQuestion();
  renderPalette();
  tickTimer(true);
  clearInterval(quiz.timerId);
  quiz.timerId = setInterval(() => tickTimer(false), 1000);
  return true;
}

function tickTimer(reset) {
  if (reset) { $timer().classList.remove('danger'); $timer().textContent = fmtTime(quiz.secondsLeft); return; }
  quiz.secondsLeft -= 1;
  if (quiz.secondsLeft <= 0) { $timer().textContent = '⏱ 00:00'; clearInterval(quiz.timerId); finishQuiz(); return; }
  if (quiz.secondsLeft <= 60) $timer().classList.add('danger');
  $timer().textContent = fmtTime(quiz.secondsLeft);
}

function renderQuestion() {
  const q = quiz.questions[quiz.index];
  const total = quiz.questions.length;
  qs('#quizIdx').textContent = quiz.index + 1;
  qs('#quizProgress').style.width = `${((quiz.index + 1) / total) * 100}%`;
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  qs('#quizBody').innerHTML = `
    <div class="quiz-subject">${escapeHTML(q.subject || 'General')}${q.topic ? ' · ' + escapeHTML(q.topic) : ''}${q.year ? ' · PYQ ' + q.year : ''}</div>
    <div class="quiz-q">${escapeHTML(q.question)}</div>
    <div class="quiz-options">
      ${q.options.map((o, i) => `
        <button class="quiz-opt ${quiz.answers[quiz.index] === i ? 'selected' : ''}" data-opt="${i}">
          <span class="opt-key">${letters[i] || i + 1}</span><span>${escapeHTML(o)}</span>
        </button>`).join('')}
    </div>`;
  qs('#quizPrev').disabled = quiz.index === 0;
  const isLast = quiz.index === total - 1;
  qs('#quizNext').classList.toggle('hidden', isLast);
  qs('#quizSubmit').classList.toggle('hidden', !isLast);
  qsa('#quizBody .quiz-opt').forEach(btn => btn.addEventListener('click', () => {
    quiz.answers[quiz.index] = Number(btn.dataset.opt);
    qsa('#quizBody .quiz-opt').forEach(b => b.classList.toggle('selected', Number(b.dataset.opt) === quiz.answers[quiz.index]));
    renderPalette();
  }));
  qsa('#quizPalette .pal-btn').forEach((b, i) => b.classList.toggle('current', i === quiz.index));
}

function renderPalette() {
  const el = qs('#quizPalette');
  el.innerHTML = quiz.questions.map((_, i) => {
    const cls = ['pal-btn'];
    if (quiz.answers[i] !== undefined) cls.push('answered');
    if (quiz.marked[i]) cls.push('marked');
    if (i === quiz.index) cls.push('current');
    return `<button class="${cls.join(' ')}" data-pal="${i}">${i + 1}</button>`;
  }).join('');
  qsa('#quizPalette .pal-btn').forEach(b => b.addEventListener('click', () => {
    quiz.index = Number(b.dataset.pal);
    renderQuestion();
  }));
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function finishQuiz() {
  if (quiz.finished) return;
  quiz.finished = true;
  clearInterval(quiz.timerId);

  let correct = 0, wrong = 0, skipped = 0;
  const perSubject = {}; // subject -> {total, correct}
  const mistakes = [];
  quiz.questions.forEach((q, i) => {
    const subj = q.subject || 'GK';
    const bucket = perSubject[subj] || (perSubject[subj] = { total: 0, correct: 0 });
    bucket.total += 1;
    const ans = quiz.answers[i];
    if (ans === undefined) { skipped += 1; store.recordSkip(); return; }
    const ok = ans === q.answer;
    store.recordAnswer(q, ok);
    if (ok) { correct += 1; bucket.correct += 1; }
    else {
      wrong += 1;
      store.addMistake(q, ans);
      mistakes.push({ question: q.question, yourAns: q.options[ans], correctAns: q.options[q.answer], subject: subj });
    }
  });
  const raw = correct * MARKS_CORRECT - (quiz.opts.negativeMarking ? wrong * NEGATIVE : 0);
  const max = quiz.questions.length * MARKS_CORRECT;
  const pct = Math.max(0, Math.round((correct / quiz.questions.length) * 100));
  const marks = Math.round(raw * 100) / 100;
  store.recordTestResult(quiz.opts.testId, pct);

  // ---- Result overlay ----
  qs('#quizOverlay').classList.add('hidden');
  qs('#resultOverlay').classList.remove('hidden');
  qs('#resultPct').textContent = `${pct}%`;
  qs('#rsCorrect').textContent = correct;
  qs('#rsWrong').textContent = wrong;
  qs('#rsSkipped').textContent = skipped;
  qs('#rsMarks').textContent = marks;
  const circ = 326.7;
  qs('#resultRing').style.strokeDashoffset = String(circ * (1 - pct / 100));
  const verdict = pct >= 85 ? '🏆 Outstanding! Topper material!'
    : pct >= 70 ? '🎉 Excellent! Keep it up!'
    : pct >= 50 ? '👍 Good effort — revise your mistakes!'
    : pct >= 35 ? '📚 Needs revision — check Mistake Notebook'
    : '💪 Don’t give up — weak topics detected!';
  qs('#resultVerdict').textContent = verdict;
  qs('#resultSub').textContent = `+${Math.round(pct / 10)} points earned · Best: ${store.state.bestScores[quiz.opts.testId] ?? pct}%`;

  qs('#resultBreakdown').innerHTML = Object.entries(perSubject).map(([subj, b]) => {
    const acc = b.total ? Math.round((b.correct / b.total) * 100) : 0;
    return `<div class="sp-row"><div class="sp-name">${escapeHTML(subj)}</div>
      <div class="sp-bar"><div class="sp-fill ${acc < 50 ? 'weak' : ''}" style="width:${acc}%"></div></div>
      <div class="sp-val">${b.correct}/${b.total}</div></div>`;
  }).join('');

  qs('#resultMistakes').innerHTML = mistakes.length
    ? mistakes.slice(0, 4).map(m => `<div style="margin:6px 0"><b>${escapeHTML(m.subject)}:</b> ${escapeHTML(m.question.slice(0, 110))}${m.question.length > 110 ? '…' : ''}<br>✔ ${escapeHTML(m.correctAns)}</div>`).join('') + (mistakes.length > 4 ? `<div class="muted">…and ${mistakes.length - 4} more in 📕 Mistake Notebook</div>` : '')
    : 'No mistakes — flawless! 🎉';
  return { correct, wrong, skipped, marks, pct };
}

export function wireQuizChrome(onExit) {
  qs('#quizExit').addEventListener('click', () => { clearInterval(quiz.timerId); qs('#quizOverlay').classList.add('hidden'); onExit && onExit(); });
  qs('#quizPrev').addEventListener('click', () => { if (quiz.index > 0) { quiz.index--; renderQuestion(); } });
  qs('#quizNext').addEventListener('click', () => { if (quiz.index < quiz.questions.length - 1) { quiz.index++; renderQuestion(); } });
  qs('#quizSubmit').addEventListener('click', finishQuiz);
  qs('#quizClear').addEventListener('click', () => { delete quiz.answers[quiz.index]; renderQuestion(); renderPalette(); });
  qs('#quizMark').addEventListener('click', () => { quiz.marked[quiz.index] = !quiz.marked[quiz.index]; renderPalette(); });
  qs('#resultCloseBtn').addEventListener('click', () => qs('#resultOverlay').classList.add('hidden'));
  qs('#reviewWrongBtn').addEventListener('click', () => { qs('#resultOverlay').classList.add('hidden'); const b = qs('#mistakeOverlay'); b && b.classList.remove('hidden'); document.dispatchEvent(new CustomEvent('studypro:open-mistakes')); });
}

function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export { escapeHTML };
