# ハブのアイコン: 生成りの地にポンチョのかえる。持ち物は映画のカチンコ(読書記録のかえると同じ形で描く)
# 使い方: C:\ProgramData\anaconda3\python.exe -I icons\make_icons.py
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
BG = (246, 241, 229)
GREEN, DARK, PINK = (141, 196, 139), (31, 51, 33), (217, 164, 145)
PONCHO, COLLAR, CREAM = (210, 148, 76), (176, 114, 45), (250, 247, 236)
K = 4  # 512 の座標を4倍で描いて縮める

def draw():
    im = Image.new('RGB', (512 * K, 512 * K), BG)
    d = ImageDraw.Draw(im)
    s = lambda *v: [x * K for x in v]
    el = lambda x0, y0, x1, y1, c: d.ellipse(s(x0, y0, x1, y1), fill=c)
    # 頭と目
    el(133, 67, 229, 163, GREEN); el(283, 67, 379, 163, GREEN); el(113, 104, 399, 300, GREEN)
    for cx in (181, 331):
        el(cx - 26, 97, cx + 26, 149, CREAM); el(cx - 14, 109, cx + 14, 137, DARK)
    el(136, 200, 172, 236, PINK); el(340, 200, 376, 236, PINK)
    d.arc(s(194, 168, 318, 242), 35, 145, fill=DARK, width=10 * K)
    for x, y in ((209, 223), (303, 223)):
        el(x - 5, y - 5, x + 5, y + 5, DARK)
    # ポンチョ
    d.polygon(s(256, 270, 340, 292, 437, 428, 360, 446, 256, 453, 152, 446, 75, 428, 172, 292), fill=PONCHO)
    d.arc(s(176, 222, 336, 308), 38, 142, fill=COLLAR, width=11 * K)
    # カチンコ(下の板と、開いた上の腕)
    d.rounded_rectangle(s(176, 352, 336, 448), radius=9 * K, fill=DARK)
    d.rounded_rectangle(s(188, 388, 324, 436), radius=4 * K, fill=CREAM)
    for x in (186, 226, 266, 306):
        d.polygon(s(x, 380, x + 18, 360, x + 36, 360, x + 18, 380), fill=CREAM)
    arm = Image.new('RGBA', (176 * K, 40 * K), (0, 0, 0, 0))
    a = ImageDraw.Draw(arm)
    a.rounded_rectangle([8 * K, 8 * K, 168 * K, 32 * K], radius=5 * K, fill=DARK)
    for x in (18, 58, 98, 138):
        a.polygon([v * K for v in (x, 29, x + 14, 11, x + 30, 11, x + 16, 29)], fill=CREAM)
    arm = arm.rotate(11, expand=True, resample=Image.BICUBIC)
    im.paste(arm, (170 * K, 307 * K), arm)
    # 手
    el(150, 374, 200, 416, GREEN); el(312, 374, 362, 416, GREEN)
    return im

art = draw()

def render(size, scale):
    big = 1024
    w = int(big * scale)
    pic = art.resize((w, w), Image.LANCZOS)
    c = Image.new('RGB', (big, big), BG)
    c.paste(pic, ((big - w) // 2, (big - w) // 2))
    return c.resize((size, size), Image.LANCZOS)

for name, size, scale in [('icon-180', 180, 1.0), ('icon-192', 192, 1.0), ('icon-512', 512, 1.0), ('icon-maskable-512', 512, .82), ('favicon-32', 32, 1.12)]:
    render(size, scale).save(ROOT / f'{name}.png')
print('ok')
