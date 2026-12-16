"""GameForge 아이콘 생성기: 모루 위에서 벼려지는 십자키.

python tools/make_icon.py  →  build/icon.png(1024), build/icon.ico, electron/icon.png, renderer/icon.png
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
S = 4          # 슈퍼샘플링 배수
N = 1024 * S   # 작업 캔버스

AMBER = (224, 164, 88)
AMBER_DARK = (166, 108, 48)
AMBER_LIGHT = (246, 205, 140)
HOT = (255, 226, 150)


def p(*xy):
    return [v * S for v in xy]


def gradient_bg():
    top, bottom = (49, 43, 60), (21, 19, 27)
    bg = Image.new("RGBA", (N, N))
    d = ImageDraw.Draw(bg)
    for y in range(N):
        t = y / (N - 1)
        d.line([(0, y), (N, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(top, bottom)) + (255,))
    mask = Image.new("L", (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle(p(40, 40, 984, 984), radius=220 * S, fill=255)
    out = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    out.paste(bg, (0, 0), mask)
    # 가장자리 얇은 테
    ImageDraw.Draw(out).rounded_rectangle(p(40, 40, 984, 984), radius=220 * S, outline=(255, 255, 255, 28), width=6 * S)
    return out, mask


def glow(center, radius, color, alpha):
    layer = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    cx, cy = center
    ImageDraw.Draw(layer).ellipse(p(cx - radius, cy - radius, cx + radius, cy + radius), fill=color + (alpha,))
    return layer.filter(ImageFilter.GaussianBlur(radius * S * 0.45))


def dpad(d, cx, cy, arm, thick, fill, r):
    h = thick / 2
    d.rounded_rectangle(p(cx - arm, cy - h, cx + arm, cy + h), radius=r * S, fill=fill)
    d.rounded_rectangle(p(cx - h, cy - arm, cx + h, cy + arm), radius=r * S, fill=fill)


def spark(d, cx, cy, size, fill):
    s, w = size, size * 0.22
    d.polygon(p(cx, cy - s, cx + w, cy - w, cx + s, cy, cx + w, cy + w, cx, cy + s, cx - w, cy + w, cx - s, cy, cx - w, cy - w), fill=fill)


def main():
    img, mask = gradient_bg()

    # 모루 위 불빛
    img.alpha_composite(glow((512, 420), 300, AMBER, 120))

    d = ImageDraw.Draw(img)
    # 모루 몸통 (그림자 쪽 먼저)
    anvil = p(
        292, 560,   # 윗면 왼쪽
        812, 560,   # 윗면 오른쪽
        812, 628,
        716, 628,
        650, 712,   # 허리
        704, 790,
        724, 856,   # 받침 오른쪽 아래
        300, 856,
        320, 790,
        374, 712,
        310, 628,
        250, 628,
        150, 580,   # 뿔 끝
        250, 560,
    )
    d.polygon(anvil, fill=AMBER)
    # 아래쪽 그늘
    d.polygon(p(650, 712, 704, 790, 724, 856, 300, 856, 320, 790, 374, 712), fill=AMBER_DARK)
    # 윗면 반사
    d.polygon(p(250, 560, 812, 560, 812, 584, 230, 584, 150, 580), fill=AMBER_LIGHT)

    # 벼려지는 십자키
    img.alpha_composite(glow((520, 400), 170, HOT, 170))
    d = ImageDraw.Draw(img)
    cx, cy = 520, 410
    dpad(d, cx, cy, 150, 104, HOT, 26)
    # 방향 화살표와 가운데 홈
    arrow = (205, 140, 66)
    a, t = 108, 26  # 화살표 위치, 크기
    d.polygon(p(cx, cy - a - t, cx + t, cy - a + t * 0.4, cx - t, cy - a + t * 0.4), fill=arrow)
    d.polygon(p(cx, cy + a + t, cx + t, cy + a - t * 0.4, cx - t, cy + a - t * 0.4), fill=arrow)
    d.polygon(p(cx - a - t, cy, cx - a + t * 0.4, cy - t, cx - a + t * 0.4, cy + t), fill=arrow)
    d.polygon(p(cx + a + t, cy, cx + a - t * 0.4, cy - t, cx + a - t * 0.4, cy + t), fill=arrow)
    d.ellipse(p(cx - 30, cy - 30, cx + 30, cy + 30), fill=(238, 190, 112))

    # 불똥
    spark(d, 760, 250, 46, HOT)
    spark(d, 300, 290, 30, AMBER_LIGHT)
    spark(d, 700, 470, 22, AMBER_LIGHT)

    # 둥근 사각형 밖은 투명하게
    alpha = Image.composite(img.getchannel("A"), Image.new("L", (N, N), 0), mask)
    img.putalpha(alpha)
    big = img.resize((1024, 1024), Image.LANCZOS)

    (ROOT / "build").mkdir(exist_ok=True)
    big.save(ROOT / "build" / "icon.png")
    big.save(ROOT / "build" / "icon.ico", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    big.resize((512, 512), Image.LANCZOS).save(ROOT / "electron" / "icon.png")
    big.resize((128, 128), Image.LANCZOS).save(ROOT / "renderer" / "icon.png")
    # 작은 크기 확인용
    sheet = Image.new("RGBA", (16 + 32 + 48 + 256 + 50, 260), (40, 40, 40, 255))
    x = 10
    for s in (16, 32, 48, 256):
        sheet.alpha_composite(big.resize((s, s), Image.LANCZOS), (x, 2))
        x += s + 10
    sheet.save(ROOT / "build" / "icon-preview.png")
    print("아이콘 저장 완료")


if __name__ == "__main__":
    main()
