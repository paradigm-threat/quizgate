#!/usr/bin/env python3
"""Render First Touch's existing Android drawables for web and iPad (macOS sips)."""
from pathlib import Path
import json
import subprocess
import tempfile
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / "curricula/first-touch"
DRAWABLES = ROOT / "UnlockQuiz/res/drawable"
ANDROID = "{http://schemas.android.com/apk/res/android}"
SVG = "http://www.w3.org/2000/svg"
CANVAS = 120


def dp(element: ET.Element, field: str, default: int) -> float:
    return float(element.get(ANDROID + field, str(default)).removesuffix("dp"))


def append_shape(svg: ET.Element, element: ET.Element, width=CANVAS, height=CANVAS):
    size = element.find("size")
    if size is not None:
        width = dp(size, "width", width)
        height = dp(size, "height", height)
    solid = element.find("solid")
    fill = solid.attrib[ANDROID + "color"]
    if fill == "#00000000":
        return
    kind = element.attrib[ANDROID + "shape"]
    if kind == "oval":
        ET.SubElement(svg, "ellipse", fill=fill, cx="60", cy="60",
                      rx=str(width / 2), ry=str(height / 2))
    elif kind == "rectangle":
        corners = element.find("corners")
        radius = dp(corners, "radius", 0) if corners is not None else 0
        ET.SubElement(svg, "rect", fill=fill, x=str((CANVAS - width) / 2),
                      y=str((CANVAS - height) / 2), width=str(width),
                      height=str(height), rx=str(radius))
    else:
        raise ValueError(f"Unsupported First Touch shape: {kind}")


def convert(source: Path, destination: Path):
    element = ET.parse(source).getroot()
    svg = ET.Element("svg", xmlns=SVG, width="240", height="240", viewBox="0 0 120 120")
    if element.tag == "vector":
        assert dp(element, "viewportWidth", 0) == dp(element, "viewportHeight", 0) == CANVAS
        for child in element:
            if child.tag != "path":
                raise ValueError(f"Unsupported vector element: {child.tag}")
            ET.SubElement(svg, "path", fill=child.attrib[ANDROID + "fillColor"],
                          d=child.attrib[ANDROID + "pathData"])
    elif element.tag == "shape":
        append_shape(svg, element)
    elif element.tag == "layer-list":
        for layer in element:
            if layer.get(ANDROID + "gravity", "center") != "center":
                raise ValueError(f"Unsupported gravity in {source.name}")
            append_shape(svg, layer.find("shape"), dp(layer, "width", CANVAS),
                         dp(layer, "height", CANVAS))
    else:
        raise ValueError(f"Unsupported drawable: {element.tag}")
    with tempfile.TemporaryDirectory() as scratch:
        vector = Path(scratch) / "image.svg"
        ET.ElementTree(svg).write(vector, encoding="utf-8")
        subprocess.run(["sips", "-s", "format", "png", str(vector), "--out", str(destination)],
                       check=True, stdout=subprocess.DEVNULL)


def main():
    items = json.loads((PACK / "curriculum.json").read_text())["items"]
    references = {
        ref
        for item in items
        for ref in [item.get("promptMedia"), *item.get("choiceMedia", [])]
        if ref
    }
    names = {ref.removeprefix("media:").removeprefix("drawable:").removesuffix(".png")
             for ref in references}
    assets = {name for name in names if name.startswith("ft_")}
    out = PACK / "media"
    out.mkdir(exist_ok=True)
    for name in sorted(assets):
        convert(DRAWABLES / f"{name}.xml", out / f"{name}.png")
    print(f"Rendered {len(assets)} First Touch images")


if __name__ == "__main__":
    main()
