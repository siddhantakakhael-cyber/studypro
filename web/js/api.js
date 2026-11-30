// StudyPro API layer — live content from JSON APIs with device cache + offline bundled fallback.
// Endpoints are configurable in Profile → API & Content Settings (defaults: this repo's raw URLs).
import { store } from './store.js';

const TIMEOUT_MS = 8000;
const CA_CACHE = 'studypro.cache.ca.v1';
const PYQ_CACHE = 'studypro.cache.pyq.v1';
const AI_CACHE = 'studypro.aicache.v1';
const AI_CACHE_CAP = 100;

async function fetchJSON(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

// Live API → device cache (localStorage) → bundled snapshot
async function loadContent(remoteUrl, localPath, cacheKey) {
  try {
    const data = await fetchJSON(remoteUrl);
    try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch { /* full */ }
    return { data, source: 'live' };
  } catch (e1) {
    console.warn('[StudyPro] live fetch failed, trying device cache:', e1.message);
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
      if (cached && cached.data) return { data: cached.data, source: 'cache' };
    } catch { /* fall through */ }
    console.warn('[StudyPro] device cache empty, using bundled snapshot');
    const data = await fetchJSON(localPath);
    return { data, source: 'offline' };
  }
}

export async function getCurrentAffairs() {
  const { data, source } = await loadContent(store.state.endpoints.ca, 'content/current-affairs.json', CA_CACHE);
  return { ...data, _source: source };
}

export async function getPYQs() {
  const { data, source } = await loadContent(store.state.endpoints.pyq, 'content/pyq.json', PYQ_CACHE);
  let bundled;
  try { bundled = await fetchJSON('content/pyq.json'); } catch { bundled = { questions: [] }; }
  const merged = new Map();
  for (const q of [...(bundled.questions || []), ...(data.questions || [])]) merged.set(q.id, q);
  return { questions: [...merged.values()], _source: source, meta: data.meta || bundled.meta };
}

/* =============== Local AI answer cache (device-only; never exported) =============== */
function readAICache() { try { return JSON.parse(localStorage.getItem(AI_CACHE) || '{}'); } catch { return {}; } }
function writeAICache(c) { try { localStorage.setItem(AI_CACHE, JSON.stringify(c)); } catch { /* ignore */ } }
function aiCacheKeyFor(model, text) { return model + '::' + String(text).trim().toLowerCase().slice(0, 180); }
export function aiCacheSize() { return Object.keys(readAICache()).length; }
export function clearAICache() { const n = aiCacheSize(); try { localStorage.removeItem(AI_CACHE); } catch { /* ignore */ } return n; }

// ================= AI Teacher =================

export function aiIsLive() { return !!(store.state.endpoints.aiKey || '').trim(); }

// One-tap diagnostics for Profile → API Settings. Returns {ok, status, detail, model}.
export async function testAIConnection() {
  const ep = store.state.endpoints;
  const model = ep.aiModel || 'meta-llama/llama-3.3-70b-instruct:free';
  const endpoint = `${ep.aiBase.replace(/\/+$/, '')}/chat/completions`;
  const t0 = Date.now();
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${(ep.aiKey || '').trim()}`,
        'HTTP-Referer': 'https://github.com/siddhantakakhael-cyber/studypro',
        'X-Title': 'StudyPro AI Smart Study',
      },
      body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }),
    });
    let detail = '';
    try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
    if (res.ok) return { ok: true, status: res.status, detail: `Model responded in ${Date.now() - t0} ms`, model };
    return { ok: false, status: res.status, detail, model };
  } catch (e) {
    return { ok: false, status: 0, detail: String(e && e.message || e), model };
  }
}

export async function askAI(userText, history = [], opts = {}) {
  const ep = store.state.endpoints;
  const useWeb = opts.webSearch ?? !!store.state.profile.webSearch;
  if (aiIsLive()) {
    let model = ep.aiModel || 'meta-llama/llama-3.3-70b-instruct:free';
    // OpenRouter: appending ':online' routes the request through its web-search plugin (Google-grounded answers)
    if (useWeb && /openrouter\.ai/i.test(ep.aiBase) && !/:online$/.test(model)) model += ':online';
    const cacheKey = aiCacheKeyFor(model, userText);
    const cache = readAICache();
    if (cache[cacheKey]) return { text: cache[cacheKey].text, fromCache: true, model };

    const sys = { role: 'system', content: SYSTEM_PROMPT };
    const msgs = [sys, ...history.slice(-8), { role: 'user', content: userText }];
    const endpoint = `${ep.aiBase.replace(/\/+$/, '')}/chat/completions`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${ep.aiKey}`,
        // OpenRouter ranking headers (harmless on other OpenAI-compatible APIs)
        'HTTP-Referer': 'https://github.com/siddhantakakhael-cyber/studypro',
        'X-Title': 'StudyPro AI Smart Study',
      },
      body: JSON.stringify({ model, messages: msgs, temperature: 0.4, max_tokens: 700 }),
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
      throw new Error(`HTTP ${res.status}${detail ? ' — ' + detail : ''}`);
    }
    const json = await res.json();
    const content = json.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error('Empty response from model — try another model id (e.g. meta-llama/llama-3.3-70b-instruct:free)');
    // Save to device cache (LRU, cap 100)
    cache[cacheKey] = { text: content, model, ts: Date.now() };
    const keys = Object.keys(cache);
    if (keys.length > AI_CACHE_CAP) {
      for (const [k] of keys.map(k => [k, cache[k].ts || 0]).sort((a, b) => a[1] - b[1]).slice(0, keys.length - AI_CACHE_CAP)) delete cache[k];
    }
    writeAICache(cache);
    return { text: content, fromCache: false, model };
  }
  return { text: offlineTutor(userText), fromCache: false, model: 'offline' };
}

// AI classification for Admin panel — returns {subject, difficulty, topic} or null
const SUBJECT_IDS = ['History', 'Geography', 'Polity', 'Economics', 'Physics', 'Chemistry', 'Biology', 'Math', 'Reasoning', 'GK', 'English', 'Hindi'];
export async function classifyQuestion(qText) {
  if (!aiIsLive()) return null;
  const ep = store.state.endpoints;
  try {
    const res = await fetch(`${ep.aiBase.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${ep.aiKey}`,
        'X-Title': 'StudyPro AI Smart Study',
      },
      body: JSON.stringify({
        model: ep.aiModel || 'meta-llama/llama-3.3-70b-instruct:free',
        temperature: 0,
        max_tokens: 90,
        messages: [
          { role: 'system', content: 'You classify Indian competitive-exam questions. Reply ONLY with strict JSON: {"subject":"one of History, Geography, Polity, Economics, Physics, Chemistry, Biology, Math, Reasoning, GK, English, Hindi","difficulty":"easy|medium|hard","topic":"2-3 word topic"}' },
          { role: 'user', content: String(qText).slice(0, 500) },
        ],
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const text = json.choices?.[0]?.message?.content || '';
    const match = text.match(/\{[^{}]+\}/);
    if (!match) return null;
    const out = JSON.parse(match[0]);
    const subject = SUBJECT_IDS.find(s => s.toLowerCase() === String(out.subject || '').toLowerCase()) || 'GK';
    const d = String(out.difficulty || '').toLowerCase();
    return { subject, difficulty: ['easy', 'medium', 'hard'].includes(d) ? d : 'medium', topic: String(out.topic || 'Custom').slice(0, 40) };
  } catch { return null; }
}

const SYSTEM_PROMPT = `You are StudyPro, an expert AI teacher for Indian competitive exams (SSC CGL/CHSL/MTS/GD, Railway NTPC/Group D/ALP, UPSC, State PSC, Banking PO/Clerk, Police & Defence).
Rules: Answer in the same language the student used (Hindi, English or Hinglish). Be concise (under 220 words). Give memory tricks (mnemonics) where useful. Mention the exam relevance (which exam asks this topic). If unsure of a fact, say so honestly. End with one related practice question.`;

// ---- Built-in offline tutor: keyword-matched knowledge base + formula solver ----
const KB = [
  { keys: ['article 32', 'article32', ' writ', 'habeas'], answer: `**Article 32** — "Constitutional remedies". Dr. Ambedkar called it the *heart and soul* of the Constitution. It lets citizens move the Supreme Court directly for enforcement of Fundamental Rights.\n\n**5 Writs**: Habeas Corpus (produce the body), Mandamus (we command), Prohibition (higher court stops lower court), Certiorari (quash illegal orders), Quo Warranto (by what authority).\n\n**Exam tip**: Article 226 gives High Courts the same power (plus for other purposes). SSC CGL/CHSL ask this almost every year.\n\nPractice: Which writ is issued against a person usurping a public office? (Quo Warranto)` },
  { keys: ['article 21a', '21-a', 'education right', 'shiksha adhikar'], answer: `**Article 21-A** — Right to free & compulsory education for children aged **6–14 years**, inserted by the **86th Constitutional Amendment Act, 2002**.\n\nIt made education a **Fundamental Right**. Related: **Article 45** (DPSP — free education for children, now reads with 21-A), **Article 51A(k)** (Fundamental Duty of parents to educate children 6–14).\n\n**Exam tip**: 86th Amendment also added Article 21A and modified Article 45.\n\nPractice: Which amendment added the Right to Education? (86th, 2002)` },
  { keys: ['preamble', 'प्रस्तावना'], answer: `**Preamble** — the soul of the Constitution. Begins with **"We the People of India"**.\n\nKey words: **Sovereign** (no external authority), **Socialist** (added 42nd Amdt 1976), **Secular** (42nd Amdt 1976), **Democratic**, **Republic** (elected head of state). Objectives: **Justice, Liberty, Equality, Fraternity**.\n\n**Landmark**: Kesavananda Bharati v. State of Kerala (1973) — Preamble is part of the Constitution but **cannot alter the basic structure**.\n\nPractice: Which case held the Preamble is part of the Constitution? (Kesavananda Bharati, 1973)` },
  { keys: ['fundamental duty', 'मौलिक कर्तव्य', '51a'], answer: `**Fundamental Duties — Article 51A, Part IV-A**, added by **42nd Amendment, 1976** (inspired by USSR).\n\nOriginally 10, now **11** (86th Amendment, 2002 added duty of parents to educate children 6–14). They are **non-justiciable** (court cannot enforce) but Parliament can enforce them by law.\n\nExamples: abide by the Constitution, promote harmony, protect environment, develop scientific temper (51A(h)), safeguard public property.\n\nPractice: How many Fundamental Duties? (11)` },
  { keys: ['battle of plassey', 'plassey', 'प्लासी'], answer: `**Battle of Plassey — 23 June 1757.**\n\nBritish (Robert Clive, ~3,000) defeated Nawab Siraj-ud-Daulah (~50,000) because **Mir Jafar betrayed** the Nawab — the deciding conspiracy of Plassey.\n\nResult: British got **diwani rights of Bengal** later (1765, after Buxar 1764) → start of British political dominance in India.\n\n**Memory trick**: Plassey = betrayal; Buxar = battle that won Diwani.\n\nPractice: Who betrayed Siraj-ud-Daulah at Plassey? (Mir Jafar)` },
  { keys: ['quit india', 'भारत छोड़ो'], answer: `**Quit India Movement — 8 August 1942**, Gowalia Tank Maidan, Bombay. Gandhiji gave the slogan **"Do or Die"** (करो या मरो).\n\nIt demanded an end to British rule; the Congress working committee was arrested the same night; mass strikes, parallel governments (ballia, satara) followed.\n\n**Memory trick**: 1942 = "Do or Die". 1930 = Dandi March. 1920 = Non-Cooperation. 1922 = Chauri Chaura end.\n\nPractice: Which session saw "Do or Die" slogan? (Bombay, 8 Aug 1942)` },
  { keys: ['important day', 'samvidhan divas', 'constitution day', 'संविधान दिवस'], answer: `**Constitution Day — 26 November** (Samvidhan Divas).\n\nThe Constitution was **adopted on 26 Nov 1949** and **came into force on 26 Jan 1950** (Republic Day). Constitution Day has been celebrated since 2015.\n\nQuick list: 15 Aug Independence · 26 Jan Republic · 28 Feb Science Day (Raman Effect 1928) · 21 June Yoga Day · 5 June Environment Day · 12 Jan Youth Day (Vivekananda).\n\nPractice: When did the Constitution come into force? (26 January 1950)` },
  { keys: ['pm kisan', 'pradhan mantri kisan', 'pm-kisan', 'किसान सम्मान'], answer: `**PM-KISAN (Pradhan Mantri Kisan Samman Nidhi)** — launched **24 Feb 2019**.\n\nBenefit: **₹6,000 per year** per eligible farmer family in **3 instalments of ₹2,000**, directly into bank accounts (DBT).\n\nMinistry: **Agriculture & Farmers Welfare**. Excludes income-tax payers, government employees, professionals.\n\nPractice: How much does PM-KISAN pay per year? (₹6,000)` },
  { keys: ['ayushman', 'pm-jay', 'आयुष्मान'], answer: `**Ayushman Bharat — PM-JAY** (Pradhan Mantri Jan Arogya Yojana), launched **23 Sep 2018** (Ranchi).\n\nBenefit: **₹5 lakh per family per year** cashless treatment for secondary & tertiary hospitalisation — world's largest government-funded health scheme.\n\nMinistry: **Health & Family Welfare**. Number of beneficiaries ≈ 10.74 crore poor & vulnerable families (~55 crore people).\n\nPractice: Ayushman Bharat health cover per family? (₹5 lakh)` },
  { keys: ['average speed', 'औसत चाल', 'avg speed'], answer: `**Average speed** when distance is equal: **2v₁v₂ / (v₁ + v₂)**.\n\nExample: 40 km/h one way, 60 km/h return → 2×40×60/100 = **48 km/h** (NOT 50!).\n\nWhy not the arithmetic mean? Because more time is spent at the slower speed.\n\nIf distances are unequal: total distance ÷ total time.\n\nPractice: 30 km/h and 60 km/h, equal distance — average? (40 km/h)` },
  { keys: ['compound interest', 'ci ', 'चक्रवृद्धि', 'simple interest', 'si '], answer: `**Simple Interest** = P×R×T/100.\n**Compound Interest** = P(1+R/100)ⁿ − P.\n\n**CI−SI for 2 years** = P×R²/10000 → e.g. ₹8,000 @5% for 2 yrs → 8000×25/10000 = **₹20**.\n\nFor 3 years: CI−SI = P×R²×(300+R)/1,000,000 → tricky, but 2-year formula is a direct SSC favourite.\n\nMemory: "CI minus SI = PR²" — the extra interest on the first year's interest.\n\nPractice: CI−SI on ₹10,000 @10% for 2 yrs? (₹100)` },
  { keys: ['time and work', 'कार्य और समय', 'pipe', 'work together'], answer: `**Time & Work formula**:\nIf A does work in 'a' days → 1-day work = 1/a. A+B together → **days = ab/(a+b)**.\n\nA: 10 days, B: 15 days → 150/25 = **6 days**.\n\n**Pipes**: same logic with +/− signs. A fills in 4h, leak empties in 6h → net 1/4−1/6 = 1/12 → 12 h.\n\n**Efficiency trick**: assume total work = LCM of days. A:10, B:15 → LCM 30 units → A=3/day, B=2/day → together 5/day → 6 days. Master the LCM method!\n\nPractice: A: 20 days, B: 30 days → together? (12 days)` },
  { keys: ['percentage', 'प्रतिशत'], answer: `**Percentage** = per hundred. x% of N = xN/100.\n\n**Fraction↔%**: 1/2=50, 1/3=33.33, 1/4=25, 1/5=20, 1/6=16.67, 1/8=12.5, 1/12=8.33.\n\n**Successive change** = a + b + ab/100 → +20% then +20% = +44%. A price up 20% then down 20% = **−4%** (a+b+ab/100 = 20−20−4).\n\n**Exam trick**: take CP=100 always. SP at 20% profit = 120; profit = 20 → easy mental math.\n\nPractice: Successive discounts 20% & 10% — single equivalent? (28%)` },
  { keys: ['ph of', 'ph scale', 'acid base', 'अम्ल'], answer: `**pH** = potential of Hydrogen. Scale 0–14.\n<7 acidic (HCl, lemon ~2, vinegar ~2.4), 7 neutral (pure water), >7 basic (baking soda ~8.3, soap ~10). **Human blood ≈ 7.4**.\n\n**Indicators**: litmus (red→acid/blue→base), phenolphthalein (colourless→pink in base), methyl orange.\n\nSSC staple: pH < 7 acid, pH = 7 neutral, pH > 7 base. Gastric juice ~1.5–2.\n\nPractice: pH of neutral solution? (7)` },
  { keys: ['mitochondria', 'powerhouse', 'कोशिका'], answer: `**Mitochondria — powerhouse of the cell.**\n\nSite of **cellular respiration** → produces **ATP** (energy currency). Double membrane, own DNA & 70S ribosomes (semi-autonomous organelle — endosymbiotic theory).\n\nQuick: Nucleus = control room, Ribosome = protein factory, Chloroplast = kitchen (plants), Golgi = post office, Lysosome = suicide bag.\n\nPractice: Which organelle has its own DNA & 70S ribosomes? (Mitochondria — and chloroplast)` },
  { keys: ['vitamin d', 'vitamin c', 'scurvy', 'rickets', 'विटामिन'], answer: `**Vitamin–Disease pairs** (very high exam weight):\nA – Night blindness (carrot), B₁ – Beriberi, B₂ – Cheilosis, B₁₂ – Pernicious anaemia, C – Scurvy (amla), D – Rickets (bones; sunlight), E – Sterility/fertility, K – Blood clotting (VK).\n\n**Memory trick**: "**K** for **K**lotting"; "**D** for **D**ead bones = rickets"; "**C** for **C**ut = wounds heal slowly = scurvy".\n\nPractice: Scurvy is caused by deficiency of? (Vitamin C)` },
  { keys: ['speed of light', 'light year', 'प्रकाश'], answer: `**Speed of light** in vacuum: **3 × 10⁸ m/s** (299,792 km/s).\n\n**Light year** = distance light travels in 1 year ≈ **9.46 × 10¹² km** (distance unit, NOT time!).\n\n**Sound** in air ≈ 340 m/s; faster in water (~1500) and steel (~5000). Light is ~8.7 lakh× faster than sound.\n\nPractice: Light year is a unit of? (Distance)` },
  { keys: ['समास', 'samas'], answer: `**समास (Compound words) — 6 types** with examples:\n1. **तत्पुरुष** = उत्तरपद प्रधान — राजपुत्र = राजा का पुत्र\n2. **कर्मधारय** = विशेषण+विशेष्य — नीलकंठ\n3. **द्विगु** = संख्या first — चौराहा (चार राहों का समूह)\n4. **द्वन्द्व** = दोनों पद प्रधान — माता-पिता, राम-श्याम\n5. **बहुव्रीहि** = तीसरा पद प्रधान — दशानन (रावण)\n6. **अव्ययीभाव** = अव्यय first — यथाशक्ति\n\n**Memory trick**: तत्पुरुष = "किसलिए/किसका" सवाल का जवाब। बहुव्रीहि = कोई तीसरा अर्थ।\n\nPractice: 'चतुर्भुज' में कौन सा समास? (बहुव्रीहि — विष्णु)` },
  { keys: ['पर्यायवाची', 'paryayvachi', 'synonym hindi'], answer: `**पर्यायवाची (Synonyms)** high-frequency:\nजल → नीर, वारि, सलिल, पानी | आग → अग्नि, अनल, पावक | सूर्य → रवि, भास्कर, दिनकर | चंद्रमा → शशि, राकेश, मयंक | पृथ्वी → धरा, वसुंधरा | पर्वत → गिरि, नग, अचल | आकाश → गगन, नभ, अंबर | कमल → पंकज, जलज\n\n**Practice set**: नीर का अर्थ? (पानी) · अनल का अर्थ? (आग)` },
  { keys: ['विलोम', 'vilom', 'antonym hindi'], answer: `**विलोम (Antonyms)**:\nआदि↔अंत · आस्तिक↔नास्तिक · लाभ↔हानि · आशा↔निराशा · सच्चा↔झूठा · उद्घाटन↔समापन · स्थायी↔अस्थायी · कृतज्ञ↔कृतघ्न · उत्थान↔पतन\n\n**Practice**: कृतज्ञ का विलोम? (कृतघ्न) · स्थायी का विलोम? (अस्थायी)` },
  { keys: ['republic day', 'गणतंत्र दिवस', '26 january'], answer: `**Republic Day — 26 January 1950**. The Constitution came into force on this day (adopted 26 Nov 1949).\n\nFirst Republic Day parade at Rajpath; Chief Guest is a foreign dignitary each year (rotating table of 10). Beating Retreat on 29 Jan at Vijay Chowk.\n\n**Confusing pairs**: 15 Aug = Independence (1947) · 26 Jan = Republic (1950) · 26 Nov = Constitution Day (adopted 1949, celebrated since 2015) · 23 March = Shaheed Diwas.\n\nPractice: Constitution came into force on? (26 January 1950)` },
  { keys: ['repo rate', 'reverse repo', 'rbi', 'monetary policy'], answer: `**RBI Monetary Policy**:\n**Repo rate** — RBI lends to banks (controls liquidity; ↑repo = tighter money). **Reverse repo** — banks park surplus with RBI. **Bank rate** — long-term lending. **CRR** — cash reserve (kept with RBI). **SLR** — statutory liquidity ratio (govt securities).\n\nRepo decided by **MPC** (6 members — 3 RBI + 3 Govt, chaired by RBI Governor); meets every ~2 months; target: **CPI inflation 4% ± 2%**.\n\nPractice: Who decides the repo rate? (Monetary Policy Committee)` },
  { keys: ['fiscal deficit', 'बजट', 'budget'], answer: `**Fiscal deficit** = total expenditure − (revenue receipts + non-debt capital receipts) = the Government's **total borrowing need**.\n\nPresentation: **1 February** since 2017 (earlier 28 Feb noon); Article **112** — Annual Financial Statement; Finance Minister presents; **FRBM Act 2003** caps it at **3% of GDP** (flexibly).\n\n**Revenue deficit** = revenue expenditure − revenue receipts. **Primary deficit** = fiscal deficit − interest payments.\n\nPractice: Union Budget is presented on which date? (1 February)` },
];

export function offlineTutor(q) {
  const text = q.toLowerCase();
  for (const entry of KB) {
    if (entry.keys.some(k => text.includes(k.toLowerCase()))) return entry.answer;
  }
  // Generic-but-honest fallback with exam strategy
  return `I don't have a verified offline answer for "${q.trim().slice(0, 80)}" yet.\n\n**What I can do offline**: polity (Articles, writs, amendments), history timelines, geography, economics (repo rate, fiscal deficit), physics/chemistry formulas, reasoning patterns, Hindi grammar, and exam strategy.\n\n**For full AI answers**: Profile → API Settings → paste your free **OpenRouter** key (openrouter.ai). Then I'll answer anything, live — hundreds of models, many free.\n\n**Meanwhile**: revise your **Mistake Notebook** (📕) — fixing old mistakes is the highest-return revision. Which topic is this doubt from? Try PYQ Bank → filter by subject and search the keyword.`;
}
