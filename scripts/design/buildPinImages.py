"""1000×1500 Pinterest-Pin-Karten (2:3, sRGB PNG) aus dem deklarativen Manifest erzeugen.

Dieses Begleitmodul zu `scripts/design/buildOgImages.py` nutzt dieselbe
Pillow-/fontTools-Pipeline (`ensure_fonts`, `text_layer`, `place`) und dieselbe
Markenpalette aus `app/globals.css` (`BG`, `INK`, `INK_SOFT`, `OXIDE`, `SOOT`).

Alle Inhalte stehen deklarativ in `lib/seo/pins.manifest.json`, sodass neue
Pinterest-Pins ohne Code-Änderung ergänzt werden können. Unterstützt drei
vertikale Kartenlayouts:
  - `cheatsheet` : Spickzettel / Referenztabellen (z. B. Kabelquerschnitt, Sicherungen)
  - `blueprint`  : Schaltplan-Vorlagen (alle 5 Einträge aus `PLANNER_TEMPLATES`)
  - `calculator` : Rechner-Highlight-Karten mit Kennzahlen und Rechenbeispiel
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import io
import json
import pathlib
import sys
from typing import Any

from PIL import Image, ImageCms, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[2]
MANIFEST_PATH = ROOT / "lib/seo/pins.manifest.json"
PINS_DIR = ROOT / "public/pins"

PIN_WIDTH = 1000
PIN_HEIGHT = 1500

# ── Markenpalette aus app/globals.css / buildOgImages.py ──────────────────
BG = (236, 238, 240)  # --surface-canvas (hell)
PANEL = (244, 246, 247)  # --surface-panel
RAISED = (255, 255, 255)  # --surface-raised
RULE = (210, 215, 219)  # --rule
RULE_STRONG = (176, 183, 189)  # --rule-strong
INK = (22, 24, 26)  # --text-high
INK_SOFT = (74, 81, 88)  # --text-med
OXIDE = (163, 74, 36)  # --oxide (hell)
OXIDE_LIGHT = (224, 145, 101)  # --chrome-accent (Oxid auf Graphit)
SOOT = (26, 29, 32)  # --soot
CHROME = (35, 39, 43)  # --chrome-surface
CHROME_RULE = (58, 64, 70)  # --chrome-rule
CHROME_TEXT = (242, 244, 245)  # --chrome-text-high
CHROME_TEXT_MED = (179, 187, 193)  # --chrome-text-med

def _deterministic_srgb_profile() -> bytes:
    """Erzeugt ein valides sRGB-ICC-Profil ohne Laufzeit-Zeitstempel (byte-deterministisch)."""
    raw = bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    # ICC-Header Bytes 24..35 sind das Erstellungsdatum (dateTimeNumber, 6×uint16 big-endian).
    # Ein festes Datum garantiert byte-identische PNGs über wiederholte Läufe.
    raw[24:36] = (2026).to_bytes(2, "big") + (1).to_bytes(2, "big") + (1).to_bytes(2, "big") + b"\x00" * 6
    return bytes(raw)


# Deterministisches sRGB-ICC-Profil für Pinterest Product Specs (sRGB PNG)
SRGB_ICC_PROFILE = _deterministic_srgb_profile()

MARGIN_X = 64
CONTENT_W = PIN_WIDTH - 2 * MARGIN_X  # 872 px
FOOTER_H = 112

BLUEPRINT_HEADER_MIN_H = 376
BLUEPRINT_DIVIDER_H = 4
BLUEPRINT_HEADER_CLEARANCE = 40
BLUEPRINT_MIN_CLEARANCE = 36


@dataclass(frozen=True)
class BlueprintHeaderLayout:
    eyebrow_y: int
    eyebrow_layer: Image.Image
    title_y: int
    title_font: ImageFont.FreeTypeFont
    title_lines: list[str]
    subtitle_y: int
    sub_font: ImageFont.FreeTypeFont
    sub_lines: list[str]
    badge_y: int | None
    badge_font: ImageFont.FreeTypeFont | None
    content_bottom: int
    header_h: int
    divider_top: int
    clearance: int


def _font(fonts: dict[str, pathlib.Path], key: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(fonts[key]), size)


def _measure(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont) -> float:
    return draw.textlength(text, font=font)


def _split_long_word(
    draw: ImageDraw.ImageDraw, word: str, font: ImageFont.FreeTypeFont, max_width: int
) -> list[str]:
    """Bricht überlange deutsche Komposita sauber mit Bindestrich um."""
    if _measure(draw, word, font) <= max_width:
        return [word]

    # Zuerst an vorhandenen Bindestrichen trennen
    if "-" in word and not word.startswith("-") and not word.endswith("-"):
        parts = word.split("-")
        chunks: list[str] = []
        current = ""
        for idx, part in enumerate(parts):
            piece = part + ("-" if idx < len(parts) - 1 else "")
            candidate = current + piece
            if current and _measure(draw, candidate, font) > max_width:
                chunks.append(current)
                current = piece
            else:
                current = candidate
        if current:
            chunks.append(current)
        if all(_measure(draw, c, font) <= max_width for c in chunks):
            return chunks

    # Rückfall: zeichenweise mit Bindestrich trennen, damit nichts überläuft
    chunks = []
    remaining = word
    while remaining:
        if _measure(draw, remaining, font) <= max_width:
            chunks.append(remaining)
            break
        lo, hi = 1, len(remaining)
        best = 1
        while lo <= hi:
            mid = (lo + hi) // 2
            probe = remaining[:mid] + "-"
            if _measure(draw, probe, font) <= max_width:
                best = mid
                lo = mid + 1
            else:
                hi = mid - 1
        chunks.append(remaining[:best] + "-")
        remaining = remaining[best:]
    return chunks


def wrap_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont,
    max_width: int,
    max_lines: int | None = None,
) -> list[str]:
    """Bricht Text deterministisch auf `max_width` um und kürzt bei `max_lines` sauber."""
    words: list[str] = []
    for token in text.split():
        words.extend(_split_long_word(draw, token, font, max_width))

    lines: list[str] = []
    current = ""
    for word in words:
        candidate = word if not current else f"{current} {word}"
        if _measure(draw, candidate, font) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)

    if max_lines is not None and len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        ellipsis = "…"
        while last and _measure(draw, last + ellipsis, font) > max_width:
            last = last[:-1].rstrip(" ,;:-")
        lines[-1] = (last + ellipsis) if last else ellipsis

    return lines


def draw_wrapped(
    draw: ImageDraw.ImageDraw,
    text: str,
    x: int,
    y: int,
    font: ImageFont.FreeTypeFont,
    color: tuple[int, int, int],
    max_width: int,
    line_height: int,
    max_lines: int | None = None,
) -> int:
    """Zeichnet umgebrochenen Text und gibt die nächste Y-Koordinate zurück."""
    lines = wrap_text(draw, text, font, max_width, max_lines=max_lines)
    for line in lines:
        assert _measure(draw, line, font) <= max_width + 1, f"Zeilenüberlauf: {line!r}"
        draw.text((x, y), line, font=font, fill=color)
        y += line_height
    return y


def _build_eyebrow_layer(
    text: str,
    font_path: pathlib.Path,
    size: int,
    max_width: int,
    tracking: float = 3.0,
) -> Image.Image:
    """Erzeugt die gesperrte Beiwort-Textmaske mit Breitenbegrenzung."""
    from buildOgImages import text_layer

    layer = text_layer(text, font_path, size, tracking)
    if layer.width > max_width:
        # Sperrung reduzieren, damit nichts abgeschnitten wird
        layer = text_layer(text, font_path, size, 0.5)
    if layer.width > max_width:
        scale = max_width / layer.width
        layer = layer.resize(
            (max(1, round(layer.width * scale)), max(1, round(layer.height * scale)))
        )
    return layer


def draw_tracked_eyebrow(
    canvas: Image.Image,
    text: str,
    x: int,
    y: int,
    font_path: pathlib.Path,
    size: int,
    color: tuple[int, int, int],
    max_width: int,
    tracking: float = 3.0,
) -> int:
    """Nutzt `text_layer` und `place` aus buildOgImages für gesperrte Beiworte."""
    from buildOgImages import place

    layer = _build_eyebrow_layer(text, font_path, size, max_width, tracking)
    place(canvas, layer, x, y, color)
    return y + layer.height


def _measure_badge_height(text: str, font: ImageFont.FreeTypeFont) -> int:
    """Berechnet die Höhe einer Badge-Box analog zu `draw_badge`."""
    pad_y = 10
    bbox = font.getbbox(text)
    th = bbox[3] - bbox[1]
    return th + 2 * pad_y


def draw_badge(
    draw: ImageDraw.ImageDraw,
    text: str,
    x: int,
    y: int,
    font: ImageFont.FreeTypeFont,
    bg_color: tuple[int, int, int],
    text_color: tuple[int, int, int],
    border_color: tuple[int, int, int] | None = None,
) -> int:
    """Zeichnet eine kompakte technische Kennzeichnung (Badge)."""
    pad_x = 18
    pad_y = 10
    tw = round(_measure(draw, text, font))
    bbox = font.getbbox(text)
    th = bbox[3] - bbox[1]
    w = tw + 2 * pad_x
    h = th + 2 * pad_y
    draw.rectangle([x, y, x + w, y + h], fill=bg_color, outline=border_color, width=2 if border_color else 0)
    draw.text((x + pad_x, y + pad_y - bbox[1]), text, font=font, fill=text_color)
    return y + h


def draw_footer(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    fonts: dict[str, pathlib.Path],
    domain: str,
    cta_label: str,
) -> None:
    """Einheitliche dunkle Fußleiste mit 12V-Monogramm und Domain-Kennung."""
    from buildOgImages import place, text_layer

    top = PIN_HEIGHT - FOOTER_H
    draw.rectangle([0, top, PIN_WIDTH, PIN_HEIGHT], fill=SOOT)
    draw.rectangle([0, top, PIN_WIDTH, top + 4], fill=OXIDE)

    # 12V-Monogramm-Quadrat links
    mark_size = 64
    mark_x = MARGIN_X
    mark_y = top + (FOOTER_H - mark_size) // 2 + 2
    draw.rectangle([mark_x, mark_y, mark_x + mark_size, mark_y + mark_size], fill=CHROME, outline=OXIDE, width=2)
    glyph = text_layer("12V", fonts["display"], 42, -1)
    scale = min(44 / glyph.width, 34 / glyph.height)
    glyph = glyph.resize((max(1, round(glyph.width * scale)), max(1, round(glyph.height * scale))))
    place(
        canvas,
        glyph,
        mark_x + (mark_size - glyph.width) // 2,
        mark_y + (mark_size - glyph.height) // 2,
        OXIDE_LIGHT,
    )

    # Domain + CTA-Zeile
    text_x = mark_x + mark_size + 22
    max_w = PIN_WIDTH - MARGIN_X - text_x
    domain_font = _font(fonts, "mono-bold", 24)
    cta_font = _font(fonts, "mono", 18)

    draw.text((text_x, top + 26), domain.upper(), font=domain_font, fill=CHROME_TEXT)
    cta_lines = wrap_text(draw, cta_label, cta_font, max_w, max_lines=1)
    draw.text((text_x, top + 60), cta_lines[0], font=cta_font, fill=CHROME_TEXT_MED)


def _check_glyphs(fonts: dict[str, pathlib.Path], texts: list[str]) -> None:
    """Stellt sicher, dass alle verwendeten Zeichen in den geladenen Schriften liegen."""
    from fontTools.ttLib import TTFont

    cmaps = {key: set(TTFont(path).getBestCmap().keys()) for key, path in fonts.items()}
    common_cmap = set.intersection(*cmaps.values())
    missing: set[str] = set()
    for text in texts:
        for ch in text:
            if ch in ("\n", "\t", " "):
                continue
            if ord(ch) not in common_cmap:
                missing.add(ch)
    if missing:
        raise ValueError(f"Fehlende Glyphen in den geladenen Schriften: {''.join(sorted(missing))}")


def _collect_strings(pin: dict[str, Any]) -> list[str]:
    found: list[str] = []

    def walk(val: Any) -> None:
        if isinstance(val, str):
            found.append(val)
        elif isinstance(val, list):
            for item in val:
                walk(item)
        elif isinstance(val, dict):
            for k, v in val.items():
                if k in ("id", "filename", "layout", "route", "templateId", "alt", "caption", "pinDescription"):
                    continue
                walk(v)

    walk(pin)
    return found


def render_cheatsheet(
    pin: dict[str, Any], fonts: dict[str, pathlib.Path], domain: str
) -> Image.Image:
    """Layout 1: Referenz-Spickzettel mit Kopf, Datentabelle und Merkkasten."""
    canvas = Image.new("RGB", (PIN_WIDTH, PIN_HEIGHT), BG)
    draw = ImageDraw.Draw(canvas)

    # Oberer Oxid-Akzentbalken
    draw.rectangle([0, 0, PIN_WIDTH, 12], fill=OXIDE)

    y = 62
    y = draw_tracked_eyebrow(canvas, pin["eyebrow"], MARGIN_X, y, fonts["mono-bold"], 22, OXIDE, CONTENT_W, 2.5)
    y += 28

    title_font = _font(fonts, "display", 62)
    y = draw_wrapped(draw, pin["title"], MARGIN_X, y, title_font, INK, CONTENT_W, 72, max_lines=2)
    y += 16

    sub_font = _font(fonts, "mono", 22)
    y = draw_wrapped(draw, pin["subtitle"], MARGIN_X, y, sub_font, INK_SOFT, CONTENT_W, 33, max_lines=3)
    y += 24

    if pin.get("badge"):
        badge_font = _font(fonts, "mono-bold", 19)
        y = draw_badge(draw, pin["badge"], MARGIN_X, y, badge_font, SOOT, CHROME_TEXT)
        y += 26
    else:
        draw.rectangle([MARGIN_X, y, MARGIN_X + 140, y + 6], fill=OXIDE)
        y += 30

    # Tabelle
    table = pin["table"]
    headers: list[str] = table["headers"]
    rows: list[list[str]] = table["rows"]
    num_cols = len(headers)

    if num_cols == 2:
        col_widths = [255, CONTENT_W - 255]
    else:
        first_w = round(CONTENT_W * 0.28)
        rest_w = (CONTENT_W - first_w) // (num_cols - 1)
        col_widths = [first_w] + [rest_w] * (num_cols - 2) + [CONTENT_W - first_w - rest_w * (num_cols - 2)]

    header_h = 62
    header_font = _font(fonts, "mono-bold", 22)
    cell_font = _font(fonts, "mono", 22 if num_cols > 2 else 21)
    cell_bold_font = _font(fonts, "mono-bold", 22 if num_cols > 2 else 21)

    table_top = y
    draw.rectangle([MARGIN_X, y, MARGIN_X + CONTENT_W, y + header_h], fill=SOOT)
    cx = MARGIN_X
    for idx, heading in enumerate(headers):
        pad = 20
        lines = wrap_text(draw, heading, header_font, col_widths[idx] - 2 * pad, max_lines=1)
        draw.text((cx + pad, y + 18), lines[0], font=header_font, fill=CHROME_TEXT)
        cx += col_widths[idx]
    y += header_h

    for r_idx, row in enumerate(rows):
        row_bg = RAISED if r_idx % 2 == 0 else PANEL
        # Zeilenhöhe aus umgebrochenem Inhalt berechnen
        wrapped_cells = []
        max_lines_in_row = 1
        for c_idx, val in enumerate(row):
            f = cell_bold_font if c_idx == 0 else cell_font
            pad = 20
            wlines = wrap_text(draw, val, f, col_widths[c_idx] - 2 * pad, max_lines=2)
            wrapped_cells.append((wlines, f))
            max_lines_in_row = max(max_lines_in_row, len(wlines))

        line_h = 30
        row_h = max(64, max_lines_in_row * line_h + 26)
        draw.rectangle([MARGIN_X, y, MARGIN_X + CONTENT_W, y + row_h], fill=row_bg)
        draw.line([(MARGIN_X, y + row_h), (MARGIN_X + CONTENT_W, y + row_h)], fill=RULE, width=1)

        cx = MARGIN_X
        for c_idx, (wlines, f) in enumerate(wrapped_cells):
            pad = 20
            block_h = len(wlines) * line_h
            ty = y + (row_h - block_h) // 2
            col_color = OXIDE if (c_idx == num_cols - 1 and num_cols > 2) else (INK if c_idx == 0 else INK_SOFT)
            for wl in wlines:
                draw.text((cx + pad, ty), wl, font=f, fill=col_color)
                ty += line_h
            cx += col_widths[c_idx]
        y += row_h

    # Außenrahmen der Tabelle
    draw.rectangle([MARGIN_X, table_top, MARGIN_X + CONTENT_W, y], outline=RULE_STRONG, width=2)
    y += 32

    # Merkkasten (Formel / Hinweis) — über dem Footer positionieren
    footer_top = PIN_HEIGHT - FOOTER_H
    note_max_bottom = footer_top - 32
    note_title = pin.get("noteTitle", "HINWEIS")
    note_text = pin.get("note", "")
    if note_text:
        nt_font = _font(fonts, "mono-bold", 19)
        nb_font = _font(fonts, "mono", 21)
        note_lines = wrap_text(draw, note_text, nb_font, CONTENT_W - 56, max_lines=3)
        box_h = 26 + 30 + len(note_lines) * 31 + 22
        box_y = min(y, note_max_bottom - box_h)
        draw.rectangle([MARGIN_X, box_y, MARGIN_X + CONTENT_W, box_y + box_h], fill=RAISED, outline=RULE_STRONG, width=2)
        draw.rectangle([MARGIN_X, box_y, MARGIN_X + 8, box_y + box_h], fill=OXIDE)
        draw.text((MARGIN_X + 32, box_y + 22), note_title, font=nt_font, fill=OXIDE)
        ny = box_y + 56
        for nl in note_lines:
            draw.text((MARGIN_X + 32, ny), nl, font=nb_font, fill=INK)
            ny += 31

    draw_footer(canvas, draw, fonts, domain, pin["ctaLabel"])
    return canvas


def measure_blueprint_header(
    pin: dict[str, Any],
    fonts: dict[str, pathlib.Path],
    draw: ImageDraw.ImageDraw | None = None,
) -> BlueprintHeaderLayout:
    """Vermisst den dunklen Kopfbereich eines Blueprint-Pins vor dem Zeichnen."""
    if draw is None:
        draw = ImageDraw.Draw(Image.new("RGB", (PIN_WIDTH, PIN_HEIGHT), BG))

    eyebrow_y = 54
    eyebrow_layer = _build_eyebrow_layer(pin["eyebrow"], fonts["mono-bold"], 21, CONTENT_W, 2.5)
    title_y = eyebrow_y + eyebrow_layer.height + 26

    title_font = _font(fonts, "display", 64)
    title_lines = wrap_text(draw, pin["title"], title_font, CONTENT_W, max_lines=2)
    subtitle_y = title_y + len(title_lines) * 72 + 14

    sub_font = _font(fonts, "mono", 22)
    sub_lines = wrap_text(draw, pin["subtitle"], sub_font, CONTENT_W, max_lines=2)
    sub_bottom = subtitle_y + len(sub_lines) * 32

    badge_text = pin.get("badge")
    if badge_text:
        badge_y: int | None = sub_bottom + 22
        badge_font: ImageFont.FreeTypeFont | None = _font(fonts, "mono-bold", 19)
        content_bottom = badge_y + _measure_badge_height(badge_text, badge_font)
    else:
        badge_y = None
        badge_font = None
        content_bottom = sub_bottom

    header_h = max(
        BLUEPRINT_HEADER_MIN_H,
        content_bottom + BLUEPRINT_HEADER_CLEARANCE + BLUEPRINT_DIVIDER_H,
    )
    divider_top = header_h - BLUEPRINT_DIVIDER_H
    clearance = divider_top - content_bottom

    return BlueprintHeaderLayout(
        eyebrow_y=eyebrow_y,
        eyebrow_layer=eyebrow_layer,
        title_y=title_y,
        title_font=title_font,
        title_lines=title_lines,
        subtitle_y=subtitle_y,
        sub_font=sub_font,
        sub_lines=sub_lines,
        badge_y=badge_y,
        badge_font=badge_font,
        content_bottom=content_bottom,
        header_h=header_h,
        divider_top=divider_top,
        clearance=clearance,
    )


def render_blueprint(
    pin: dict[str, Any], fonts: dict[str, pathlib.Path], domain: str
) -> Image.Image:
    """Layout 2: Schaltplan-Vorlage (alle PLANNER_TEMPLATES)."""
    from buildOgImages import place

    canvas = Image.new("RGB", (PIN_WIDTH, PIN_HEIGHT), BG)
    draw = ImageDraw.Draw(canvas)

    # Dunkler technischer Kopfbereich (Graphit/Soot) — Höhe dynamisch vorab vermessen
    header = measure_blueprint_header(pin, fonts, draw)
    header_h = header.header_h
    draw.rectangle([0, 0, PIN_WIDTH, header_h], fill=SOOT)
    draw.rectangle([0, 0, PIN_WIDTH, 12], fill=OXIDE)
    draw.rectangle([0, header.divider_top, PIN_WIDTH, header_h], fill=OXIDE)

    place(canvas, header.eyebrow_layer, MARGIN_X, header.eyebrow_y, OXIDE_LIGHT)

    y = header.title_y
    for line in header.title_lines:
        assert _measure(draw, line, header.title_font) <= CONTENT_W + 1, f"Zeilenüberlauf: {line!r}"
        draw.text((MARGIN_X, y), line, font=header.title_font, fill=CHROME_TEXT)
        y += 72

    y = header.subtitle_y
    for line in header.sub_lines:
        assert _measure(draw, line, header.sub_font) <= CONTENT_W + 1, f"Zeilenüberlauf: {line!r}"
        draw.text((MARGIN_X, y), line, font=header.sub_font, fill=CHROME_TEXT_MED)
        y += 32

    if pin.get("badge") and header.badge_y is not None and header.badge_font is not None:
        draw_badge(
            draw,
            pin["badge"],
            MARGIN_X,
            header.badge_y,
            header.badge_font,
            CHROME,
            OXIDE_LIGHT,
            border_color=OXIDE,
        )

    # Schematischer Signalfluss-Streifen (4 Blöcke mit Pfeilen)
    y = header_h + 34
    flow: list[str] = pin.get("flow", [])
    if flow:
        flow_h = 74
        gap = 24
        box_w = (CONTENT_W - gap * (len(flow) - 1)) // len(flow)
        flow_font = _font(fonts, "mono-bold", 17)
        for idx, label in enumerate(flow):
            bx = MARGIN_X + idx * (box_w + gap)
            draw.rectangle([bx, y, bx + box_w, y + flow_h], fill=RAISED, outline=RULE_STRONG, width=2)
            draw.rectangle([bx, y, bx + box_w, y + 5], fill=OXIDE if idx == 0 else SOOT)
            flines = wrap_text(draw, label, flow_font, box_w - 18, max_lines=2)
            lh = 22
            ty = y + 6 + (flow_h - 6 - len(flines) * lh) // 2
            for fl in flines:
                tw = _measure(draw, fl, flow_font)
                draw.text((bx + (box_w - tw) / 2, ty), fl, font=flow_font, fill=INK)
                ty += lh
            if idx < len(flow) - 1:
                ax1 = bx + box_w + 4
                ax2 = bx + box_w + gap - 4
                ay = y + flow_h // 2
                draw.line([(ax1, ay), (ax2, ay)], fill=OXIDE, width=3)
                draw.polygon([(ax2, ay), (ax2 - 8, ay - 6), (ax2 - 8, ay + 6)], fill=OXIDE)
        y += flow_h + 32

    # Technische Eckdaten (Key-Value-Liste)
    sec_font = _font(fonts, "mono-bold", 20)
    draw.text((MARGIN_X, y), "BAUTEILE & AUSLEGUNG", font=sec_font, fill=OXIDE)
    y += 34

    specs: list[list[str]] = pin["specs"]
    k_font = _font(fonts, "mono-bold", 21)
    v_font = _font(fonts, "mono", 21)
    key_col_w = 240
    val_col_w = CONTENT_W - key_col_w - 44

    spec_top = y
    for idx, (key, val) in enumerate(specs):
        row_bg = RAISED if idx % 2 == 0 else PANEL
        v_lines = wrap_text(draw, val, v_font, val_col_w, max_lines=2)
        row_h = max(70, len(v_lines) * 30 + 26)
        draw.rectangle([MARGIN_X, y, MARGIN_X + CONTENT_W, y + row_h], fill=row_bg)
        draw.line([(MARGIN_X, y + row_h), (MARGIN_X + CONTENT_W, y + row_h)], fill=RULE, width=1)
        draw.text((MARGIN_X + 20, y + (row_h - 24) // 2), key, font=k_font, fill=INK)
        vy = y + (row_h - len(v_lines) * 30) // 2
        for vl in v_lines:
            draw.text((MARGIN_X + key_col_w + 20, vy), vl, font=v_font, fill=INK_SOFT)
            vy += 30
        y += row_h
    draw.rectangle([MARGIN_X, spec_top, MARGIN_X + CONTENT_W, y], outline=RULE_STRONG, width=2)
    y += 34

    # Worauf achten (Bullets)
    bullets: list[str] = pin.get("bullets", [])
    if bullets:
        draw.text((MARGIN_X, y), "WORAUF ACHTEN", font=sec_font, fill=OXIDE)
        y += 34
        b_font = _font(fonts, "mono", 21)
        footer_limit = PIN_HEIGHT - FOOTER_H - 26
        for item in bullets:
            blines = wrap_text(draw, item, b_font, CONTENT_W - 34, max_lines=2)
            if y + len(blines) * 30 > footer_limit:
                break
            draw.rectangle([MARGIN_X, y + 9, MARGIN_X + 12, y + 21], fill=OXIDE)
            for bl in blines:
                draw.text((MARGIN_X + 28, y), bl, font=b_font, fill=INK)
                y += 30
            y += 14

    draw_footer(canvas, draw, fonts, domain, pin["ctaLabel"])
    return canvas


def render_calculator(
    pin: dict[str, Any], fonts: dict[str, pathlib.Path], domain: str
) -> Image.Image:
    """Layout 3: Rechner-Highlight-Karte mit 2×2 Kennzahlen-Grid und Beispielrechnung."""
    canvas = Image.new("RGB", (PIN_WIDTH, PIN_HEIGHT), BG)
    draw = ImageDraw.Draw(canvas)

    draw.rectangle([0, 0, PIN_WIDTH, 12], fill=OXIDE)

    y = 62
    y = draw_tracked_eyebrow(canvas, pin["eyebrow"], MARGIN_X, y, fonts["mono-bold"], 22, OXIDE, CONTENT_W, 2.5)
    y += 28

    title_font = _font(fonts, "display", 62)
    y = draw_wrapped(draw, pin["title"], MARGIN_X, y, title_font, INK, CONTENT_W, 72, max_lines=2)
    y += 16

    sub_font = _font(fonts, "mono", 22)
    y = draw_wrapped(draw, pin["subtitle"], MARGIN_X, y, sub_font, INK_SOFT, CONTENT_W, 33, max_lines=3)
    y += 24

    if pin.get("badge"):
        badge_font = _font(fonts, "mono-bold", 19)
        y = draw_badge(draw, pin["badge"], MARGIN_X, y, badge_font, SOOT, CHROME_TEXT)
        y += 32

    # 2×2 Kennzahlen-Karten
    metrics: list[list[str]] = pin.get("metrics", [])
    gap = 20
    card_w = (CONTENT_W - gap) // 2
    card_h = 136
    mk_font = _font(fonts, "mono-bold", 19)
    mv_font = _font(fonts, "display", 30)

    for idx, (label, value) in enumerate(metrics[:4]):
        col = idx % 2
        row = idx // 2
        cx = MARGIN_X + col * (card_w + gap)
        cy = y + row * (card_h + gap)
        draw.rectangle([cx, cy, cx + card_w, cy + card_h], fill=RAISED, outline=RULE_STRONG, width=2)
        draw.rectangle([cx, cy, cx + card_w, cy + 6], fill=OXIDE if idx == 0 else SOOT)
        draw.text((cx + 22, cy + 24), label.upper(), font=mk_font, fill=INK_SOFT)
        v_lines = wrap_text(draw, value, mv_font, card_w - 44, max_lines=2)
        vy = cy + 60
        for vl in v_lines:
            draw.text((cx + 22, vy), vl, font=mv_font, fill=INK)
            vy += 34

    rows_count = (min(len(metrics), 4) + 1) // 2
    y += rows_count * card_h + max(0, rows_count - 1) * gap + 34

    # Dunkler Rechenbeispiel-Block
    ex_title = pin.get("exampleTitle", "BEISPIEL")
    ex_lines: list[str] = pin.get("exampleLines", [])
    if ex_lines:
        et_font = _font(fonts, "mono-bold", 19)
        eb_font = _font(fonts, "mono", 22)
        wrapped_ex: list[str] = []
        for line in ex_lines:
            wrapped_ex.extend(wrap_text(draw, line, eb_font, CONTENT_W - 60, max_lines=2))
        box_h = 28 + 34 + len(wrapped_ex) * 34 + 24
        draw.rectangle([MARGIN_X, y, MARGIN_X + CONTENT_W, y + box_h], fill=SOOT)
        draw.rectangle([MARGIN_X, y, MARGIN_X + 8, y + box_h], fill=OXIDE_LIGHT)
        draw.text((MARGIN_X + 30, y + 24), ex_title, font=et_font, fill=OXIDE_LIGHT)
        ey = y + 60
        for wl in wrapped_ex:
            draw.text((MARGIN_X + 30, ey), wl, font=eb_font, fill=CHROME_TEXT)
            ey += 34
        y += box_h + 34

    # Funktions-Highlights (Bullets)
    bullets: list[str] = pin.get("bullets", [])
    if bullets:
        sec_font = _font(fonts, "mono-bold", 20)
        draw.text((MARGIN_X, y), "WAS DER RECHNER LIEFERT", font=sec_font, fill=OXIDE)
        y += 34
        b_font = _font(fonts, "mono", 22)
        footer_limit = PIN_HEIGHT - FOOTER_H - 26
        for item in bullets:
            blines = wrap_text(draw, item, b_font, CONTENT_W - 36, max_lines=2)
            if y + len(blines) * 32 > footer_limit:
                break
            draw.rectangle([MARGIN_X, y + 9, MARGIN_X + 12, y + 21], fill=OXIDE)
            for bl in blines:
                draw.text((MARGIN_X + 28, y), bl, font=b_font, fill=INK)
                y += 32
            y += 14

    draw_footer(canvas, draw, fonts, domain, pin["ctaLabel"])
    return canvas


RENDERERS = {
    "cheatsheet": render_cheatsheet,
    "blueprint": render_blueprint,
    "calculator": render_calculator,
}


def render_pin_png_bytes(
    pin: dict[str, Any], fonts: dict[str, pathlib.Path], domain: str
) -> bytes:
    """Rendert eine Pin-Karte deterministisch als sRGB-PNG in den Arbeitsspeicher."""
    layout = pin["layout"]
    renderer = RENDERERS.get(layout)
    if renderer is None:
        raise ValueError(f"Unbekanntes Pin-Layout {layout!r} für {pin['id']}")

    _check_glyphs(fonts, _collect_strings(pin) + [domain])
    canvas = renderer(pin, fonts, domain)
    assert canvas.size == (PIN_WIDTH, PIN_HEIGHT), f"Falsche Größe: {canvas.size}"
    assert canvas.mode == "RGB", f"Unerwarteter Farbmodus: {canvas.mode}"

    buf = io.BytesIO()
    canvas.save(buf, format="PNG", optimize=True, icc_profile=SRGB_ICC_PROFILE)
    return buf.getvalue()


def _display_path(path: pathlib.Path) -> str:
    return str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path)


def build_pins(fonts: dict[str, pathlib.Path], *, check: bool = False) -> list[pathlib.Path]:
    """Erzeugt oder prüft (`check=True`) alle 1000×1500 Pinterest-Pin-PNGs in `public/pins/`."""
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    width = manifest.get("width", PIN_WIDTH)
    height = manifest.get("height", PIN_HEIGHT)
    if (width, height) != (PIN_WIDTH, PIN_HEIGHT):
        raise ValueError(f"Unerwartete Pin-Größe im Manifest: {width}×{height} (erwartet {PIN_WIDTH}×{PIN_HEIGHT})")

    domain = manifest.get("domain", "12v-planer.de")
    if not check:
        PINS_DIR.mkdir(parents=True, exist_ok=True)

    outputs: list[pathlib.Path] = []
    errors: list[str] = []

    for pin in manifest["pins"]:
        layout = pin["layout"]
        if layout == "blueprint":
            header = measure_blueprint_header(pin, fonts)
            if header.clearance < BLUEPRINT_MIN_CLEARANCE:
                errors.append(
                    f"{pin['id']}: Blueprint-Header-Abstand zur Trennlinie zu klein "
                    f"({header.clearance} px < {BLUEPRINT_MIN_CLEARANCE} px, "
                    f"content_bottom={header.content_bottom}, divider_top={header.divider_top})"
                )

        png_bytes = render_pin_png_bytes(pin, fonts, domain)
        target = PINS_DIR / pin["filename"]
        label = _display_path(target)

        if check:
            if not target.exists():
                errors.append(f"{label}: Datei fehlt — `npm run design:pins` ausführen")
            else:
                existing = target.read_bytes()
                if existing != png_bytes:
                    errors.append(
                        f"{label}: Inhalt weicht vom Generator ab "
                        f"({len(existing)} B auf Platte vs. {len(png_bytes)} B erwartet) — "
                        "`npm run design:pins` ausführen"
                    )
        else:
            target.write_bytes(png_bytes)
            print(f"{label} — {PIN_WIDTH}×{PIN_HEIGHT} ({layout})")

        outputs.append(target)

    if errors:
        detail = "\n".join(f"  - {msg}" for msg in errors)
        raise SystemExit(f"Pin-Prüfung fehlgeschlagen:\n{detail}")

    if check:
        print(f"OK — {len(outputs)} Pin-PNGs synchron und Blueprint-Header-Abstände >= {BLUEPRINT_MIN_CLEARANCE} px")

    return outputs


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Erzeugt oder prüft 1000×1500 Pinterest-Pin-PNGs aus lib/seo/pins.manifest.json."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Prüft Header-Clearance und bytegenaue Synchronität aller PNGs unter public/pins/ ohne zu schreiben.",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    from buildOgImages import ensure_fonts

    args = _parse_args(sys.argv[1:])
    build_pins(ensure_fonts(), check=args.check)
