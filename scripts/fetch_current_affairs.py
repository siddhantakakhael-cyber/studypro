#!/usr/bin/env python3
"""
StudyPro — Daily Current Affairs aggregator.

Fetches Indian exam-relevant news from public RSS feeds, categorises items,
and rewrites content/current-affairs.json (preserving curated schemes,
important days and the CA quiz). The Android/web app reads this file via
its content API with a bundled offline fallback.

Runs inside .github/workflows/update-current-affairs.yml every day at 06:00 IST.
Stdlib only — no pip installs required.
"""
import json
import os
import re
import sys
import hashlib
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'content', 'current-affairs.json')

FEEDS = [
    # (name, url, category hint)
    ('PIB (Press Information Bureau)', 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1', 'national'),
    ('PIB Finance',                  'https://pib.gov.in/RssMain.aspx?ModId=3&Lang=1', 'economy'),
    ('The Hindu — National',         'https://www.thehindu.com/news/national/feeder/default.rss', 'national'),
    ('The Hindu — Business',         'https://www.thehindu.com/business/feeder/default.rss', 'economy'),
    ('The Hindu — Sport',            'https://www.thehindu.com/sport/feeder/default.rss', 'sports'),
    ('Indian Express — India',       'https://indianexpress.com/section/india/feed/', 'national'),
    ('Indian Express — Explained',   'https://indianexpress.com/section/explained/feed/', 'science'),
    ('Livemint — Economy',           'https://www.livemint.com/rss/economy', 'economy'),
]
TIMEOUT = 20
USER_AGENT = 'StudyPro/1.0 (+https://github.com/siddhantakakhael-cyber/studypro) PythonRSS'

CATEGORY_RULES = [
    ('sports',      r'cricket|football|olympic|medal|cup\b|tennis|hockey|sport|athlete|kabaddi|badminton|wrestling|asian games|world cup'),
    ('economy',     r'\brbi\b|repo rate|reverse repo|gdp|inflation|budget|fiscal|gst\b|sensex|nifty|market|bank|economy|finance|fdi\b|export|import|rupee|sebi'),
    ('schemes',     r'yojana|scheme|pradhan mantri|pm-|mission launched|inaugurat|cabinet approv|ministry launched|new portal|awas|kisan|ayushman|jan dhan'),
    ('science',     r'isro|satellite|rocket|chandrayaan|space|science|technology|artificial intelligence|\bai\b|vaccine|missile|quantum|semiconductor'),
    ('defence',     r'army|navy|air force|defence|defense|drdo|missile|border|military|exercise\b|gallantry|regiment'),
    ('international', r'summit|bilateral|g20|g7|united nations|\bun\b|unsc|treaty|foreign|world|global|china|pakistan|bangladesh|usa|summit'),
    ('national',    r'.*'),
]

def categorize(text: str) -> str:
    t = text.lower()
    for cat, pattern in CATEGORY_RULES:
        if re.search(pattern, t):
            return cat
    return 'national'

def strip_html(html: str) -> str:
    text = re.sub(r'<[^>]+>', ' ', html or '')
    text = re.sub(r'&nbsp;', ' ', text)
    text = re.sub(r'&amp;', '&', text)
    text = re.sub(r'&lt;', '<', text)
    text = re.sub(r'&gt;', '>', text)
    text = re.sub(r'&quot;', '"', text)
    text = re.sub(r'&#0?3?9;', "'", text)
    return re.sub(r'\s+', ' ', text).strip()

def parse_date(raw: str):
    if not raw:
        return None
    raw = raw.strip()
    for fmt in ('%a, %d %b %Y %H:%M:%S %z', '%a, %d %b %Y %H:%M:%S %Z',
                '%Y-%m-%dT%H:%M:%S%z', '%Y-%m-%dT%H:%M:%SZ'):
        try:
            dt = datetime.strptime(raw, fmt)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone(timedelta(hours=5, minutes=30))).isoformat(timespec='seconds')
        except ValueError:
            continue
    return raw  # keep raw string if unparseable; frontend Date() is forgiving

def fetch_feed(name: str, url: str, hint: str):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            blob = resp.read()
    except Exception as exc:  # network errors are per-feed, never fatal
        print(f'  ! feed failed [{name}]: {exc}', file=sys.stderr)
        return []
    items = []
    try:
        root = ET.fromstring(blob)
    except ET.ParseError as exc:
        print(f'  ! XML parse failed [{name}]: {exc}', file=sys.stderr)
        return []
    for item in root.iter():
        tag = item.tag.split('}')[-1]
        if tag not in ('item', 'entry'):
            continue
        def child_text(*names):
            for child in item:
                ctag = child.tag.split('}')[-1]
                if ctag in names and child.text:
                    return child.text.strip()
            return ''
        title = strip_html(child_text('title'))
        if not title:
            continue
        link = child_text('link')
        if not link:  # atom: <link href="..."/>
            for child in item:
                if child.tag.split('}')[-1] == 'link' and child.get('href'):
                    link = child.get('href')
                    break
        desc = strip_html(child_text('description', 'summary', 'content'))[:320]
        pub = parse_date(child_text('pubDate', 'published', 'updated', 'date'))
        items.append({
            'id': 'n-' + hashlib.sha1((link or title).encode('utf-8')).hexdigest()[:12],
            'title': title,
            'summary': desc,
            'source': name,
            'category': categorize(title + ' ' + desc) if hint == 'auto' else (categorize(title + ' ' + desc) or hint),
            'published': pub,
            'url': link,
        })
    print(f'  ✓ {name}: {len(items)} items')
    return items

def main():
    print('StudyPro current-affairs sync —', datetime.now(timezone.utc).isoformat())
    news = []
    for name, url, hint in FEEDS:
        news.extend(fetch_feed(name, url, hint))

    # Deduplicate by normalised title, keep newest first, cap at 45
    seen, unique = set(), []
    def ts(item):
        try:
            return datetime.fromisoformat(item['published']).timestamp()
        except Exception:
            return 0
    for item in sorted(news, key=ts, reverse=True):
        key = re.sub(r'[^a-z0-9]', '', item['title'].lower())[:80]
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    unique = unique[:45]

    if not unique:
        print('WARNING: no news items fetched from any feed — keeping existing file unchanged.', file=sys.stderr)
        return 0

    # Preserve curated sections (schemes / importantDays / quiz) from the existing file
    curated = {'schemes': [], 'importantDays': [], 'quiz': []}
    if os.path.exists(OUT):
        try:
            with open(OUT, 'r', encoding='utf-8') as fh:
                existing = json.load(fh)
            for k in curated:
                curated[k] = existing.get(k, [])
        except Exception as exc:
            print(f'WARNING: could not read existing JSON ({exc}); curated sections will be empty.', file=sys.stderr)

    ist = timezone(timedelta(hours=5, minutes=30))
    out = {
        'meta': {
            'title': 'StudyPro Current Affairs API',
            'description': 'Daily current affairs refreshed automatically at 06:00 IST from PIB, The Hindu, Indian Express and Livemint RSS feeds. Read by the StudyPro app via this content API (bundled offline fallback inside the APK).',
            'version': '1.1.0',
            'updated': datetime.now(ist).isoformat(timespec='seconds'),
            'language': ['en', 'hi'],
            'itemCount': len(unique),
        },
        'news': unique,
        **curated,
    }
    tmp = OUT + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, OUT)
    print(f'Wrote {OUT} with {len(unique)} news items.')
    return 0

if __name__ == '__main__':
    sys.exit(main())
