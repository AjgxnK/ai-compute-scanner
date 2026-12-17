#!/usr/bin/env python3
"""把生成的 1024 图标加工成 macOS .icns 与 Windows .ico"""
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'icon_raw.png')
OUT = os.path.join(HERE, 'icon_1024.png')


def rounded_mask(size, radius, ss=4):
    big = Image.new('L', (size * ss, size * ss), 0)
    d = ImageDraw.Draw(big)
    d.rounded_rectangle([0, 0, size * ss - 1, size * ss - 1], radius=radius * ss, fill=255)
    return big.resize((size, size), Image.LANCZOS)


def main():
    art = Image.open(SRC).convert('RGBA')
    canvas = 1024
    inner = 832
    top = 96
    art = art.resize((inner, inner), Image.LANCZOS)
    art.putalpha(rounded_mask(inner, int(inner * 0.2246)))

    icon = Image.new('RGBA', (canvas, canvas), (0, 0, 0, 0))
    # 柔和投影
    shadow = Image.new('RGBA', (canvas, canvas), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([(canvas - inner) // 2, top + 10, (canvas + inner) // 2, top + inner + 10],
                         radius=int(inner * 0.2246), fill=(0, 0, 0, 110))
    shadow = shadow.filter(ImageFilter.GaussianBlur(16))
    icon.alpha_composite(shadow)
    icon.alpha_composite(art, ((canvas - inner) // 2, top))
    icon.save(OUT)

    # ---- iconset ----
    iconset = os.path.join(HERE, 'icon.iconset')
    os.makedirs(iconset, exist_ok=True)
    specs = [(16, 'icon_16x16.png'), (32, 'icon_16x16@2x.png'), (32, 'icon_32x32.png'), (64, 'icon_32x32@2x.png'),
             (128, 'icon_128x128.png'), (256, 'icon_128x128@2x.png'), (256, 'icon_256x256.png'), (512, 'icon_256x256@2x.png'),
             (512, 'icon_512x512.png'), (1024, 'icon_512x512@2x.png')]
    for s, name in specs:
        icon.resize((s, s), Image.LANCZOS).save(os.path.join(iconset, name))

    # ---- ico ----
    icon.save(os.path.join(HERE, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    # ---- 渲染进程用 ----
    assets = os.path.join(HERE, '..', 'src', 'renderer', 'assets')
    os.makedirs(assets, exist_ok=True)
    icon.resize((256, 256), Image.LANCZOS).save(os.path.join(assets, 'icon.png'))
    print('icon built')


if __name__ == '__main__':
    main()
