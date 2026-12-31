#!/usr/bin/env python3
"""Reusable flat picture icons for a few visual catalog packs.

One shape list per icon renders both the web SVG and the tablet WebP, so the two
never drift. Packs stay short recall checks; images are optional and only used
where the topic is visual (a picture to tap, or one illustration above choices).

Usage:
    python3 curricula/scripts/pack_media.py [pack-id ...]   # default: every pack below
    python3 curricula/scripts/sync_pack_hashes.py            # hashes, qgpack, site media

Re-run after any Codex / fallback regeneration of these packs to reattach media.
An item is only touched when its id and correct answer still match the spec.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

CURRICULA = Path(__file__).resolve().parents[1]
SIZE = 256
# Optional non-square icons (name -> (width, height)); default is SIZE x SIZE.
ICON_DIMS: dict[str, tuple[int, int]] = {}
SS = 4  # supersample for anti-aliased WebP
BG = "#F4F1E8"
INK = "#2B2F36"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


# --- shape helpers (coordinates on a 256 grid) -------------------------------

def rect(x, y, w, h, fill, rx=0):
    return ("rect", x, y, w, h, fill, rx)


def circle(cx, cy, r, fill, stroke=None, sw=0):
    return ("circle", cx, cy, r, fill, stroke, sw)


def poly(points, fill):
    return ("poly", points, fill)


def line(points, stroke, width):
    return ("line", points, stroke, width)


def text(x, y, s, size, fill):
    return ("text", x, y, s, size, fill)


def arrow(p1, p2, stroke, width, head):
    """Shaft plus triangular head ending at p2."""
    (x1, y1), (x2, y2) = p1, p2
    dx, dy = x2 - x1, y2 - y1
    n = math.hypot(dx, dy) or 1.0
    ux, uy = dx / n, dy / n
    bx, by = x2 - ux * head, y2 - uy * head
    px, py = -uy, ux
    tri = [(x2, y2), (bx + px * head * 0.7, by + py * head * 0.7),
           (bx - px * head * 0.7, by - py * head * 0.7)]
    return [line([(x1, y1), (bx, by)], stroke, width), poly(tri, stroke)]


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def cloud(fill):
    return [
        circle(96, 104, 34, fill),
        circle(136, 92, 42, fill),
        circle(176, 108, 32, fill),
        rect(82, 108, 110, 36, fill, rx=18),
    ]


# --- icons: name -> (background, label, shapes) ------------------------------

def _icons():
    icons = {}

    icons["tree"] = (BG, "an oak tree", [
        rect(112, 150, 32, 72, "#8B5A2B", rx=6),
        circle(128, 106, 58, "#3C9D4E"),
        circle(88, 134, 38, "#4CB05E"),
        circle(168, 134, 38, "#4CB05E"),
    ])
    icons["rock"] = (BG, "a rock", [
        poly([(46, 196), (74, 122), (130, 90), (188, 112), (212, 196)], "#8A8F98"),
        poly([(74, 122), (130, 90), (118, 140)], "#A9AEB6"),
        poly([(188, 112), (212, 196), (150, 196), (160, 140)], "#767B84"),
    ])
    icons["toy-car"] = (BG, "a toy car", [
        rect(44, 128, 168, 54, "#D64545", rx=16),
        poly([(82, 130), (104, 90), (160, 90), (186, 130)], "#D64545"),
        poly([(96, 126), (112, 98), (126, 98), (126, 126)], "#BFE3F5"),
        poly([(134, 98), (156, 98), (172, 126), (134, 126)], "#BFE3F5"),
        circle(90, 184, 24, INK),
        circle(90, 184, 9, "#C9CED6"),
        circle(170, 184, 24, INK),
        circle(170, 184, 9, "#C9CED6"),
    ])
    icons["rain"] = (BG, "rain", cloud("#8FA3B5") + [
        line([(94, 168), (82, 208)], "#3B82C4", 9),
        line([(130, 168), (118, 208)], "#3B82C4", 9),
        line([(166, 168), (154, 208)], "#3B82C4", 9),
    ])
    icons["snow"] = (BG, "snow", cloud("#B8C7D6") + [
        circle(92, 184, 10, "#5AA9E6"),
        circle(128, 208, 10, "#5AA9E6"),
        circle(164, 184, 10, "#5AA9E6"),
        circle(110, 162, 7, "#5AA9E6"),
        circle(146, 162, 7, "#5AA9E6"),
    ])
    rays = []
    for k in range(8):
        a = k * math.pi / 4
        rays.append(line([(128 + 70 * math.cos(a), 128 + 70 * math.sin(a)),
                          (128 + 98 * math.cos(a), 128 + 98 * math.sin(a))],
                         "#F5B316", 13))
    icons["sun"] = ("#CFE8F7", "the Sun", rays + [circle(128, 128, 50, "#F5B316")])
    icons["moon"] = ("#1F2A44", "the Moon", [
        circle(120, 132, 62, "#F6E7A6"),
        circle(152, 112, 54, "#1F2A44"),
        circle(196, 62, 6, "#FFFFFF"),
        circle(66, 66, 5, "#FFFFFF"),
        circle(210, 170, 5, "#FFFFFF"),
    ])

    # Recycle: three clockwise arrows around a triangle.
    A, B, C = (128, 50), (208, 190), (48, 190)
    recycle = []
    for p, q in ((A, B), (B, C), (C, A)):
        recycle += arrow(lerp(p, q, 0.14), lerp(p, q, 0.70), "#2E8B57", 18, 36)
    icons["recycle"] = (BG, "recycling", recycle)

    wave = [(40 + i * 8.8, 128 + 38 * math.sin(i / 20 * 2 * math.pi)) for i in range(21)]
    icons["line-straight"] = (BG, "straight line", [line([(40, 128), (216, 128)], INK, 14)])
    icons["line-curved"] = (BG, "curved line", [line(wave, INK, 14)])
    icons["line-zigzag"] = (BG, "zigzag line", [
        line([(36, 164), (78, 92), (120, 164), (162, 92), (204, 164), (228, 92)], INK, 14)])

    icons["swatch-green"] = (BG, "green", [rect(40, 40, 176, 176, "#2E9E4F", rx=28)])
    icons["swatch-yellow"] = (BG, "yellow", [rect(40, 40, 176, 176, "#F7D117", rx=28)])
    icons["swatch-purple"] = (BG, "purple", [rect(40, 40, 176, 176, "#7B4BB7", rx=28)])

    icons["globe"] = (BG, "a globe", [
        poly([(98, 224), (158, 224), (146, 204), (110, 204)], "#8B5A2B"),
        circle(128, 124, 78, "#3B82C4"),
        poly([(94, 86), (124, 76), (140, 98), (118, 122), (96, 112)], "#4CAF50"),
        poly([(142, 134), (178, 128), (188, 158), (164, 184), (144, 168)], "#4CAF50"),
        poly([(80, 142), (102, 148), (98, 176), (78, 166)], "#4CAF50"),
    ])
    icons["compass"] = (BG, "a compass rose", [
        circle(128, 128, 66, "#FFFFFF", stroke=INK, sw=7),
        poly([(128, 70), (142, 128), (114, 128)], "#D64545"),
        poly([(128, 186), (142, 128), (114, 128)], INK),
        text(128, 36, "N", 30, "#D64545"),
        text(128, 222, "S", 30, INK),
        text(224, 130, "E", 30, INK),
        text(32, 130, "W", 30, INK),
    ])
    return icons


ICONS = _icons()


# --- which packs use which pictures -------------------------------------------
# media: one icon per choice (picture tiles). prompt: one image above text choices.
# choices: optional replacement so every option can be drawn.

PACKS: dict[str, list[dict]] = {
    "science-early": [
        {"item": "science-early.living-nonliving", "correct": "an oak tree",
         "choices": ["an oak tree", "a rock", "a toy car"],
         "media": ["tree", "rock", "toy-car"]},
        {"item": "science-early.weather", "correct": "snow",
         "choices": ["rain", "snow", "sunshine"],
         "media": ["rain", "snow", "sun"]},
        {"item": "science-early.day-night-sun", "correct": "the Sun",
         "choices": ["the Moon", "the Sun"],
         "media": ["moon", "sun"]},
        {"item": "science-early.recycle-paper", "correct": "recycling",
         "prompt": "recycle"},
    ],
    "arts-early": [
        {"item": "arts-early.colors-primary", "correct": "Yellow",
         "choices": ["Green", "Yellow", "Purple"],
         "media": ["swatch-green", "swatch-yellow", "swatch-purple"]},
        {"item": "arts-early.lines", "correct": "Curved line",
         "choices": ["Zigzag line", "Straight line", "Curved line"],
         "media": ["line-zigzag", "line-straight", "line-curved"]},
    ],
    "social-early": [
        {"item": "social-early.maps-globe", "correct": "Earth", "prompt": "globe"},
        {"item": "social-early.cardinal", "correct": "south", "prompt": "compass"},
    ],
    # Upper-band packs had generic placeholder art; no picture set is planned yet.
    "science-upper": [],
    "social-upper": [],
    "arts-upper": [],
}


# --- rendering ---------------------------------------------------------------

def _fmt(v) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".") if isinstance(v, float) else str(v)


def to_svg(name: str) -> str:
    bg, label, shapes = ICONS[name]
    w, h = ICON_DIMS.get(name, (SIZE, SIZE))
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
        f'viewBox="0 0 {w} {h}" role="img" aria-label="{label}">',
        f'<rect width="{w}" height="{h}" rx="28" fill="{bg}"/>',
    ]
    for s in shapes:
        kind = s[0]
        if kind == "rect":
            _, x, y, w, h, fill, rx = s
            out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}"/>')
        elif kind == "circle":
            _, cx, cy, r, fill, stroke, sw = s
            extra = f' stroke="{stroke}" stroke-width="{sw}"' if stroke else ""
            out.append(f'<circle cx="{_fmt(cx)}" cy="{_fmt(cy)}" r="{r}" fill="{fill}"{extra}/>')
        elif kind == "poly":
            _, pts, fill = s
            p = " ".join(f"{_fmt(x)},{_fmt(y)}" for x, y in pts)
            out.append(f'<polygon points="{p}" fill="{fill}"/>')
        elif kind == "line":
            _, pts, stroke, width = s
            p = " ".join(f"{_fmt(round(x, 1))},{_fmt(round(y, 1))}" for x, y in pts)
            out.append(
                f'<polyline points="{p}" fill="none" stroke="{stroke}" stroke-width="{width}" '
                f'stroke-linecap="round" stroke-linejoin="round"/>')
        elif kind == "text":
            _, x, y, s_, size, fill = s
            out.append(
                f'<text x="{x}" y="{y}" text-anchor="middle" dominant-baseline="central" '
                f'font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" '
                f'font-size="{size}" fill="{fill}">{s_}</text>')
    out.append("</svg>\n")
    return "".join(out)


def to_webp(name: str, path: Path) -> None:
    from PIL import Image, ImageDraw, ImageFont

    bg, _label, shapes = ICONS[name]
    iw, ih = ICON_DIMS.get(name, (SIZE, SIZE))
    im = Image.new("RGBA", (iw * SS, ih * SS), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.rounded_rectangle([0, 0, iw * SS - 1, ih * SS - 1], radius=28 * SS, fill=bg)

    def sc(pts):
        return [(x * SS, y * SS) for x, y in pts]

    for s in shapes:
        kind = s[0]
        if kind == "rect":
            _, x, y, w, h, fill, rx = s
            dr.rounded_rectangle([x * SS, y * SS, (x + w) * SS, (y + h) * SS],
                                 radius=rx * SS, fill=fill)
        elif kind == "circle":
            _, cx, cy, r, fill, stroke, sw = s
            box = [(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS]
            dr.ellipse(box, fill=fill, outline=stroke, width=int(sw * SS) if stroke else 0)
        elif kind == "poly":
            dr.polygon(sc(s[1]), fill=s[2])
        elif kind == "line":
            _, pts, stroke, width = s
            dr.line(sc(pts), fill=stroke, width=int(width * SS), joint="curve")
            rr = width * SS / 2
            for x, y in sc([pts[0], pts[-1]]):
                dr.ellipse([x - rr, y - rr, x + rr, y + rr], fill=stroke)
        elif kind == "text":
            _, x, y, s_, size, fill = s
            font = ImageFont.truetype(FONT, int(round(size * SS)))
            dr.text((x * SS, y * SS), s_, font=font, fill=fill, anchor="mm")
    im = im.resize((iw, ih), Image.LANCZOS)
    im.save(path, "WEBP", quality=82, method=6)


def write_icon(media_dir: Path, name: str) -> None:
    media_dir.mkdir(parents=True, exist_ok=True)
    (media_dir / f"{name}.svg").write_text(to_svg(name))
    to_webp(name, media_dir / f"{name}.webp")


# --- apply to a pack ---------------------------------------------------------

def _dump(data: dict, raw: str) -> str:
    return json.dumps(data, indent=2, ensure_ascii="\\u" in raw) + "\n"


def apply(pack_id: str) -> bool:
    pack_dir = CURRICULA / pack_id
    cur_path = pack_dir / "curriculum.json"
    if not cur_path.is_file():
        print(f"skip {pack_id}: no curriculum.json")
        return False
    raw = cur_path.read_text()
    data = json.loads(raw)
    items = {it["id"]: it for it in data.get("items") or []}

    # Drop old generic placeholder art everywhere in this pack.
    for it in items.values():
        ref = str(it.get("promptMedia") or "")
        if ref.startswith("media:topic."):
            it["promptMedia"] = None

    used: set[str] = set()
    for spec in PACKS.get(pack_id, []):
        it = items.get(spec["item"])
        if it is None:
            print(f"warn {pack_id}: item {spec['item']} missing; skipped")
            continue
        if it.get("correct") != spec["correct"]:
            print(f"warn {pack_id}: {spec['item']} correct changed "
                  f"({it.get('correct')!r}); skipped")
            continue
        if "choices" in spec:
            it["choices"] = list(spec["choices"])
        if "media" in spec:
            if len(spec["media"]) != len(it["choices"]):
                raise SystemExit(f"{spec['item']}: media/choices length mismatch")
            it["choiceMedia"] = [f"media:{n}.webp" for n in spec["media"]]
            used.update(spec["media"])
            it["promptMedia"] = None
        if "prompt" in spec:
            it["promptMedia"] = f"media:{spec['prompt']}.webp"
            used.add(spec["prompt"])

    media_dir = pack_dir / "media"
    for name in sorted(used):
        write_icon(media_dir, name)
    # Remove media no longer referenced (old placeholders, dropped icons).
    wanted = {f"{n}.{ext}" for n in used for ext in ("svg", "webp")}
    if media_dir.is_dir():
        for p in media_dir.iterdir():
            if p.is_file() and p.name not in wanted:
                p.unlink()
        if not any(media_dir.iterdir()):
            media_dir.rmdir()

    cur_path.write_text(_dump(data, raw))
    print(f"{pack_id}: {len(used)} icon(s) -> "
          f"{', '.join(sorted(used)) if used else 'no media'}")
    return True


def main() -> None:
    ids = sys.argv[1:] or sorted(PACKS)
    for pid in ids:
        apply(pid)
    print("next: python3 curricula/scripts/sync_pack_hashes.py")


if __name__ == "__main__":
    main()
