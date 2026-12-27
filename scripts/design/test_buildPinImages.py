"""Regressionstests für dynamische Blueprint-Header und `--check` in buildPinImages.py."""

from __future__ import annotations

import copy
import json
import pathlib
import shutil
import sys
import tempfile
import unittest
from unittest import mock

from PIL import Image, ImageDraw

DESIGN_DIR = pathlib.Path(__file__).resolve().parent
if str(DESIGN_DIR) not in sys.path:
    sys.path.insert(0, str(DESIGN_DIR))

import buildOgImages  # noqa: E402
import buildPinImages  # noqa: E402


class BuildPinImagesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.fonts = buildOgImages.ensure_fonts()
        cls.manifest = json.loads(buildPinImages.MANIFEST_PATH.read_text(encoding="utf-8"))
        cls.pins_by_id = {pin["id"]: pin for pin in cls.manifest["pins"]}

    def test_single_line_blueprint_keeps_376px_header(self) -> None:
        pin = self.pins_by_id["blueprint-minimalist"]
        header = buildPinImages.measure_blueprint_header(pin, self.fonts)
        self.assertEqual(len(header.title_lines), 1)
        self.assertEqual(header.header_h, buildPinImages.BLUEPRINT_HEADER_MIN_H)
        self.assertEqual(header.divider_top, 372)
        self.assertGreaterEqual(header.clearance, buildPinImages.BLUEPRINT_MIN_CLEARANCE)

    def test_two_line_blueprints_expand_header_with_clearance_and_keep_all_bullets(self) -> None:
        for pin_id in ("blueprint-nvs-230v", "blueprint-powerstation-hybrid"):
            with self.subTest(pin_id=pin_id):
                pin = self.pins_by_id[pin_id]
                header = buildPinImages.measure_blueprint_header(pin, self.fonts)
                self.assertEqual(len(header.title_lines), 2)
                self.assertGreater(header.header_h, buildPinImages.BLUEPRINT_HEADER_MIN_H)
                self.assertGreaterEqual(header.clearance, buildPinImages.BLUEPRINT_MIN_CLEARANCE)

                # Prüfen, dass alle Bullets oberhalb von footer_limit passen (keine stille Kürzung)
                draw = ImageDraw.Draw(Image.new("RGB", (buildPinImages.PIN_WIDTH, buildPinImages.PIN_HEIGHT)))
                y = header.header_h + 34
                if pin.get("flow"):
                    y += 74 + 32
                y += 34  # BAUTEILE & AUSLEGUNG
                v_font = buildPinImages._font(self.fonts, "mono", 21)
                val_col_w = buildPinImages.CONTENT_W - 240 - 44
                for _, val in pin["specs"]:
                    v_lines = buildPinImages.wrap_text(draw, val, v_font, val_col_w, max_lines=2)
                    y += max(70, len(v_lines) * 30 + 26)
                y += 34 + 34  # Abstand + WORAUF ACHTEN
                b_font = buildPinImages._font(self.fonts, "mono", 21)
                footer_limit = buildPinImages.PIN_HEIGHT - buildPinImages.FOOTER_H - 26
                for item in pin.get("bullets", []):
                    blines = buildPinImages.wrap_text(draw, item, b_font, buildPinImages.CONTENT_W - 34, max_lines=2)
                    self.assertLessEqual(
                        y + len(blines) * 30,
                        footer_limit,
                        f"Bullet in {pin_id} würde am Footer abgeschnitten: {item!r}",
                    )
                    y += len(blines) * 30 + 14

    def test_blueprint_without_badge_measures_from_subtitle_bottom(self) -> None:
        pin = copy.deepcopy(self.pins_by_id["blueprint-nvs-230v"])
        pin.pop("badge", None)
        header = buildPinImages.measure_blueprint_header(pin, self.fonts)
        self.assertIsNone(header.badge_y)
        self.assertIsNone(header.badge_font)
        expected_sub_bottom = header.subtitle_y + len(header.sub_lines) * 32
        self.assertEqual(header.content_bottom, expected_sub_bottom)
        self.assertGreaterEqual(header.clearance, buildPinImages.BLUEPRINT_MIN_CLEARANCE)

        # Render muss ohne Badge sauber durchlaufen
        canvas = buildPinImages.render_blueprint(pin, self.fonts, "12v-planer.de")
        self.assertEqual(canvas.size, (buildPinImages.PIN_WIDTH, buildPinImages.PIN_HEIGHT))

    def test_check_mode_passes_for_committed_pins(self) -> None:
        outputs = buildPinImages.build_pins(self.fonts, check=True)
        self.assertEqual(len(outputs), len(self.manifest["pins"]))

    def test_check_mode_fails_on_stale_png_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_pins = pathlib.Path(tmp) / "pins"
            shutil.copytree(buildPinImages.PINS_DIR, tmp_pins)
            target = tmp_pins / "blueprint-nvs-230v.png"
            target.write_bytes(target.read_bytes() + b"\x00")

            with mock.patch.object(buildPinImages, "PINS_DIR", tmp_pins):
                with self.assertRaises(SystemExit) as ctx:
                    buildPinImages.build_pins(self.fonts, check=True)
            self.assertIn("blueprint-nvs-230v.png", str(ctx.exception))

    def test_check_mode_fails_when_clearance_below_minimum(self) -> None:
        real_measure = buildPinImages.measure_blueprint_header

        def tight_measure(
            pin: dict, fonts: dict[str, pathlib.Path], draw: ImageDraw.ImageDraw | None = None
        ) -> buildPinImages.BlueprintHeaderLayout:
            layout = real_measure(pin, fonts, draw)
            if pin["id"] == "blueprint-nvs-230v":
                return buildPinImages.BlueprintHeaderLayout(
                    eyebrow_y=layout.eyebrow_y,
                    eyebrow_layer=layout.eyebrow_layer,
                    title_y=layout.title_y,
                    title_font=layout.title_font,
                    title_lines=layout.title_lines,
                    subtitle_y=layout.subtitle_y,
                    sub_font=layout.sub_font,
                    sub_lines=layout.sub_lines,
                    badge_y=layout.badge_y,
                    badge_font=layout.badge_font,
                    content_bottom=layout.content_bottom,
                    header_h=layout.header_h,
                    divider_top=layout.divider_top,
                    clearance=buildPinImages.BLUEPRINT_MIN_CLEARANCE - 1,
                )
            return layout

        with mock.patch.object(buildPinImages, "measure_blueprint_header", side_effect=tight_measure):
            with self.assertRaises(SystemExit) as ctx:
                buildPinImages.build_pins(self.fonts, check=True)
        self.assertIn("blueprint-nvs-230v", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
