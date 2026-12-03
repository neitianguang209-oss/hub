# 作品のポスター画像を Wikipedia から探す(日本語版で記事を見つけ→英語版の記事の代表画像)。
# 使い方: python -I find-posters.py 入力.json 出力.json
#   入力: [[id, title, category, year], ...]  出力: {id: url}
import json, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request

UA = 'HubPosterFinder/1.0 (personal, non-commercial; https://neitianguang209-oss.github.io/hub/)'

def get(host, params):
    q = urllib.parse.urlencode({**params, 'format': 'json', 'formatversion': 2})
    req = urllib.request.Request(f'https://{host}/w/api.php?{q}', headers={'User-Agent': UA})
    for i in range(6):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(5 * (i + 1))  # 混んでいるときは待ってやり直す
    raise RuntimeError('429')

def clean(t):
    t = re.sub(r'[（(][^）)]*[）)]', '', t)
    t = re.sub(r'\s*(シリーズ|三部作|旧三部作)$', '', t.strip())
    return t.strip()

def thumb(host, title):
    d = get(host, {'action': 'query', 'titles': title, 'prop': 'pageimages', 'pilicense': 'any', 'pithumbsize': 400, 'redirects': 1})
    p = d['query']['pages'][0]
    return p.get('thumbnail', {}).get('source')

def key(t):
    t = unicodedata.normalize('NFKC', t).lower()
    return re.sub(r"[\s・、。,.!?'\"“”:;&/\-‐—–~〜×☆★【】「」『』()（）\[\]!！]", '', t)

def same(q, hit):
    a, b = key(q), key(re.sub(r'\s*\(.*\)$', '', hit))
    return a and b and (a in b or b in a)

def find(title, cat, year):
    q = clean(title)
    hint = {'movie': '映画', 'drama': 'テレビドラマ', 'anime': 'アニメ', 'other': '番組'}.get(cat, '')
    s = get('ja.wikipedia.org', {'action': 'query', 'list': 'search', 'srsearch': f'{q} {hint}', 'srlimit': 5})
    hits = [h['title'] for h in s['query']['search'] if same(q, h['title'])]
    for h in hits[:2]:
        d = get('ja.wikipedia.org', {'action': 'query', 'titles': h, 'prop': 'langlinks|pageimages', 'lllang': 'en', 'pilicense': 'any', 'pithumbsize': 400, 'redirects': 1})
        p = d['query']['pages'][0]
        en = (p.get('langlinks') or [{}])[0].get('title')
        if en:
            u = thumb('en.wikipedia.org', en)
            if u: return u, h, en
        if p.get('thumbnail'): return p['thumbnail']['source'], h, ''
    return None, (hits[0] if hits else ''), ''

src, dst = sys.argv[1], sys.argv[2]
works = json.load(open(src, encoding='utf-8'))
try:
    out = json.load(open(dst, encoding='utf-8'))  # 途中から続ける
except FileNotFoundError:
    out = {}
for i, (wid, title, cat, year) in enumerate(works):
    if wid in out: continue
    try:
        u, ja, en = find(title, cat, year)
    except Exception as e:  # 通信の失敗は飛ばす
        u, ja, en = None, f'ERR {e}', ''
    print(f'{i+1:3} {title} -> {ja} / {en} : {"OK" if u else "--"}', flush=True)
    if u: out[wid] = u
    time.sleep(1.2)
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('found', len(out), 'of', len(works))
