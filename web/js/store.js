// StudyPro store — localStorage-backed state: profile, progress, streak, points, badges, SRS, mistakes
const KEY = 'studypro.state.v1';

const DEFAULT_STATE = {
  profile: {
    name: 'Aspirant',
    targetExam: 'SSC CGL',
    targetDate: '2027-07-15',
    dailyGoal: 40,
    language: 'en',
    reminder: false,
    reminderTime: '19:00',
    webSearch: false,
  },
  endpoints: {
    ca: 'https://raw.githubusercontent.com/siddhantakakhael-cyber/studypro/main/content/current-affairs.json',
    pyq: 'https://raw.githubusercontent.com/siddhantakakhael-cyber/studypro/main/content/pyq.json',
    aiBase: 'https://openrouter.ai/api/v1',
    aiKey: '',
    aiModel: 'meta-llama/llama-3.3-70b-instruct:free',
  },
  stats: {
    points: 0,
    solved: 0,
    correct: 0,
    wrong: 0,
    skipped: 0,
    streak: 0,
    bestStreak: 0,
    lastActiveDate: null,      // YYYY-MM-DD
    activity: {},              // date -> {solved, correct, minutes}
    subjectStats: {},          // subject -> {solved, correct}
    studyMinutesToday: 0,
    studyDate: null,
  },
  chaptersDone: {},            // "Subject|Chapter" -> date
  noteBookmarks: [],           // chapter ids starred in notes reader
  bookmarks: [],               // question ids
  mistakes: [],                // {id, qid, question, yourAns, correctAns, subject, date}
  customQuestions: [],         // admin-added questions
  srs: {},                     // questionId -> {ease, interval, due, reps}
  bestScores: {},              // testId -> pct
  testsTaken: 0,
  badges: [],                  // badge ids earned
};

function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return deepClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    // shallow-merge with defaults so new fields survive upgrades
    const merged = deepClone(DEFAULT_STATE);
    for (const k of Object.keys(merged)) {
      if (parsed[k] !== undefined) {
        merged[k] = (typeof merged[k] === 'object' && !Array.isArray(merged[k]) && merged[k] !== null)
          ? Object.assign(merged[k], parsed[k]) : parsed[k];
      }
    }
    // Migrate anyone who still has the old OpenAI defaults → OpenRouter
    if (merged.endpoints.aiBase === 'https://api.openai.com/v1' && !(parsed.endpoints && parsed.endpoints.aiKey)) {
      merged.endpoints.aiBase = DEFAULT_STATE.endpoints.aiBase;
      merged.endpoints.aiModel = DEFAULT_STATE.endpoints.aiModel;
    }
    delete merged.profile.theme;
    return merged;
  } catch { return deepClone(DEFAULT_STATE); }
}

export const store = {
  state: load(),
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch (e) { console.error('save failed', e); } },
  reset() { this.state = deepClone(DEFAULT_STATE); this.save(); },

  todayKey() { return new Date().toISOString().slice(0, 10); },

  touchActivity() {
    const s = this.state.stats;
    const today = this.todayKey();
    if (s.studyDate !== today) { s.studyMinutesToday = 0; s.studyDate = today; }
    const act = s.activity[today] || { solved: 0, correct: 0, minutes: 0 };
    s.activity[today] = act;
    if (s.lastActiveDate !== today) {
      const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
      const yKey = yesterday.toISOString().slice(0, 10);
      s.streak = (s.lastActiveDate === yKey) ? s.streak + 1 : 1;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      s.lastActiveDate = today;
    }
  },

  recordAnswer(question, isCorrect) {
    this.touchActivity();
    const s = this.state.stats;
    const today = this.todayKey();
    s.solved += 1;
    if (isCorrect) { s.correct += 1; s.points += 10; } else { s.wrong += 1; }
    s.activity[today].solved += 1;
    if (isCorrect) s.activity[today].correct += 1;
    const subj = question.subject || 'GK';
    const ss = s.subjectStats[subj] || { solved: 0, correct: 0 };
    ss.solved += 1; if (isCorrect) ss.correct += 1;
    s.subjectStats[subj] = ss;
    // SM-2 bookkeeping for questions the user "touched"
    this.scheduleReview(question.id, isCorrect ? 4 : 1);
    this.save();
    this.checkBadges();
  },

  recordSkip() { this.touchActivity(); this.state.stats.skipped += 1; this.save(); },

  addStudyMinutes(min) {
    this.touchActivity();
    const s = this.state.stats;
    const today = this.todayKey();
    s.studyMinutesToday += min;
    s.activity[today].minutes = (s.activity[today].minutes || 0) + min;
    s.points += Math.floor(min / 3); // 1 point per 3 minutes of focused study
    this.save();
  },

  markChapterDone(key) { this.state.chaptersDone[key] = this.todayKey(); this.save(); },
  isChapterDone(key) { return !!this.state.chaptersDone[key]; },
  toggleNoteBookmark(id) {
    const i = this.state.noteBookmarks.indexOf(id);
    if (i >= 0) this.state.noteBookmarks.splice(i, 1); else this.state.noteBookmarks.push(id);
    this.save();
    return i < 0;
  },
  isNoteBookmarked(id) { return this.state.noteBookmarks.includes(id); },

  toggleBookmark(id) {
    const i = this.state.bookmarks.indexOf(id);
    if (i >= 0) this.state.bookmarks.splice(i, 1); else this.state.bookmarks.push(id);
    if (!this.state.srs[id]) this.state.srs[id] = { ease: 2.3, interval: 0, due: this.todayKey(), reps: 0 };
    this.save();
    return i < 0; // true if now bookmarked
  },
  isBookmarked(id) { return this.state.bookmarks.includes(id); },

  addMistake(question, yourAnsIdx) {
    const exists = this.state.mistakes.find(m => m.qid === question.id);
    const entry = {
      qid: question.id,
      question: question.question,
      yourAns: yourAnsIdx != null && question.options ? question.options[yourAnsIdx] : 'Not answered',
      correctAns: question.options ? question.options[question.answer] : '',
      subject: question.subject || 'GK',
      explanation: question.explanation || '',
      date: this.todayKey(),
    };
    if (exists) Object.assign(exists, entry); else this.state.mistakes.push(entry);
    this.save();
  },
  clearMistakes() { this.state.mistakes = []; this.save(); },

  // ---- SM-2 spaced repetition ----
  scheduleReview(id, quality /* 0-5 */) {
    if (!this.state.srs[id]) this.state.srs[id] = { ease: 2.3, interval: 0, due: this.todayKey(), reps: 0 };
    const c = this.state.srs[id];
    if (quality < 3) { c.reps = 0; c.interval = 1; }
    else {
      c.reps += 1;
      c.interval = c.reps === 1 ? 1 : c.reps === 2 ? 3 : Math.round(c.interval * c.ease);
      c.ease = Math.max(1.3, c.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
    }
    const due = new Date(); due.setDate(due.getDate() + c.interval);
    c.due = due.toISOString().slice(0, 10);
    this.save();
  },
  dueQuestionIds() {
    const today = this.todayKey();
    const fromBookmarks = this.state.bookmarks.filter(id => {
      const c = this.state.srs[id];
      return !c || c.due <= today;
    });
    return [...new Set([...fromBookmarks, ...Object.keys(this.state.srs).filter(id => this.state.srs[id].due <= today)])];
  },

  // ---- Badges ----
  badgeDefs() {
    const s = this.state.stats;
    return [
      { id: 'first_step', name: 'First Step', emoji: '🌱', ok: s.solved >= 1 },
      { id: 'streak7', name: '7-Day Streak', emoji: '🔥', ok: (s.bestStreak || 0) >= 7 },
      { id: 'centurion', name: 'Century (100)', emoji: '💯', ok: s.solved >= 100 },
      { id: 'marksman', name: 'Marksman 80%+', emoji: '🎯', ok: s.solved >= 50 && (s.correct / s.solved) >= 0.8 },
      { id: 'half_century', name: '50 Solved', emoji: '⚡', ok: s.solved >= 50 },
      { id: 'scholar_500', name: '500 Solved', emoji: '🏆', ok: s.solved >= 500 },
      { id: 'quiz_master', name: '20-Question Champ', emoji: '👑', ok: (this.state.bestScores['daily20'] || 0) >= 80 },
    ];
  },
  checkBadges() {
    let changed = false;
    for (const b of this.badgeDefs()) {
      if (b.ok && !this.state.badges.includes(b.id)) { this.state.badges.push(b.id); changed = true; }
    }
    if (changed) this.save();
  },

  recordTestResult(testId, pct) {
    this.state.testsTaken += 1;
    if (pct > (this.state.bestScores[testId] || 0)) this.state.bestScores[testId] = pct;
    this.state.stats.points += Math.round(pct / 10);
    this.save();
    this.checkBadges();
  },

  exportJSON() {
    const { aiKey, ...endpoints } = this.state.endpoints; // never export the API key
    return JSON.stringify({ ...this.state, endpoints }, null, 2);
  },
};
