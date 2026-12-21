#!/usr/bin/env python3
"""Small mix-only "variety" packs (ages ~3-6) with flat picture icons.

Six testing packs offered through `mix_curriculum_ids` so a young learner sees
more than one kind of ask: counting pictures, shapes and colours, odd one out,
size and position, letter sounds and rhymes, and visual patterns. They are not
part of the next/prev ladder (next/prev are null) and are never bundled.

Usage:
    python3 curricula/scripts/variety_packs.py        # write all six packs
    python3 curricula/scripts/sync_pack_hashes.py      # hashes, qgpack, asks, site media

Icons share `pack_media.ICONS` (same shape DSL renders SVG + WebP). Each item may
carry an optional `template` label that telemetry rolls up as `by_template`.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pack_media as pm  # noqa: E402
from pack_media import BG, INK, circle, line, poly, rect, text  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DISCLAIMER = (
    "Testing · preliminary AI-generated template. "
    "Short recall of obvious school topics; not a finished curriculum."
)

RED, BLUE, YELLOW, GREEN = "#D64545", "#2F6FD0", "#F7D117", "#2E9E4F"
COLORS = {"red": RED, "blue": BLUE, "yellow": YELLOW, "green": GREEN}


# --- geometry helpers --------------------------------------------------------

def place(shapes, s=1.0, dx=0.0, dy=0.0):
    """Scale shapes about the icon centre, then translate."""
    def tx(x):
        return 128 + (x - 128) * s + dx

    def ty(y):
        return 128 + (y - 128) * s + dy

    out = []
    for sh in shapes:
        k = sh[0]
        if k == "rect":
            _, x, y, w, h, fill, rx = sh
            out.append(("rect", tx(x), ty(y), w * s, h * s, fill, rx * s))
        elif k == "circle":
            _, cx, cy, r, fill, stroke, sw = sh
            out.append(("circle", tx(cx), ty(cy), r * s, fill, stroke, sw * s))
        elif k == "poly":
            out.append(("poly", [(tx(x), ty(y)) for x, y in sh[1]], sh[2]))
        elif k == "line":
            out.append(("line", [(tx(x), ty(y)) for x, y in sh[1]], sh[2], sh[3] * s))
        elif k == "text":
            _, x, y, st, size, fill = sh
            out.append(("text", tx(x), ty(y), st, size * s, fill))
    return out


def star_pts(cx, cy, ro, ri):
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        r = ro if i % 2 == 0 else ri
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


# --- object glyphs (256 grid, centred) ---------------------------------------

def g_apple():
    return [
        circle(106, 140, 46, "#D64545"),
        circle(150, 140, 46, "#D64545"),
        circle(128, 160, 50, "#D64545"),
        line([(128, 96), (134, 62)], "#6B4423", 8),
        poly([(138, 76), (180, 58), (168, 94)], "#3C9D4E"),
    ]


def g_banana():
    return [
        poly([(52, 150), (70, 178), (112, 198), (162, 188), (202, 150),
              (216, 100), (196, 96), (176, 140), (140, 168), (98, 166), (66, 128)],
             "#F7D117"),
        circle(208, 94, 9, "#6B4423"),
    ]


def g_orange():
    return [
        circle(128, 140, 66, "#F28C28"),
        line([(128, 76), (128, 64)], "#6B4423", 7),
        poly([(130, 78), (168, 58), (156, 92)], "#3C9D4E"),
    ]


def g_star(fill="#F7B500"):
    return [poly(star_pts(128, 134, 84, 36), fill)]


def g_ball():
    return [
        circle(128, 128, 72, "#E8604C"),
        line([(64, 102), (128, 120), (192, 102)], "#FFFFFF", 10),
        line([(64, 154), (128, 136), (192, 154)], "#FFFFFF", 10),
    ]


def g_fish():
    body = [(116 + 68 * math.cos(a * math.pi / 12), 128 + 42 * math.sin(a * math.pi / 12))
            for a in range(24)]
    return [
        poly([(172, 128), (222, 90), (222, 166)], "#2A78B8"),
        poly(body, "#3B9BD6"),
        poly([(106, 94), (134, 66), (142, 98)], "#2A78B8"),
        circle(80, 118, 8, "#FFFFFF"),
        circle(78, 118, 4, INK),
    ]


def g_dog():
    return [
        poly([(78, 98), (58, 176), (102, 152)], "#8B5A2B"),
        poly([(178, 98), (198, 176), (154, 152)], "#8B5A2B"),
        circle(128, 140, 58, "#C98B4B"),
        circle(128, 164, 28, "#F1D3A8"),
        circle(128, 152, 10, INK),
        circle(106, 126, 7, INK),
        circle(150, 126, 7, INK),
        line([(128, 160), (128, 178)], INK, 4),
    ]


def g_cat():
    return [
        poly([(78, 112), (82, 54), (120, 92)], "#9AA3AE"),
        poly([(178, 112), (174, 54), (136, 92)], "#9AA3AE"),
        poly([(90, 100), (92, 74), (108, 92)], "#F2A7B8"),
        poly([(166, 100), (164, 74), (148, 92)], "#F2A7B8"),
        circle(128, 146, 58, "#9AA3AE"),
        circle(106, 138, 9, "#3C9D4E"),
        circle(150, 138, 9, "#3C9D4E"),
        circle(106, 138, 4, INK),
        circle(150, 138, 4, INK),
        poly([(120, 158), (136, 158), (128, 168)], "#F2A7B8"),
        line([(60, 156), (96, 160)], INK, 3),
        line([(196, 156), (160, 160)], INK, 3),
    ]


def g_bird():
    return [
        poly([(72, 152), (30, 138), (46, 176)], "#E0A818"),
        circle(120, 142, 56, "#F2C230"),
        circle(152, 102, 32, "#F2C230"),
        poly([(178, 98), (212, 108), (178, 118)], "#F28C28"),
        circle(158, 96, 5, INK),
        poly([(88, 140), (126, 118), (122, 172)], "#E0A818"),
        line([(112, 196), (112, 222)], "#F28C28", 6),
        line([(136, 196), (136, 222)], "#F28C28", 6),
    ]


def g_bus():
    out = [
        rect(30, 90, 196, 90, "#F5B316", rx=14),
        rect(30, 150, 196, 10, RED),
    ]
    for i in range(4):
        out.append(rect(44 + i * 46, 104, 36, 34, "#BFE3F5", rx=4))
    out += [circle(80, 184, 22, INK), circle(80, 184, 8, "#C9CED6"),
            circle(176, 184, 22, INK), circle(176, 184, 8, "#C9CED6")]
    return out


def g_boat():
    return [
        line([(128, 160), (128, 56)], INK, 6),
        poly([(136, 62), (136, 150), (200, 150)], "#FFFFFF"),
        poly([(120, 78), (120, 150), (70, 150)], RED),
        poly([(44, 160), (212, 160), (186, 204), (70, 204)], "#8B5A2B"),
        rect(24, 198, 208, 26, "#3B82C4", rx=12),
    ]


def g_shoe():
    return [
        rect(34, 160, 188, 24, INK, rx=10),
        poly([(46, 160), (50, 94), (102, 94), (118, 128), (192, 140), (218, 160)], "#3B82C4"),
        line([(72, 112), (96, 124)], "#FFFFFF", 6),
        line([(76, 132), (102, 142)], "#FFFFFF", 6),
    ]


def g_hat():
    return [
        rect(86, 64, 84, 92, INK, rx=8),
        rect(86, 130, 84, 16, RED),
        rect(48, 150, 160, 24, INK, rx=12),
    ]


def g_shirt():
    return [poly([(88, 60), (120, 60), (128, 78), (136, 60), (168, 60), (218, 102),
                  (192, 130), (172, 114), (172, 206), (84, 206), (84, 114),
                  (64, 130), (38, 102)], GREEN)]


OBJECTS = {
    "apple": g_apple, "banana": g_banana, "orange": g_orange, "star": g_star,
    "ball": g_ball, "fish": g_fish, "dog": g_dog, "cat": g_cat, "bird": g_bird,
    "bus": g_bus, "boat": g_boat, "shoe": g_shoe, "hat": g_hat, "shirt": g_shirt,
}


def g_shape(kind, color):
    c = COLORS[color]
    if kind == "circle":
        return [circle(128, 128, 78, c)]
    if kind == "square":
        return [rect(52, 52, 152, 152, c, rx=10)]
    if kind == "triangle":
        return [poly([(128, 44), (214, 206), (42, 206)], c)]
    if kind == "star":
        return [poly(star_pts(128, 136, 88, 38), c)]
    raise KeyError(kind)


SHAPES = ["circle", "square", "triangle", "star"]


# --- register icons ------------------------------------------------------------

def _reg(name, label, shapes, bg=BG, dims=None):
    pm.ICONS[name] = (bg, label, shapes)
    if dims:
        pm.ICON_DIMS[name] = dims


COUNT_POS = {
    1: ([(128, 128)], 0.78),
    2: ([(84, 128), (172, 128)], 0.46),
    3: ([(128, 80), (80, 172), (176, 172)], 0.44),
    4: ([(82, 82), (174, 82), (82, 174), (174, 174)], 0.42),
    5: ([(78, 78), (178, 78), (128, 128), (78, 178), (178, 178)], 0.40),
}
WORD = {"apple": ("apple", "apples"), "star": ("star", "stars"),
        "ball": ("ball", "balls"), "fish": ("fish", "fish")}


def register_icons():
    for k, fn in OBJECTS.items():
        _reg(k, f"a {k}", fn())
    # counting groups
    for obj in WORD:
        for n, (pts, s) in COUNT_POS.items():
            shapes = []
            for (px, py) in pts:
                shapes += place(OBJECTS[obj](), s, px - 128, py - 128)
            _reg(f"count-{obj}-{n}", f"{n} {WORD[obj][0 if n == 1 else 1]}", shapes)
        _reg(f"size-{obj}-big", f"a big {obj}", place(OBJECTS[obj](), 1.0))
        _reg(f"size-{obj}-small", f"a small {obj}", place(OBJECTS[obj](), 0.5, 0, 30))
    # coloured shapes
    for kind in SHAPES:
        for color in COLORS:
            _reg(f"shape-{kind}-{color}", f"a {color} {kind}", g_shape(kind, color))
    # tall / short
    _reg("tall-tree", "a tall tree", [
        rect(114, 96, 28, 140, "#8B5A2B", rx=6),
        circle(128, 66, 46, "#3C9D4E"),
        circle(96, 98, 30, "#4CB05E"),
        circle(160, 98, 30, "#4CB05E"),
    ])
    _reg("short-tree", "a short tree", [
        rect(114, 178, 28, 52, "#8B5A2B", rx=6),
        circle(128, 160, 34, "#3C9D4E"),
        circle(104, 186, 22, "#4CB05E"),
        circle(152, 186, 22, "#4CB05E"),
    ])
    cols = [RED, BLUE, YELLOW, GREEN, "#7B4BB7"]
    _reg("tall-tower", "a tall tower", [rect(94, 214 - 40 * (i + 1) + 6, 68, 36, cols[i], rx=4)
                                        for i in range(5)] + [rect(40, 218, 176, 10, "#8A8F98", rx=4)])
    _reg("short-tower", "a short tower", [rect(94, 214 - 40 * (i + 1) + 6, 68, 36, cols[i], rx=4)
                                          for i in range(2)] + [rect(40, 218, 176, 10, "#8A8F98", rx=4)])
    # position
    box = [rect(56, 128, 144, 84, "#C98B4B", rx=8), rect(56, 128, 144, 16, "#A8703A", rx=6)]
    ball_s = lambda cx, cy, r: [circle(cx, cy, r, "#E8604C"),
                                line([(cx - r, cy - 4), (cx + r, cy - 4)], "#FFFFFF", 5)]
    _reg("ball-in-box", "a ball inside a box", ball_s(128, 112, 32) + box)
    _reg("ball-out-box", "a ball outside a box",
         place(box, 0.8, -38, 14) + ball_s(196, 190, 28))
    table = [rect(36, 100, 184, 18, "#8B5A2B", rx=5),
             rect(54, 118, 14, 100, "#8B5A2B"), rect(188, 118, 14, 100, "#8B5A2B")]
    _reg("ball-on-table", "a ball on a table", table + ball_s(128, 66, 34))
    _reg("ball-under-table", "a ball under a table", table + ball_s(128, 184, 32))
    # pattern strips
    register_patterns()


# pattern glyph helpers (cell icons) ------------------------------------------

def glyph(name):
    kind, _, arg = name.partition(":")
    if kind == "dot":
        return g_shape("circle", arg)
    if kind in SHAPES:
        return g_shape(kind, arg)
    if kind == "obj":
        return OBJECTS[arg]()
    if kind == "big":
        return place(OBJECTS[arg](), 1.0)
    if kind == "small":
        return place(OBJECTS[arg](), 0.5)
    raise KeyError(name)


PATTERNS = {
    # id: (sequence of 5 shown glyphs, answer glyph, answer label, choice glyphs+labels)
    "p-rb": (["dot:red", "dot:blue", "dot:red", "dot:blue", "dot:red"],
             "blue", [("dot:red", "red", "shape-circle-red"),
                      ("dot:green", "green", "shape-circle-green"),
                      ("dot:blue", "blue", "shape-circle-blue")]),
    "p-yg": (["dot:yellow", "dot:green", "dot:yellow", "dot:green", "dot:yellow"],
             "green", [("dot:yellow", "yellow", "shape-circle-yellow"),
                       ("dot:blue", "blue", "shape-circle-blue"),
                       ("dot:green", "green", "shape-circle-green")]),
    "p-cs": (["circle:blue", "square:blue", "circle:blue", "square:blue", "circle:blue"],
             "square", [("circle:blue", "circle", "shape-circle-blue"),
                        ("square:blue", "square", "shape-square-blue"),
                        ("triangle:blue", "triangle", "shape-triangle-blue")]),
    "p-tc": (["triangle:red", "circle:red", "triangle:red", "circle:red", "triangle:red"],
             "circle", [("triangle:red", "triangle", "shape-triangle-red"),
                        ("star:red", "star", "shape-star-red"),
                        ("circle:red", "circle", "shape-circle-red")]),
    "p-dc": (["obj:dog", "obj:cat", "obj:dog", "obj:cat", "obj:dog"],
             "cat", [("obj:dog", "dog", "dog"),
                     ("obj:fish", "fish", "fish"),
                     ("obj:cat", "cat", "cat")]),
    "p-ab": (["obj:apple", "obj:banana", "obj:apple", "obj:banana", "obj:apple"],
             "banana", [("obj:banana", "banana", "banana"),
                        ("obj:apple", "apple", "apple"),
                        ("obj:orange", "orange", "orange")]),
    "p-rrb": (["dot:red", "dot:red", "dot:blue", "dot:red", "dot:red"],
              "blue", [("dot:red", "red", "shape-circle-red"),
                       ("dot:blue", "blue", "shape-circle-blue"),
                       ("dot:green", "green", "shape-circle-green")]),
    "p-rbg": (["dot:red", "dot:blue", "dot:green", "dot:red", "dot:blue"],
              "green", [("dot:blue", "blue", "shape-circle-blue"),
                        ("dot:green", "green", "shape-circle-green"),
                        ("dot:red", "red", "shape-circle-red")]),
    "p-csq": (["circle:blue", "square:blue", "triangle:blue", "circle:blue", "square:blue"],
              "triangle", [("circle:blue", "circle", "shape-circle-blue"),
                           ("square:blue", "square", "shape-square-blue"),
                           ("triangle:blue", "triangle", "shape-triangle-blue")]),
    "p-bs": (["big:ball", "small:ball", "big:ball", "small:ball", "big:ball"],
             "small", [("small:ball", "small ball", "size-ball-small"),
                       ("big:ball", "big ball", "size-ball-big")]),
}
PATTERN_ANSWER = {"p-rb": "blue", "p-yg": "green", "p-cs": "square", "p-tc": "circle",
                  "p-dc": "cat", "p-ab": "banana", "p-rrb": "blue", "p-rbg": "green",
                  "p-csq": "triangle", "p-bs": "small ball"}


def register_patterns():
    for pid, (seq, _ans, _choices) in PATTERNS.items():
        shapes = []
        for i, g in enumerate(seq):
            shapes += place(glyph(g), 0.32, 40 + 80 * i - 128, 80 - 128)
        # fixed sixth cell: question mark
        shapes += [rect(412, 20, 56, 120, "#FFFFFF", rx=14),
                   text(440, 80, "?", 64, INK)]
        # The strip has five shown cells (x 0-400) plus the blank cell.
        name = f"pattern-{pid}"
        _reg(name, "a pattern with the last picture missing", shapes, dims=(480, 160))


# --- item builders -------------------------------------------------------------

def mk(pack, slug, skill, type_, spoken, choices, correct, *, level=0,
       prompt=None, media=None, template=None):
    assert correct in choices, (slug, correct, choices)
    it = {
        "id": f"{pack}.{slug}",
        "tier": "T",
        "skills": [skill],
        "type": type_,
        "spoken": spoken,
        "symbolic": "",
        "promptMedia": f"media:{prompt}.webp" if prompt else None,
        "choices": list(choices),
    }
    if media:
        assert len(media) == len(choices), slug
        it["choiceMedia"] = [f"media:{m}.webp" for m in media]
    it.update({
        "correct": correct,
        "formats": ["choice"],
        "weight": 1,
        "level": level,
    })
    if template:
        it["template"] = template
    return it


def rot(seq, k):
    k %= len(seq)
    return seq[k:] + seq[:k]


# --- pack: visual-count ---------------------------------------------------------

def pack_visual_count():
    P = "visual-count"
    items = []
    near = {1: [2, 3], 2: [1, 3], 3: [2, 4], 4: [3, 5], 5: [4, 3]}
    for obj, n in [("apple", 1), ("apple", 2), ("apple", 3), ("star", 2), ("star", 3),
                   ("star", 4), ("ball", 1), ("ball", 3), ("ball", 5), ("fish", 2),
                   ("fish", 4), ("fish", 5)]:
        opts = sorted([n] + near[n])
        plural = WORD[obj][1]
        items.append(mk(P, f"count.{obj}{n}", "count-picture", "world",
                        f"How many {plural} are there?", [str(x) for x in opts], str(n),
                        level=0 if n <= 3 else 1, prompt=f"count-{obj}-{n}",
                        template="visual_count"))
    cmp = [
        ("more", "star", [2, 5, 3], 5), ("more", "apple", [4, 1, 3], 4),
        ("more", "ball", [3, 5], 5), ("fewer", "fish", [4, 2, 5], 2),
        ("fewer", "apple", [3, 1, 2], 1), ("fewer", "star", [5, 4], 4),
    ]
    for i, (how, obj, ns, ans) in enumerate(cmp):
        plural = WORD[obj][1]
        comparison = {"more": "most", "fewer": "fewest"}[how] if len(ns) > 2 else how
        lab = [f"{n} {WORD[obj][0 if n == 1 else 1]}" for n in ns]
        items.append(mk(P, f"cmp.{how}.{obj}{i}", "more-fewer", "picture",
                        f"Which group has the {comparison} {plural}?" if len(ns) > 2
                        else f"Which group has {comparison} {plural}?", lab,
                        f"{ans} {WORD[obj][0 if ans == 1 else 1]}", level=1,
                        media=[f"count-{obj}-{n}" for n in ns], template="more_less"))
    for obj, n, asked in [("apple", 3, 3), ("star", 4, 5), ("ball", 2, 2), ("fish", 5, 4)]:
        yes = n == asked
        items.append(mk(P, f"yn.{obj}{asked}", "count-yes-no", "picture",
                        f"Are there {asked} {WORD[obj][1]}?", ["Yes", "No"],
                        "Yes" if yes else "No", level=1,
                        prompt=f"count-{obj}-{n}", template="yes_no_picture"))
    return items


# --- pack: shape-color -----------------------------------------------------------

def pack_shape_color():
    P = "shape-color"
    items = []
    for i, (shape, color) in enumerate([
        ("circle", "blue"), ("square", "red"), ("triangle", "green"), ("star", "yellow"),
        ("circle", "green"), ("triangle", "blue"), ("square", "yellow"), ("star", "red"),
    ]):
        others = [s for s in SHAPES if s != shape]
        opts = rot(others[:2] + [shape], i)
        items.append(mk(P, f"shape.{shape}.{color}", "shape-find", "picture",
                        f"Which one is the {shape}?", opts, shape, level=0,
                        media=[f"shape-{o}-{color}" for o in opts], template="shape_match"))
    cols = list(COLORS)
    for i, (shape, color) in enumerate([("circle", "red"), ("square", "blue"),
                                        ("triangle", "yellow"), ("star", "green"),
                                        ("circle", "green"), ("triangle", "red")]):
        others = [c for c in cols if c != color]
        opts = rot([others[i % 3], others[(i + 1) % 3], color], i)
        items.append(mk(P, f"color.{shape}.{color}", "color-find", "picture",
                        f"Which {shape} is {color}?", opts, color, level=0,
                        media=[f"shape-{shape}-{o}" for o in opts], template="color_find"))
    for i, (shape, color, other_shape, other_color) in enumerate([
        ("triangle", "blue", "square", "red"), ("circle", "yellow", "star", "green"),
        ("square", "green", "triangle", "blue"), ("star", "red", "circle", "yellow"),
    ]):
        tiles = [(shape, color), (shape, other_color), (other_shape, color)]
        tiles = rot(tiles, i)
        labels = [f"{c} {s}" for s, c in tiles]
        items.append(mk(P, f"both.{shape}.{color}", "shape-and-color", "picture",
                        f"Find the {color} {shape}.", labels, f"{color} {shape}", level=1,
                        media=[f"shape-{s}-{c}" for s, c in tiles], template="shape_color"))
    for i, (shown, color, asked, yes) in enumerate([
        ("circle", "red", "circle", True), ("square", "blue", "triangle", False),
        ("triangle", "green", "triangle", True), ("star", "yellow", "circle", False),
    ]):
        items.append(mk(P, f"yn.{shown}.{asked}", "shape-yes-no", "picture",
                        f"Is this a {asked}?", ["Yes", "No"], "Yes" if yes else "No",
                        level=1, prompt=f"shape-{shown}-{color}", template="yes_no_picture"))
    return items


# --- pack: odd-one-out --------------------------------------------------------------

def pack_odd_one_out():
    P = "odd-one-out"
    rows = [
        (["dog", "cat", "bird"], "apple"), (["apple", "banana", "orange"], "dog"),
        (["toy-car", "bus", "boat"], "cat"), (["shoe", "hat", "shirt"], "apple"),
        (["dog", "fish", "bird"], "shoe"), (["banana", "orange", "apple"], "toy-car"),
        (["bus", "boat", "toy-car"], "banana"), (["hat", "shirt", "shoe"], "fish"),
        (["cat", "dog", "fish"], "boat"), (["orange", "apple", "banana"], "hat"),
        (["bird", "cat", "dog"], "bus"), (["shirt", "shoe", "hat"], "orange"),
        (["fish", "dog", "cat"], "hat"), (["boat", "bus", "toy-car"], "orange"),
        (["shoe", "shirt", "hat"], "bird"), (["banana", "apple", "orange"], "bus"),
        (["bird", "fish", "dog"], "banana"), (["cat", "bird", "fish"], "shoe"),
    ]
    items = []
    categories = {
        "apple": "fruit", "banana": "fruit", "orange": "fruit",
        "bird": "animal", "cat": "animal", "dog": "animal", "fish": "animal",
        "boat": "vehicle", "bus": "vehicle", "toy-car": "vehicle",
        "hat": "wear", "shirt": "wear", "shoe": "wear",
    }
    prompts = {
        "fruit": "Tap the fruit.",
        "animal": "Tap the animal.",
        "vehicle": "Tap the thing you can ride in.",
        "wear": "Tap the thing you can wear.",
    }
    for i, (same, odd) in enumerate(rows):
        opts = list(same)
        opts.insert(i % 4, odd)
        label = lambda n: "car" if n == "toy-car" else n
        items.append(mk(P, f"odd.{i + 1:02d}", "odd-one-out", "picture",
                        prompts[categories[odd]], [label(o) for o in opts], label(odd),
                        level=0 if i < 8 else 1, media=opts, template="odd_one_out"))
    return items


# --- pack: size-space ----------------------------------------------------------------

def pack_size_space():
    P = "size-space"
    items = []
    for i, (obj, how) in enumerate([("apple", "bigger"), ("ball", "smaller"),
                                    ("star", "bigger"), ("fish", "smaller"),
                                    ("ball", "bigger"), ("apple", "smaller"),
                                    ("fish", "bigger"), ("star", "smaller")]):
        big, small = f"the bigger {obj}", f"the smaller {obj}"
        opts = [big, small] if i % 2 else [small, big]
        media = [f"size-{obj}-big" if o == big else f"size-{obj}-small" for o in opts]
        items.append(mk(P, f"size.{how}.{obj}", "bigger-smaller", "picture",
                        f"Which {obj} is {how}?", opts, big if how == "bigger" else small,
                        level=0, media=media, template="size_compare"))
    for i, (thing, how) in enumerate([("tree", "taller"), ("tower", "shorter"),
                                      ("tower", "taller"), ("tree", "shorter")]):
        tall, short = f"the taller {thing}", f"the shorter {thing}"
        opts = [short, tall] if i % 2 == 0 else [tall, short]
        media = [f"tall-{thing}" if o == tall else f"short-{thing}" for o in opts]
        items.append(mk(P, f"height.{how}.{thing}", "taller-shorter", "picture",
                        f"Which {thing} is {how}?", opts, tall if how == "taller" else short,
                        level=0, media=media, template="size_compare"))
    pos = [
        ("inside", "Which picture shows the ball inside the box?", "inside the box",
         "outside the box", "ball-in-box", "ball-out-box", False),
        ("outside", "Which picture shows the ball outside the box?", "outside the box",
         "inside the box", "ball-out-box", "ball-in-box", True),
        ("on", "Which picture shows the ball on the table?", "on the table",
         "under the table", "ball-on-table", "ball-under-table", True),
        ("under", "Which picture shows the ball under the table?", "under the table",
         "on the table", "ball-under-table", "ball-on-table", False),
    ]
    for key, spoken, good, bad, good_m, bad_m, flip in pos:
        opts = [bad, good] if flip else [good, bad]
        media = [bad_m, good_m] if flip else [good_m, bad_m]
        items.append(mk(P, f"pos.{key}", "position", "picture", spoken, opts, good,
                        level=1, media=media, template="spatial"))
    return items


# --- pack: sound-rhyme ---------------------------------------------------------------

def pack_sound_rhyme():
    P = "sound-rhyme"
    items = []
    starts = [
        ("b", "bear", "ball", ["dog", "cat"]), ("d", "duck", "dog", ["apple", "fish"]),
        ("c", "cup", "cat", ["ball", "star"]), ("f", "fan", "fish", ["hat", "dog"]),
        ("a", "ant", "apple", ["dog", "tree"]), ("h", "hand", "hat", ["cat", "orange"]),
        ("bird", "bed", "bird", ["fish", "cat"]), ("s", "sun", "star", ["apple", "hat"]),
        ("t", "tap", "tree", ["cat", "ball"]), ("m", "map", "moon", ["dog", "apple"]),
    ]
    for i, (slug, example, ans, others) in enumerate(starts):
        opts = rot(others + [ans], i)
        items.append(mk(P, f"start.{slug}", "initial-sound", "picture",
                        f"Which picture name starts with the same sound as {example}?",
                        opts, ans, level=0 if i < 6 else 1,
                        media=opts, template="letter_sound"))
    rhymes = [
        ("cat", "hat", ["dog", "ball"]), ("noon", "moon", ["cat", "sun"]),
        ("bun", "sun", ["fish", "tree"]), ("bee", "tree", ["dog", "ball"]),
        ("wall", "ball", ["hat", "sun"]),
    ]
    for i, (w, ans, others) in enumerate(rhymes):
        opts = rot(others + [ans], i)
        items.append(mk(P, f"rhyme.{w}", "rhyme", "picture", f"Which picture name rhymes with {w}?",
                        opts, ans, level=1, media=opts, template="rhyme"))
    for i, (up, ans, others) in enumerate([("A", "a", ["e", "o"]), ("B", "b", ["d", "p"]),
                                           ("M", "m", ["n", "w"]), ("S", "s", ["z", "c"]),
                                           ("G", "g", ["q", "y"]), ("T", "t", ["f", "l"])]):
        opts = rot(others + [ans], i)
        items.append(mk(P, f"case.{up.lower()}", "letter-case", "read",
                        f"Which lowercase letter matches {up}?", opts, ans, level=1,
                        template="letter_case"))
    return items


# --- pack: pattern-visual ------------------------------------------------------------

def pack_pattern_visual():
    P = "pattern-visual"
    items = []
    for i, (pid, (_seq, ans, choices)) in enumerate(PATTERNS.items()):
        labels = [c[1] for c in choices]
        media = [c[2] for c in choices]
        correct = PATTERN_ANSWER[pid]
        items.append(mk(P, pid, "visual-pattern", "picture",
                        "What comes next in the pattern?", labels, correct,
                        level=0 if i < 6 else 1, prompt=f"pattern-{pid}", media=media,
                        template="pattern_visual"))
    return items


PACKS = [
    dict(id="visual-count", title="Count the Pictures", rank=4, age=(3, 5),
         build=pack_visual_count,
         topics=[("count-picture", "How many pictures"), ("more-fewer", "More and fewer groups"),
                 ("count-yes-no", "Yes or no: how many")]),
    dict(id="shape-color", title="Shapes and Colors", rank=5, age=(3, 5),
         build=pack_shape_color,
         topics=[("shape-find", "Find the shape"), ("color-find", "Find the color"),
                 ("shape-and-color", "Shape and color together"),
                 ("shape-yes-no", "Yes or no: is this a shape")]),
    dict(id="odd-one-out", title="Odd One Out", rank=6, age=(3, 5),
         build=pack_odd_one_out,
         topics=[("odd-one-out", "Which one does not belong")]),
    dict(id="size-space", title="Size and Space", rank=7, age=(3, 5),
         build=pack_size_space,
         topics=[("bigger-smaller", "Bigger and smaller"), ("taller-shorter", "Taller and shorter"),
                 ("position", "Inside, outside, on, under")]),
    dict(id="sound-rhyme", title="Sounds and Rhymes", rank=8, age=(4, 6),
         build=pack_sound_rhyme,
         topics=[("initial-sound", "First sounds"), ("rhyme", "Rhyming words"),
                 ("letter-case", "Big and small letters")]),
    dict(id="pattern-visual", title="Picture Patterns", rank=9, age=(3, 5),
         build=pack_pattern_visual,
         topics=[("visual-pattern", "What comes next in a picture pattern")]),
]


def catalog_rows():
    rows = []
    for p in PACKS:
        rows.append({
            "id": p["id"], "title": p["title"], "subject": "readiness", "band": "preschool",
            "ageMin": p["age"][0], "ageMax": p["age"][1], "difficultyRank": p["rank"],
            "next": None, "prev": None, "mix": [], "formats": ["choice"],
            "bundled": False, "coverageRequired": False,
            "topics": [{"id": t, "title": n} for t, n in p["topics"]],
        })
    return rows


def media_refs(items):
    refs = set()
    for it in items:
        if it.get("promptMedia"):
            refs.add(it["promptMedia"][6:-5])
        for m in it.get("choiceMedia") or []:
            refs.add(m[6:-5])
    return refs


def write_pack(p):
    register_icons()
    d = ROOT / p["id"]
    d.mkdir(parents=True, exist_ok=True)
    version = 1
    old = d / "manifest.json"
    if old.is_file():
        try:
            version = int(json.loads(old.read_text()).get("version") or 1)
        except (ValueError, TypeError):
            version = 1
    items = p["build"]()
    ids = [it["id"] for it in items]
    assert len(ids) == len(set(ids)), f"duplicate ids in {p['id']}"
    a_min, a_max = p["age"]
    curriculum = {
        "id": p["id"], "title": p["title"],
        "tiers": [{"id": "T", "label": p["title"], "ageMin": a_min, "ageMax": a_max}],
        "roundSize": 1, "earnMinutesPerCorrect": 2, "wrongBehavior": "disable",
        "consolingUnlock": True, "maxWrong": 3, "wrongChoiceLockMs": 1600,
        "status": "testing", "items": items,
    }
    manifest = {
        "id": p["id"], "title": p["title"], "ageMin": a_min, "ageMax": a_max,
        "difficultyRank": p["rank"], "next": None, "prev": None, "locale": "en",
        "version": version, "minAppVersion": 1, "bundled": False, "status": "testing",
        "description": (f"{DISCLAIMER} Ages {a_min}–{a_max}. {p['title']}: "
                        f"short picture checks, offered as a mix pack."),
        "contentSha256": "", "sizeBytes": 0,
    }
    (d / "curriculum.json").write_text(json.dumps(curriculum, indent=2, ensure_ascii=False) + "\n")
    (d / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    (d / "SIGNATURE").write_text("UNSIGNED-BUNDLED\n")
    used = media_refs(items)
    media = d / "media"
    for name in sorted(used):
        pm.write_icon(media, name)
    if media.is_dir():
        wanted = {f"{n}.{e}" for n in used for e in ("svg", "webp")}
        for f in media.iterdir():
            if f.is_file() and f.name not in wanted:
                f.unlink()
    print(f"{p['id']}: {len(items)} items, {len(used)} icons")


def main():
    only = set(sys.argv[1:])
    for p in PACKS:
        if not only or p["id"] in only:
            write_pack(p)


if __name__ == "__main__":
    main()
