"""
BOOM TEAM Official Brand Identity Master Asset Generator (CAD-Exact Vector Geometry)
Constructs laser-precise mathematical SVG Bezier & Arc paths matching the official
BOOM TEAM Modular BT Brand Identity Sheet (`#FF4D00` BOOM Orange, `#111111` Jet Black,
`#FFFFFF` Pure White, `#F7F7F5` Warm Neutral, `#EAEAEA` Border), uploads the complete
brand asset suite into `apps/web/public/brand/`, and generates supersampled native
Desktop & Web PWA icons (`icon.ico`, `32x32`, `128x128`, `256x256`, `512x512`).
"""

import json
import math
import shutil
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
BRAND_KIT_DIR = Path(r"C:\my_projects\BOOM_TEAM_Brand_Identity_Kit")
TAURI_ICONS = ROOT / "apps" / "agent" / "src-tauri" / "icons"
WEB_PUBLIC = ROOT / "apps" / "web" / "public"
WEB_BRAND_DIR = WEB_PUBLIC / "brand"
WEB_APP_ICON_SVG = ROOT / "apps" / "web" / "src" / "app" / "icon.svg"

BT_ORANGE = "#FF4D00"
BT_ORANGE_RGB = (255, 77, 0, 255)
BT_BLACK = "#111111"
BT_BLACK_RGB = (17, 17, 17, 255)
BT_WHITE = "#FFFFFF"
BT_WHITE_RGB = (255, 255, 255, 255)
BT_BORDER_RGB = (234, 234, 234, 255)

# Exact kappa for 90-degree circular cubic Bezier approximation
K = 0.5522847498

# ============================================================================
# Pure CAD SVG Paths in 256x256 ViewBox (Measured 1:1 from Official Brand Sheet)
# Grid:
#   Left col: x = [20 .. 108] (w=88) | Gutter = 16 | Right col: x = [124 .. 236] (w=112)
#   Top row:  y = [44 .. 116] (h=72) | Gutter = 16 | Bot row:   y = [132 .. 212] (h=80)
# ============================================================================

# 1. Top-Left BOOM Orange Module:
#    TL r=22, TR r=16, BR sweeping r=34, BL r=22
ORANGE_D = (
    "M 42 44 "
    "L 92 44 "
    "C 100.8 44 108 51.2 108 60 "
    "L 108 82 "
    "C 108 100.8 92.8 116 74 116 "
    "L 42 116 "
    "C 29.8 116 20 106.2 20 94 "
    "L 20 66 "
    "C 20 53.8 29.8 44 42 44 Z"
)

# 2. Connected Diagonal Modular BT Bridge (Top-Right D-bowl + fluid concave bridge + Bottom-Left module):
BRIDGE_D = (
    "M 138 44 "
    "L 200 44 "
    "C 219.9 44 236 60.1 236 80 "
    "C 236 99.9 219.9 116 200 116 "
    "L 154 116 "
    "C 126.5 116 108 134.5 108 162 "
    "L 108 194 "
    "C 108 203.9 99.9 212 90 212 "
    "L 40 212 "
    "C 28.9 212 20 203.1 20 192 "
    "L 20 166 "
    "C 20 147.2 35.2 132 54 132 "
    "L 78 132 "
    "C 105.5 132 124 113.5 124 86 "
    "L 124 58 "
    "C 124 50.3 130.3 44 138 44 Z"
)

# 3. Bottom-Right Modular B Lower Bowl:
#    TL sweeping r=34 (parallel to bridge channel!), TR/BR full D-pill r=40, BL crisp r=12
LOBE_D = (
    "M 160 132 "
    "L 196 132 "
    "C 218.1 132 236 149.9 236 172 "
    "C 236 194.1 218.1 212 196 212 "
    "L 138 212 "
    "C 131.4 212 126 206.6 126 200 "
    "L 126 166 "
    "C 126 147.2 141.2 132 160 132 Z"
)


def eval_cubic_bezier(p0, p1, p2, p3, steps=48):
    pts = []
    for i in range(1, steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = (
            mt**3 * p0[0]
            + 3 * mt**2 * t * p1[0]
            + 3 * mt * t**2 * p2[0]
            + t**3 * p3[0]
        )
        y = (
            mt**3 * p0[1]
            + 3 * mt**2 * t * p1[1]
            + 3 * mt * t**2 * p2[1]
            + t**3 * p3[1]
        )
        pts.append((x, y))
    return pts


def svg_path_to_polygon(d: str, scale: float = 1.0, offset: tuple[float, float] = (0.0, 0.0)):
    """Evaluates M / L / C / Z SVG path commands to high-density polygon vertices."""
    tokens = d.replace("Z", " Z ").split()
    i = 0
    curr = (0.0, 0.0)
    poly = []
    while i < len(tokens):
        cmd = tokens[i]
        if cmd == "M":
            curr = (float(tokens[i + 1]), float(tokens[i + 2]))
            poly.append(curr)
            i += 3
        elif cmd == "L":
            curr = (float(tokens[i + 1]), float(tokens[i + 2]))
            poly.append(curr)
            i += 3
        elif cmd == "C":
            p1 = (float(tokens[i + 1]), float(tokens[i + 2]))
            p2 = (float(tokens[i + 3]), float(tokens[i + 4]))
            p3 = (float(tokens[i + 5]), float(tokens[i + 6]))
            poly.extend(eval_cubic_bezier(curr, p1, p2, p3, steps=64))
            curr = p3
            i += 7
        elif cmd == "Z":
            i += 1
        else:
            i += 1
    ox, oy = offset
    return [(x * scale + ox, y * scale + oy) for (x, y) in poly]


def build_symbol_svg(orange_fill: str, bt_fill: str) -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none" role="img" aria-label="BOOM TEAM">
  <path d="{ORANGE_D}" fill="{orange_fill}"/>
  <path d="{BRIDGE_D}" fill="{bt_fill}"/>
  <path d="{LOBE_D}" fill="{bt_fill}"/>
</svg>
"""


def build_app_icon_svg(dark: bool = True) -> str:
    bg = BT_BLACK if dark else BT_WHITE
    bt_fill = BT_WHITE if dark else BT_BLACK
    border = (
        ""
        if dark
        else '<rect x="10" y="10" width="236" height="236" rx="54" stroke="#EAEAEA" stroke-width="4"/>'
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none" role="img" aria-label="BOOM TEAM App Icon">
  <rect x="8" y="8" width="240" height="240" rx="56" fill="{bg}"/>
  {border}
  <g transform="translate(30.72 30.72) scale(0.76)">
    <path d="{ORANGE_D}" fill="{BT_ORANGE}"/>
    <path d="{BRIDGE_D}" fill="{bt_fill}"/>
    <path d="{LOBE_D}" fill="{bt_fill}"/>
  </g>
</svg>
"""


def build_horizontal_svg(dark: bool = False) -> str:
    ink = BT_WHITE if dark else BT_BLACK
    sub = "#A3A3A3" if dark else "#737373"
    div = "#303030" if dark else "#EAEAEA"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 180" fill="none" role="img" aria-label="BOOM TEAM — Make Every Hour Count.">
  <g transform="translate(12 11) scale(0.62)">
    <path d="{ORANGE_D}" fill="{BT_ORANGE}"/>
    <path d="{BRIDGE_D}" fill="{ink}"/>
    <path d="{LOBE_D}" fill="{ink}"/>
  </g>
  <line x1="196" y1="26" x2="196" y2="154" stroke="{div}" stroke-width="2"/>
  <text x="224" y="100" font-family="'Geist', 'Inter', system-ui, sans-serif" font-size="72" font-weight="800" letter-spacing="-1.5" fill="{ink}">BOOM TEAM</text>
  <text x="226" y="142" font-family="'Geist', 'Inter', system-ui, sans-serif" font-size="24" font-weight="400" letter-spacing="4.2" fill="{sub}">Make Every Hour Count.</text>
</svg>
"""


def build_stacked_svg(dark: bool = False) -> str:
    ink = BT_WHITE if dark else BT_BLACK
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 340" fill="none" role="img" aria-label="BOOM TEAM Stacked Logo">
  <g transform="translate(62 12) scale(0.765)">
    <path d="{ORANGE_D}" fill="{BT_ORANGE}"/>
    <path d="{BRIDGE_D}" fill="{ink}"/>
    <path d="{LOBE_D}" fill="{ink}"/>
  </g>
  <text x="160" y="252" text-anchor="middle" font-family="'Geist', 'Inter', system-ui, sans-serif" font-size="56" font-weight="800" letter-spacing="-1" fill="{ink}">BOOM</text>
  <text x="160" y="308" text-anchor="middle" font-family="'Geist', 'Inter', system-ui, sans-serif" font-size="56" font-weight="800" letter-spacing="1.5" fill="{BT_ORANGE}">TEAM</text>
</svg>
"""


def render_app_icon_raster(dark: bool = True, compact_small: bool = False) -> Image.Image:
    M = 2048
    canvas = Image.new("RGBA", (M, M), (0, 0, 0, 0))

    pad = round(M * (0.02 if compact_small else 0.03125))
    rad = round((M - 2 * pad) * 0.233)

    sq_mask = Image.new("L", (M, M), 0)
    sd = ImageDraw.Draw(sq_mask)
    sd.rounded_rectangle([pad, pad, M - pad, M - pad], radius=rad, fill=255)

    bg_layer = Image.new("RGBA", (M, M), BT_BLACK_RGB if dark else BT_WHITE_RGB)
    canvas.paste(bg_layer, (0, 0), sq_mask)

    if not dark:
        border_layer = Image.new("RGBA", (M, M), (0, 0, 0, 0))
        bd = ImageDraw.Draw(border_layer)
        bw = round(M * 0.015)
        bd.rounded_rectangle(
            [pad + bw // 2, pad + bw // 2, M - pad - bw // 2, M - pad - bw // 2],
            radius=rad - bw // 2,
            outline=BT_BORDER_RGB,
            width=bw,
        )
        canvas = Image.alpha_composite(canvas, border_layer)

    inner_ratio = 0.82 if compact_small else 0.76
    unit_scale = (M * inner_ratio) / 256.0
    off = (M - 256.0 * unit_scale) / 2.0

    draw = ImageDraw.Draw(canvas)
    bt_rgba = BT_WHITE_RGB if dark else BT_BLACK_RGB

    draw.polygon(svg_path_to_polygon(ORANGE_D, unit_scale, (off, off)), fill=BT_ORANGE_RGB)
    draw.polygon(svg_path_to_polygon(BRIDGE_D, unit_scale, (off, off)), fill=bt_rgba)
    draw.polygon(svg_path_to_polygon(LOBE_D, unit_scale, (off, off)), fill=bt_rgba)

    return canvas


def main():
    TAURI_ICONS.mkdir(parents=True, exist_ok=True)
    WEB_PUBLIC.mkdir(parents=True, exist_ok=True)
    WEB_BRAND_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Write complete official SVG & CSS/PDF brand kit into apps/web/public/brand/
    (WEB_BRAND_DIR / "boom-team-symbol.svg").write_text(
        build_symbol_svg(BT_ORANGE, BT_BLACK), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-symbol-dark.svg").write_text(
        build_symbol_svg(BT_ORANGE, BT_WHITE), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-symbol-black.svg").write_text(
        build_symbol_svg(BT_BLACK, BT_BLACK), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-symbol-white.svg").write_text(
        build_symbol_svg(BT_WHITE, BT_WHITE), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-app-icon-dark.svg").write_text(
        build_app_icon_svg(dark=True), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-app-icon-light.svg").write_text(
        build_app_icon_svg(dark=False), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-horizontal.svg").write_text(
        build_horizontal_svg(dark=False), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-horizontal-dark.svg").write_text(
        build_horizontal_svg(dark=True), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-stacked.svg").write_text(
        build_stacked_svg(dark=False), encoding="utf-8"
    )
    (WEB_BRAND_DIR / "boom-team-stacked-dark.svg").write_text(
        build_stacked_svg(dark=True), encoding="utf-8"
    )

    if (BRAND_KIT_DIR / "boom-team-tokens.css").exists():
        shutil.copy2(BRAND_KIT_DIR / "boom-team-tokens.css", WEB_BRAND_DIR / "boom-team-tokens.css")
    if (BRAND_KIT_DIR / "BOOM_TEAM_Brand_Identity_Guidelines.pdf").exists():
        shutil.copy2(
            BRAND_KIT_DIR / "BOOM_TEAM_Brand_Identity_Guidelines.pdf",
            WEB_BRAND_DIR / "BOOM_TEAM_Brand_Identity_Guidelines.pdf",
        )

    # 2. Next.js SVG App Favicon
    WEB_APP_ICON_SVG.write_text(build_app_icon_svg(dark=True), encoding="utf-8")

    # 3. Supersampled Desktop & Web PWA Icons (16, 24, 32, 48, 64, 128, 180, 192, 256, 512)
    master_dark = render_app_icon_raster(dark=True, compact_small=False)
    master_dark_sm = render_app_icon_raster(dark=True, compact_small=True)
    master_light = render_app_icon_raster(dark=False, compact_small=False)

    master_dark.resize((512, 512), Image.Resampling.LANCZOS).save(TAURI_ICONS / "icon.png", "PNG")
    master_dark.resize((256, 256), Image.Resampling.LANCZOS).save(TAURI_ICONS / "128x128@2x.png", "PNG")
    master_dark.resize((128, 128), Image.Resampling.LANCZOS).save(TAURI_ICONS / "128x128.png", "PNG")
    master_dark_sm.resize((32, 32), Image.Resampling.LANCZOS).save(TAURI_ICONS / "32x32.png", "PNG")

    ico_base = master_dark.resize((256, 256), Image.Resampling.LANCZOS)
    ico_base.save(
        TAURI_ICONS / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    master_dark.resize((512, 512), Image.Resampling.LANCZOS).save(WEB_PUBLIC / "icon-512.png", "PNG")
    master_dark.resize((192, 192), Image.Resampling.LANCZOS).save(WEB_PUBLIC / "icon-192.png", "PNG")
    master_dark.resize((180, 180), Image.Resampling.LANCZOS).save(WEB_PUBLIC / "apple-touch-icon.png", "PNG")
    master_dark.resize((512, 512), Image.Resampling.LANCZOS).save(WEB_BRAND_DIR / "app-icon-dark-512.png", "PNG")
    master_light.resize((512, 512), Image.Resampling.LANCZOS).save(WEB_BRAND_DIR / "app-icon-light-512.png", "PNG")
    ico_base.save(WEB_PUBLIC / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])

    print("CAD-exact BOOM TEAM Modular BT assets generated successfully.")


if __name__ == "__main__":
    main()
