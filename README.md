# StudyPro — AI Smart Study App 🎓

**SSC · Railway · UPSC/State PSC · Banking · Police & Defence** — a complete Android app for Indian competitive exams, built from the *AI Smart Study App* feature plan.

[![Build Android APK](https://github.com/siddhantakakhael-cyber/studypro/actions/workflows/build-apk.yml/badge.svg)](https://github.com/siddhantakakhael-cyber/studypro/actions/workflows/build-apk.yml)

## 📥 Download the APK

Grab `StudyPro-v1.0.0-debug.apk` from the [**Releases**](https://github.com/siddhantakakhael-cyber/studypro/releases) page (or from the latest CI run → *Artifacts*). Install on any Android 7.0+ phone — enable *"Install unknown apps"* when prompted. No Google Play services required.

## ✨ What's inside

| Feature (from spec) | Status |
|---|---|
| 🏠 Home Dashboard — daily target ring, exam countdown, motivation, pending chapters | ✅ Built |
| 📚 Competitive exams — SSC CGL/CHSL/MTS/GD, RRB NTPC/Group D/ALP, UPSC/State PSC, Banking, Police | ✅ Built |
| 🤖 AI Personal Teacher — doubt chat (offline tutor + optional live LLM), Hindi/English/Hinglish, voice input | ✅ Built |
| 📖 Study Material — 12 subjects, chapter-wise notes + formulas + important questions | ✅ Built |
| 📝 Mock Tests — full-length tests, subject-wise, previous-year papers, live timer, **−0.25 negative marking**, result analysis | ✅ Built |
| 📰 Current Affairs — **live daily sync from PIB / The Hindu / Indian Express / Livemint RSS via content API**, schemes, important days, CA quiz | ✅ Built |
| 🎓 Previous Year Questions — **126 real, source-tagged previous-year questions (2015–2023, all `verified: true`)**, filterable by exam/subject/year, search | ✅ Built |
| 🔁 Smart Learning — daily 20-question challenge, SM-2 spaced repetition, weak-topic detection, bookmarks | ✅ Built |
| 📊 Progress Report — accuracy, subject-wise bars, 35-day heatmap streak, study points | ✅ Built |
| 🎮 Gamification — streaks, points, badges, (offline) leaderboard | ✅ Built |
| 🌐 Language — English ⇄ हिन्दी switch for the whole UI | ✅ Built |
| 🎨 UI — clean white, flat, distraction-free (no dark mode, no gradients) | ✅ Built |
| 🔔 Reminders — daily study reminder (in-app + browser notifications) | ✅ Built |
| 🏆 Study Planner / Test Generator / Revision Coach — deterministic AI assistants | ✅ Built |
| ⚙️ Admin Panel — add custom questions, export/import question bank (JSON) | ✅ Built |
| ❌ Offline mode — entire app + bundled content snapshot works without internet | ✅ Built |
| 🎬 Video lectures | ⏳ External free sources only (no proprietary hosting); CTA reserved for v1.1 |

## 🔌 API connection (Current Affairs + PYQs)

The app treats **this repository as its content API** — no API keys, no servers to run:

| API | URL | Refreshed by |
|---|---|---|
| Current Affairs | `https://raw.githubusercontent.com/siddhantakakhael-cyber/studypro/main/content/current-affairs.json` | `.github/workflows/update-current-affairs.yml` — **every day 06:00 IST** from PIB, The Hindu, Indian Express, Livemint RSS |
| PYQ Bank | `https://raw.githubusercontent.com/siddhantakakhael-cyber/studypro/main/content/pyq.json` | curated (126 real verified questions, v1.1.0); app also merges your custom questions |

Both fall back to the **bundled snapshot** inside the APK when offline. Endpoints are configurable in-app: *Profile → API & Content Settings*. The PYQ bank contains real previous-year questions with answers + explanations (`content/pyq.json`).

**Live AI via OpenRouter (optional):** *Profile → API & Content Settings → Live AI via OpenRouter* — get a free key at [openrouter.ai](https://openrouter.ai), paste it there. Default model: `meta-llama/llama-3.3-70b-instruct:free` (swap for any of hundreds of models, e.g. `openai/gpt-4o-mini`, `google/gemini-2.0-flash-001`). Without a key, the AI Teacher uses a built-in offline tutor (polity, history, formulas, grammar, exam strategy). Your key never leaves the device (stored in `localStorage`, excluded from progress exports). *Profile → API & Content Settings → 🔌 Test OpenRouter connection* runs a 1-token ping and shows the exact reason on failure (401 key wrong · 402 credits · 404 model id · 429 rate limit · network) so you can fix it in seconds.

**AI extras (all on-device):** 🌐 *Google web-search answers* — toggle in the AI Teacher tab; routes the request via OpenRouter `:online` so answers are grounded in live Google results instead of model memory. 🧠 *On-device AI cache* — every live answer is cached on your phone (LRU, 100 entries, Profile → Clear AI cache anytime); repeated questions never hit the network. ✨ *AI question classification* — Admin panel can tag new custom questions (subject/difficulty/topic) via your key; the answer itself is always verified by you.

**100% real questions:** every mock, PYQ paper, grand mock and subject test is composed **only** from the source-tagged bank in `content/pyq.json` (SSC CGL/CHSL/MTS/GD, RRB NTPC/Group D/ALP, UPSC CDS, Banking PO/Clerk — 2015–2023, each entry `verified: true` with a `source` tag). No invented questions anywhere; the UI badges each item ✓ Real PYQ with its source.

### Content API schema

`current-affairs.json` → `meta`, `news[]` (auto), `schemes[]` (curated), `importantDays[]` (curated), `quiz[]` (CA quiz).
`pyq.json` → `meta`, `questions[]` (`id, exam, year, subject, topic, difficulty, question, options[], answer (index), explanation, source, verified`).

## 🏗️ Architecture

```
studypro/
├── web/                  # The app (vanilla ES modules — zero framework, works offline)
│   ├── index.html        #   5 tabs (Home|Study|Test|AI Teacher|Profile) + overlays
│   ├── css/style.css     #   clean white flat design system
│   └── js/               #   app.js (router/screens), store.js (state/SM-2/streaks/badges),
│                         #   api.js (content API + AI client + offline tutor), quiz.js (test engine),
│                         #   i18n.js (en/hi), data/ (exams, notes, vocab)
├── content/              # 📡 Public JSON APIs consumed by the app (repo-as-CMS)
├── scripts/
│   ├── fetch_current_affairs.py  # stdlib-only RSS aggregator (daily via GH Action)
│   ├── prepare_assets.sh         # syncs web/ + content/ into the Android shell
│   └── generate_icons.py         # app icon generator
├── android/              # Native shell: Java + WebView, ZERO third-party dependencies
│   └── app/src/main/…    #   MainActivity.java, mipmap icons, splash, network-security-config
└── .github/workflows/
    ├── build-apk.yml             # assembles + verifies the APK, uploads artifact
    └── update-current-affairs.yml# cron: daily 06:00 IST content sync
```

Why a WebView shell? The entire product logic lives in the web app (single source of truth, testable, updatable), and the APK is a thin, dependency-free native container — which is exactly why CI can build it with zero npm/gradle dependency risk.

## 🛠️ Build it yourself

**Cloud (no toolchain needed):** push to any branch → *Actions → Build Android APK* → download the `StudyPro-APK` artifact. Or locally:

```bash
bash scripts/prepare_assets.sh          # sync web + content into android assets
cd android
gradle :app:assembleDebug               # needs JDK 17 + Android SDK (platform 34)
# → app/build/outputs/apk/debug/app-debug.apk
```

**Web preview:** serve the repo root, e.g. `python3 -m http.server 8080`, open `http://localhost:8080/web/` (content is read from `/content/` — run `scripts/prepare_assets.sh` and open `android/app/src/main/assets/` instead if you want the exact APK bundle).

**Daily content sync test:** `python3 scripts/fetch_current_affairs.py` (requires network access to the RSS feeds; in this sandbox the feeds are unreachable, so the committed snapshot is the seed).

## 🔧 Hidden Dev Console (OpenCode bridge)

StudyPro has an undocumented power tool for you: a **hidden terminal** that talks to a **real OpenCode** (the open-source AI coding agent) running on *your* machine — the APK itself ships **zero** OpenCode and **no** credentials.

**Unlock it:** tap the `AI SMART STUDY` brand tag **7 times** (within 2.5 s). The console opens. 7 taps again (or `/lock`) hides and locks it. Same gesture as Android's developer-options trick.

**What it does once bridged** (`/help` inside):
- sends anything you type to your OpenCode **build** or **plan** agent (`/plan fix the bug`, `/build add a test`) and waits for the full answer in the terminal,
- `/ping` — health check your server, `/config` — point at it, `/dir` — scope the agent to a project path, `/session new|list`,
- plus genuinely useful **local** commands that work fully offline: `stats`, `streak`, `pyq <keyword>` (searches the 126 real PYQs), `cache` / `cache clear`, `mistakes`.

**Run OpenCode on the same phone (Termux → Ubuntu → OpenCode):**
```bash
# inside Termux (F-Droid build)
pkg install proot-distro && proot-distro install ubuntu
proot-distro login ubuntu
apt update && apt install -y curl nodejs npm
npm i -g opencode-ai
export OPENCODE_SERVER_PASSWORD='pick-a-strong-password'
opencode serve --port 4096 --hostname 127.0.0.1
```
Then in StudyPro: 7 taps on the brand tag → `/config http://127.0.0.1:4096 opencode pick-a-strong-password` → `/ping` → done. The app may now hold a real agent session with your code open on your phone. (Loopback HTTP is allowed for 127.0.0.1/localhost only; everything else stays TLS.)


**Free setup (no card, no key needed for models):** OpenCode is MIT open-source; its bundled `opencode` provider serves free models (list rotates — as of Dec 2026 e.g. `deepseek-v4.1-flash-free`, `hy4-flash-free`, `mimo-v2.6-flash-free`, `big-pickle`). In the TUI: `/models` → pick any `*Free*` entry; or headless: `opencode run --model opencode/deepseek-v4.1-flash-free "task"`. Notes: (1) ~daily usage cap — resets next day; (2) free models run only inside OpenCode; (3) data terms differ — `deepseek-v4.1-flash-free` / `hy4-flash-free` / `mimo-v2.6-flash-free` are zero-retention, while `big-pickle` / `flint-40b-free` / alpha-tier models may train on prompts and NVIDIA's `nemotron-3.5-*-free` is trial-only — don't paste secrets or personal data into those; (4) you can also point OpenCode at your OpenRouter key and use its `:free` models.

**Or on your PC/Linux/Mac:** `export OPENCODE_SERVER_PASSWORD=…; opencode serve --port 4096` and point `/config` at it (e.g. an SSH tunnel to `127.0.0.1:4096` — plain HTTP to LAN IPs is deliberately blocked by the app's network-security config).

⚠️ **Read before using:** the OpenCode **build** agent can edit files and run shell commands with your user rights — that's the point of it. Keep the server on `127.0.0.1`, always set `OPENCODE_SERVER_PASSWORD` (without it the server has no auth at all), and never expose port 4096 to the internet. The password lives only in the app's localStorage on your device; `/lock` hides the console but does not wipe the bridge config (`/config` to see/change it). This feature exists for your own dev machine — it is not a way to make the app phone home, and it is never required for studying.

## ⚠️ Honest limitations

- The leaderboard is an **offline estimate** against fixed aspirant profiles (no server backend yet).
- Notifications fire **while the app/web is open** (or via the browser) — not as background push. For true background push you'd need FCM + a backend.
- "Previous Year Papers" filter to the PYQs banked in `content/pyq.json` (126 verified real questions, all with source tags); expand the bank by editing that file or via the Admin panel import.
- Debug APK is self-signed for sideloading. For Play Store, configure a release keystore in `android/app/build.gradle`.
- Current-affairs *news* items are only as fresh as the last scheduled sync; schemes/important-days revision packs are curated and always available offline.
