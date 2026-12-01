"""The website's market window: makes site/market.json and site/assets/market/ from the local market's built index.

    python build/site-market.py

Needs the market checked out in market/ and built (market/_site/index.json), and Pillow.
Run it again when the market changes, then rebuild the site (node site/build.mjs).
"""
import json, os, shutil, sys
from PIL import Image

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = os.path.join(root, 'market', '_site')
out_dir = os.path.join(root, 'site', 'assets', 'market')
idx = json.load(open(os.path.join(src, 'index.json'), encoding='utf-8'))
LANGS = ['zh-TW', 'zh-CN', 'en']

# start the folder afresh (it only ever holds what this script writes)
if os.path.isdir(out_dir):
    for f in os.listdir(out_dir):
        os.remove(os.path.join(out_dir, f))
os.makedirs(out_dir, exist_ok=True)

def to_webp(path, dest, width):
    im = Image.open(path).convert('RGBA')
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(dest, 'WEBP', quality=86, method=6)
    return im.size

def text(v):
    if isinstance(v, dict):
        return {l: v.get(l) or v.get('en') or next(iter(v.values())) for l in LANGS}
    return {l: v for l in LANGS}

data = {'widgets': [], 'plugins': [], 'themes': [], 'desks': []}
for w in idx['widgets']:
    a = os.path.join(src, 'assets', w['id'])
    item = {'id': w['id'], 'name': text(w['name']), 'desc': text(w.get('description', '')), 'author': w.get('author', ''),
            'perms': w.get('permissions', [])}
    if os.path.isdir(os.path.join(a, 'preview')):
        for l in LANGS:
            p = os.path.join(a, 'preview', f'instrument.{l}.webp')
            shutil.copyfile(p, os.path.join(out_dir, f"{w['id']}.{l}.webp"))
        item['pic'] = 'lang'
        item['size'] = list(Image.open(os.path.join(a, 'preview', 'instrument.en.webp')).size)
    elif os.path.exists(os.path.join(a, 'preview.png')):
        item['size'] = list(to_webp(os.path.join(a, 'preview.png'), os.path.join(out_dir, f"{w['id']}.webp"), 300))
        item['pic'] = 'one'
    data['widgets'].append(item)
for p in idx['plugins']:
    data['plugins'].append({'id': p['id'], 'name': text(p['name']), 'desc': text(p.get('description', '')), 'author': p.get('author', ''), 'version': p.get('version', '')})
for t in idx['themes']:
    for l in LANGS:
        to_webp(os.path.join(src, t['preview'][l]), os.path.join(out_dir, f"theme.{t['id']}.{l}.webp"), 640)
    data['themes'].append({'id': t['id'], 'name': text(t['name']), 'desc': text(t.get('description', '')), 'author': t.get('author', '')})
for d in idx['desks']:
    to_webp(os.path.join(src, d['preview']), os.path.join(out_dir, f"desk.{d['id']}.webp"), 720)
    data['desks'].append({'id': d['id'], 'name': text(d['name']), 'desc': text(d.get('description', '')), 'author': d.get('author', ''), 'count': len(d.get('widgets', []))})

json.dump(data, open(os.path.join(root, 'site', 'market.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print(len(data['widgets']), 'widgets,', len(data['plugins']), 'plugins,', len(data['themes']), 'themes,', len(data['desks']), 'desks;',
      sum(os.path.getsize(os.path.join(out_dir, f)) for f in os.listdir(out_dir)) // 1024, 'KiB of pictures')
