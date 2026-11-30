#!/usr/bin/env python3
"""StudyPro icon generator — navy gradient rounded-square with graduation cap."""
import math, os
from PIL import Image, ImageDraw, ImageFilter

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def make_icon(size, out_path):
    S = size * 4  # supersample
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # rounded-rect mask
    radius = int(S * 0.235)
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=255)
    # diagonal navy gradient fill
    grad = Image.new('RGB', (S, S))
    top, bot = (24, 42, 82), (6, 13, 34)
    px = grad.load()
    for y in range(S):
        for x in range(0, S, 4):
            t = (x + y) / (2 * S)
            c = lerp(top, bot, t)
            for dx in range(4):
                if x + dx < S: px[x + dx, y] = c
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    # subtle circuit dots
    dot_c = (60, 82, 130)
    for i, (fx, fy) in enumerate([(0.18, 0.22), (0.82, 0.18), (0.16, 0.78), (0.85, 0.72), (0.5, 0.88)]):
        r = S * 0.022
        d.ellipse([fx * S - r, fy * S - r, fx * S + r, fy * S + r], fill=dot_c + (160,))
    # open book shape (saffron, bottom)
    bw, bh = S * 0.46, S * 0.20
    bx, by = S * 0.27, S * 0.60
    d.polygon([(bx, by), (S * 0.5, by + S * 0.045), (S * 0.5, by + bh), (bx, by + bh - S * 0.045)], fill=(255, 153, 51))
    d.polygon([(S - bx, by), (S * 0.5, by + S * 0.045), (S * 0.5, by + bh), (S - bx, by + bh - S * 0.045)], fill=(244, 123, 32))
    d.line([(S * 0.5, by + S * 0.045), (S * 0.5, by + bh)], fill=(120, 53, 4), width=int(S * 0.012))
    # page lines
    for off in (0.035, 0.085, 0.135):
        y = by + S * off + S * 0.03
        d.line([(bx + S * 0.045, y), (S * 0.5 - S * 0.05, y + S * 0.012)], fill=(120, 53, 4), width=int(S * 0.008))
        d.line([(S - bx - S * 0.045, y), (S * 0.5 + S * 0.05, y + S * 0.012)], fill=(120, 53, 4), width=int(S * 0.008))
    # graduation cap (gold, top)
    cx, cy = S * 0.5, S * 0.335
    cap_w, cap_h = S * 0.46, S * 0.155
    # board (rhombus)
    d.polygon([(cx, cy - cap_h / 2), (cx + cap_w / 2, cy), (cx, cy + cap_h / 2), (cx - cap_w / 2, cy)], fill=(255, 213, 79))
    d.polygon([(cx, cy - cap_h / 2), (cx + cap_w / 2, cy), (cx, cy + cap_h / 2), (cx - cap_w / 2, cy)], outline=(120, 83, 4), width=int(S * 0.008))
    # cap body
    bw2, bh2 = S * 0.24, S * 0.115
    d.rounded_rectangle([cx - bw2 / 2, cy, cx + bw2 / 2, cy + bh2], radius=int(S * 0.02), fill=(255, 183, 3))
    # button + tassel
    d.ellipse([cx - S * 0.016, cy - S * 0.016, cx + S * 0.016, cy + S * 0.016], fill=(120, 83, 4))
    d.line([(cx + cap_w / 2, cy), (cx + cap_w / 2, cy + S * 0.16)], fill=(255, 153, 51), width=int(S * 0.014))
    d.ellipse([cx + cap_w / 2 - S * 0.03, cy + S * 0.16 - S * 0.03, cx + cap_w / 2 + S * 0.03, cy + S * 0.16 + S * 0.03], fill=(255, 153, 51))
    # downscale with antialiasing
    img = img.resize((size, size), Image.LANCZOS)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    img.save(out_path, 'PNG')

if __name__ == '__main__':
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    targets = {
        'web/assets/icons/icon-192.png': 192,
        'web/assets/icons/icon-512.png': 512,
        'android/app/src/main/res/mipmap-mdpi/ic_launcher.png': 48,
        'android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png': 48,
        'android/app/src/main/res/mipmap-hdpi/ic_launcher.png': 72,
        'android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png': 72,
        'android/app/src/main/res/mipmap-xhdpi/ic_launcher.png': 96,
        'android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png': 96,
        'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png': 144,
        'android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png': 144,
        'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png': 192,
        'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png': 192,
    }
    for rel, size in targets.items():
        make_icon(size, os.path.join(root, rel))
        print('wrote', rel)
