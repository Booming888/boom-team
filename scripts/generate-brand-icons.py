"""
BOOM TEAM Brand Icon Master Generator
Generates pixel-exact, supersampled (2048x2048 -> Lanczos) desktop & web icons
featuring the high-tech squared-align BOOM (top) / TEAM (bottom) geometric mark.
Both rows are mathematically flush-aligned to x=[256..1792] (exact 1536px width).
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
TAURI_ICONS = ROOT / "apps" / "agent" / "src-tauri" / "icons"
WEB_PUBLIC = ROOT / "apps" / "web" / "public"


def draw_B(draw: ImageDraw.ImageDraw, x: float, y: float, w: float, h: float, s: float, fill: tuple):
    r = w * 0.34
    mid_y = y + h * 0.48
    # Left stem
    draw.rectangle([x, y, x + s, y + h], fill=fill)
    # Top bowl
    draw.rounded_rectangle([x, y, x + w * 0.96, mid_y + s * 0.45], radius=r, fill=fill)
    draw.rounded_rectangle(
        [x + s, y + s * 0.9, x + w * 0.96 - s * 0.95, mid_y - s * 0.45],
        radius=max(4, r * 0.42),
        fill=(0, 0, 0, 0),
    )
    # Wait: pasting transparent over RGBA doesn't cut out unless drawn on isolated glyph mask!


def make_glyph_mask(size: int) -> tuple[Image.Image, Image.Image]:
    """
    Returns two 1-channel ('L') masks at `size x size`:
      - top_mask: 'BOOM' flush-justified across [x0..x1]
      - bot_mask: 'TEAM' flush-justified across [x0..x1]
    Guaranteed 100% mathematical squared alignment (left edge x0, right edge x1).
    """
    top = Image.new("L", (size, size), 0)
    bot = Image.new("L", (size, size), 0)
    dt = ImageDraw.Draw(top)
    db = ImageDraw.Draw(bot)

    # Exact square bounding box inside the icon:
    # Horizontal span: [256 .. 1792] -> width = 1536 (75% of 2048)
    # Vertical span:   [388 .. 1660] -> height = 1272, centered with precision gap
    x0 = round(size * 0.125)
    x1 = size - x0
    span_w = x1 - x0  # 1536 at 2048

    gap_x = round(size * 0.036)  # 74px inter-letter gap -> 4 letters + 3 gaps = 1536
    gw = (span_w - 3 * gap_x) / 4.0  # exact glyph width so letter 4 ends at x1!

    row_h = round(size * 0.275)  # 563px tall per row
    row_gap = round(size * 0.064)  # 131px vertical separation
    total_h = row_h * 2 + row_gap
    y_top = (size - total_h) // 2 - round(size * 0.012)
    y_bot = y_top + row_h + row_gap

    s = round(gw * 0.255)  # crisp bold architectural stroke

    def gx(idx: int) -> tuple[int, int]:
        lx = round(x0 + idx * (gw + gap_x))
        rx = x1 if idx == 3 else round(x0 + idx * (gw + gap_x) + gw)
        return lx, rx

    # ---- ROW 1: B - O - O - M ----
    # 1. 'B'
    bx0, bx1 = gx(0)
    bw = bx1 - bx0
    mid = y_top + round(row_h * 0.485)
    rad_top = round(bw * 0.24)
    rad_bot = round(bw * 0.25)
    dt.rounded_rectangle([bx0, y_top, bx0 + round(bw * 0.95), mid + s // 2], radius=rad_top, fill=255)
    dt.rounded_rectangle([bx0, mid - s // 2, bx1, y_top + row_h], radius=rad_bot, fill=255)
    dt.rectangle([bx0, y_top, bx0 + s, y_top + row_h], fill=255)
    # Cut inner counters of B
    in_r = max(4, round(s * 0.32))
    dt.rounded_rectangle(
        [bx0 + s, y_top + round(s * 0.88), bx0 + round(bw * 0.95) - s, mid - round(s * 0.42)],
        radius=in_r,
        fill=0,
    )
    dt.rounded_rectangle(
        [bx0 + s, mid + round(s * 0.44), bx1 - s, y_top + row_h - round(s * 0.88)],
        radius=in_r,
        fill=0,
    )

    # 2 & 3. 'O', 'O' (squared tech stadium / super-rounded geometric O)
    for idx in (1, 2):
        ox0, ox1 = gx(idx)
        ow = ox1 - ox0
        orad = round(ow * 0.30)
        irad = max(4, round((ow - 2 * s) * 0.24))
        dt.rounded_rectangle([ox0, y_top, ox1, y_top + row_h], radius=orad, fill=255)
        dt.rounded_rectangle([ox0 + s, y_top + s, ox1 - s, y_top + row_h - s], radius=irad, fill=0)

    # 4. 'M' (flush right at x1 — razor-sharp architectural geometric M)
    def draw_M(d: ImageDraw.ImageDraw, mx0: int, mx1: int, my0: int, mh: int):
        ms = round(s * 0.86)
        mcx = (mx0 + mx1) / 2.0
        # Fill full outer M silhouette, then carve clean lower & upper V counters!
        d.rectangle([mx0, my0, mx1, my0 + mh], fill=255)
        # Carve top V notch
        top_v_depth = my0 + round(mh * 0.48)
        d.polygon(
            [
                (mx0 + round(ms * 1.05), my0 - 2),
                (mx1 - round(ms * 1.05), my0 - 2),
                (round(mcx), top_v_depth),
            ],
            fill=0,
        )
        # Carve bottom-left and bottom-right leg counters under the V chevron
        apex_low = my0 + round(mh * 0.80)
        d.polygon(
            [
                (mx0 + ms, my0 + round(mh * 0.34)),
                (round(mcx - ms * 0.44), apex_low),
                (round(mcx - ms * 0.44), my0 + mh + 2),
                (mx0 + ms, my0 + mh + 2),
            ],
            fill=0,
        )
        d.polygon(
            [
                (mx1 - ms, my0 + round(mh * 0.34)),
                (round(mcx + ms * 0.44), apex_low),
                (round(mcx + ms * 0.44), my0 + mh + 2),
                (mx1 - ms, my0 + mh + 2),
            ],
            fill=0,
        )
        # Carve center bottom gap below chevron apex
        d.rectangle(
            [round(mcx - ms * 0.45), apex_low, round(mcx + ms * 0.45), my0 + mh + 2],
            fill=0,
        )

    mx0, mx1 = gx(3)
    draw_M(dt, mx0, mx1, y_top, row_h)

    # ---- ROW 2: T - E - A - M ----
    # 1. 'T' (flush left at x0)
    tx0, tx1 = gx(0)
    tcx = (tx0 + tx1) // 2
    db.rectangle([tx0, y_bot, tx1, y_bot + s], fill=255)
    db.rectangle([tcx - s // 2, y_bot, tcx - s // 2 + s, y_bot + row_h], fill=255)

    # 2. 'E'
    ex0, ex1 = gx(1)
    ew = ex1 - ex0
    emid = y_bot + (row_h - round(s * 0.92)) // 2
    bar_h = round(s * 0.92)
    db.rectangle([ex0, y_bot, ex0 + s, y_bot + row_h], fill=255)
    db.rectangle([ex0, y_bot, ex1, y_bot + bar_h], fill=255)
    db.rectangle([ex0, emid, ex0 + round(ew * 0.86), emid + bar_h], fill=255)
    db.rectangle([ex0, y_bot + row_h - bar_h, ex1, y_bot + row_h], fill=255)

    # 3. 'A' (architectural flat-apex A with clean crossbar)
    ax0, ax1 = gx(2)
    aw = ax1 - ax0
    acx = (ax0 + ax1) / 2.0
    top_cap = round(s * 1.15)
    leg_w = round(s * 0.98)
    db.polygon(
        [
            (round(acx - top_cap / 2), y_bot),
            (round(acx + top_cap / 2), y_bot),
            (ax1, y_bot + row_h),
            (ax1 - leg_w, y_bot + row_h),
            (round(acx + top_cap * 0.12), y_bot + round(s * 0.95)),
            (round(acx - top_cap * 0.12), y_bot + round(s * 0.95)),
            (ax0 + leg_w, y_bot + row_h),
            (ax0, y_bot + row_h),
        ],
        fill=255,
    )
    cross_y = y_bot + round(row_h * 0.58)
    db.rectangle(
        [ax0 + round(aw * 0.18), cross_y, ax1 - round(aw * 0.18), cross_y + round(s * 0.86)],
        fill=255,
    )

    # 4. 'M' (flush right at x1 — exact vertical alignment with BOOM's M!)
    bmx0, bmx1 = gx(3)
    draw_M(db, bmx0, bmx1, y_bot, row_h)

    return top, bot


def render_master_icon(master_size: int = 2048, compact_small: bool = False) -> Image.Image:
    canvas = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))

    # Outer squircle inset (subtle margin for macOS/Windows taskbar optical balance)
    pad = round(master_size * (0.02 if compact_small else 0.035))
    x0, y0 = pad, pad
    x1, y1 = master_size - pad, master_size - pad
    radius = round((x1 - x0) * 0.225)

    # Base obsidian body with subtle high-tech vertical carbon gradient
    bg = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
    grad = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for y in range(y0, y1):
        t = (y - y0) / max(1, (y1 - y0))
        # Top: #14161D -> Bottom: #08090C
        r = round(20 * (1 - t) + 8 * t)
        g = round(22 * (1 - t) + 9 * t)
        b = round(29 * (1 - t) + 12 * t)
        gd.line([(x0, y), (x1, y)], fill=(r, g, b, 255))

    squircle_mask = Image.new("L", (master_size, master_size), 0)
    sd = ImageDraw.Draw(squircle_mask)
    sd.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=255)
    bg.paste(grad, (0, 0), squircle_mask)

    # Subtle ambient Boom Orange radial glow at bottom-center for high-tech depth
    if not compact_small:
        glow = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
        gld = ImageDraw.Draw(glow)
        gx0 = round(master_size * 0.18)
        gx1 = round(master_size * 0.82)
        gy0 = round(master_size * 0.56)
        gy1 = round(master_size * 1.04)
        gld.ellipse([gx0, gy0, gx1, gy1], fill=(255, 102, 0, 48))
        glow = glow.filter(ImageFilter.GaussianBlur(radius=round(master_size * 0.08)))
        glow_clipped = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
        glow_clipped.paste(glow, (0, 0), squircle_mask)
        bg = Image.alpha_composite(bg, glow_clipped)

    # Precision aerospace hairline border + telemetry bar composited on separate RGBA layer
    overlay = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    border_w = max(6, round(master_size * (0.022 if compact_small else 0.012)))
    inset = border_w // 2
    od.rounded_rectangle(
        [x0 + inset, y0 + inset, x1 - inset, y1 - inset],
        radius=max(8, radius - inset),
        outline=(255, 255, 255, 44) if not compact_small else (255, 102, 0, 150),
        width=border_w,
    )

    # Segmented high-tech telemetry pulse bar aligned to exact squared text width [bar_x0..bar_x1]
    bar_x0 = round(master_size * 0.125)
    bar_x1 = master_size - bar_x0
    bar_y = round(master_size * 0.852)
    bar_h = round(master_size * (0.026 if compact_small else 0.018))
    seg1_end = bar_x0 + round((bar_x1 - bar_x0) * 0.70)
    seg2_start = bar_x0 + round((bar_x1 - bar_x0) * 0.75)
    od.rounded_rectangle([bar_x0, bar_y, seg1_end, bar_y + bar_h], radius=bar_h // 2, fill=(255, 102, 0, 255))
    od.rounded_rectangle([seg2_start, bar_y, bar_x1, bar_y + bar_h], radius=bar_h // 2, fill=(255, 255, 255, 120))

    overlay_clipped = Image.new("RGBA", (master_size, master_size), (0, 0, 0, 0))
    overlay_clipped.paste(overlay, (0, 0), squircle_mask)
    bg = Image.alpha_composite(bg, overlay_clipped)

    # Composite squared-align BOOM (pure crisp white) and TEAM (Signal Orange #FF6600)
    top_mask, bot_mask = make_glyph_mask(master_size)

    white_layer = Image.new("RGBA", (master_size, master_size), (255, 255, 255, 255))
    orange_layer = Image.new("RGBA", (master_size, master_size), (255, 102, 0, 255))

    canvas = Image.alpha_composite(canvas, bg)
    canvas.paste(white_layer, (0, 0), top_mask)
    canvas.paste(orange_layer, (0, 0), bot_mask)
    return canvas


def main():
    TAURI_ICONS.mkdir(parents=True, exist_ok=True)
    WEB_PUBLIC.mkdir(parents=True, exist_ok=True)

    master_hi = render_master_icon(2048, compact_small=False)
    master_sm = render_master_icon(2048, compact_small=True)

    # Tauri Desktop Application Icons
    master_hi.resize((512, 512), Image.Resampling.LANCZOS).save(TAURI_ICONS / "icon.png", "PNG")
    master_hi.resize((256, 256), Image.Resampling.LANCZOS).save(TAURI_ICONS / "128x128@2x.png", "PNG")
    master_hi.resize((128, 128), Image.Resampling.LANCZOS).save(TAURI_ICONS / "128x128.png", "PNG")
    master_sm.resize((32, 32), Image.Resampling.LANCZOS).save(TAURI_ICONS / "32x32.png", "PNG")

    # Multi-resolution Windows .ico (16, 24, 32, 48, 64, 128, 256)
    ico_base = master_hi.resize((256, 256), Image.Resampling.LANCZOS)
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    ico_base.save(TAURI_ICONS / "icon.ico", format="ICO", sizes=ico_sizes)

    # Web PWA & Browser Icons
    master_hi.resize((512, 512), Image.Resampling.LANCZOS).save(WEB_PUBLIC / "icon-512.png", "PNG")
    master_hi.resize((192, 192), Image.Resampling.LANCZOS).save(WEB_PUBLIC / "icon-192.png", "PNG")
    master_hi.resize((180, 180), Image.Resampling.LANCZOS).save(WEB_PUBLIC / "apple-touch-icon.png", "PNG")
    ico_base.save(WEB_PUBLIC / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])

    print("Generated all BOOM TEAM desktop and web icons successfully.")


if __name__ == "__main__":
    main()
