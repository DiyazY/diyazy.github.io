"""Tests for .github/scripts/optimize-images.py (needs Pillow).

Run: python3 -m unittest discover -s .github/scripts/optimize-images-test
"""

import importlib.util
import io
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest import mock

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "optimize-images.py"
spec = importlib.util.spec_from_file_location("optimize_images", SCRIPT)
oi = importlib.util.module_from_spec(spec)
spec.loader.exec_module(oi)


def gps_exif():
    exif = Image.Exif()
    exif[274] = 6  # orientation: rotate 90 cw to display
    exif[oi.GPS_IFD] = {1: "N", 2: (60.0, 10.0, 0.0)}
    return exif


class Repo:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "assets/images/posts/p").mkdir(parents=True)
        (self.root / "_posts").mkdir()

    def path(self, rel):
        return self.root / rel

    def run(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = oi.main(list(argv), root=self.root)
        return code, out.getvalue() + err.getvalue()


class CheckAndJpeg(unittest.TestCase):
    def setUp(self):
        self.repo = Repo()
        self.addCleanup(self.repo.tmp.cleanup)

    def test_clean_images_pass(self):
        Image.new("RGB", (800, 600), "red").save(self.repo.path("assets/images/a.jpg"))
        Image.new("RGBA", (100, 100)).save(self.repo.path("assets/images/b.png"))
        code, out = self.repo.run("check")
        self.assertEqual(code, 0, out)

    def test_big_phone_photo_with_gps_fails_check_then_is_fixed(self):
        photo = self.repo.path("assets/images/posts/p/phone.jpeg")
        Image.new("RGB", (4032, 3024), "blue").save(photo, exif=gps_exif(), quality=95)
        code, out = self.repo.run("check")
        self.assertEqual(code, 1)
        self.assertIn("3024 px wide, over 1600 px", out)
        self.assertIn("GPS", out)

        code, out = self.repo.run("jpeg")
        self.assertEqual(code, 0, out)
        with Image.open(photo) as im:
            # rotated per EXIF (landscape stored, portrait shown), width capped
            self.assertEqual(im.size, (1600, 2133))
            self.assertFalse(im.getexif().get_ifd(oi.GPS_IFD))
            self.assertNotIn(274, im.getexif())
        self.assertEqual(self.repo.run("check")[0], 0)

    def test_tall_image_keeps_its_height(self):
        tall = self.repo.path("assets/images/tall.jpg")
        Image.new("RGB", (1024, 2589), "white").save(tall)
        self.assertEqual(self.repo.run("check")[0], 0)
        self.repo.run("jpeg")
        with Image.open(tall) as im:
            self.assertEqual(im.size, (1024, 2589))

    def test_rotated_photo_is_judged_by_its_shown_width(self):
        # stored 2000x1200 but shown portrait (1200 wide): within the cap
        photo = self.repo.path("assets/images/r.jpg")
        exif = Image.Exif()
        exif[274] = 6
        Image.new("RGB", (2000, 1200)).save(photo, exif=exif)
        self.assertEqual(self.repo.run("check")[0], 0)

    def test_small_photo_with_gps_is_stripped_but_keeps_its_size(self):
        photo = self.repo.path("assets/images/small.jpg")
        Image.new("RGB", (640, 480), "green").save(photo, exif=gps_exif())
        self.repo.run("jpeg")
        with Image.open(photo) as im:
            self.assertEqual(im.size, (480, 640))
            self.assertFalse(im.getexif().get_ifd(oi.GPS_IFD))

    def test_jpeg_that_passes_is_not_rewritten(self):
        photo = self.repo.path("assets/images/ok.jpg")
        Image.new("RGB", (1600, 900), "white").save(photo, quality=95)
        before = photo.read_bytes()
        self.repo.run("jpeg")
        self.assertEqual(photo.read_bytes(), before)

    def test_colour_profile_is_kept(self):
        photo = self.repo.path("assets/images/icc.jpg")
        icc = b"\0" * 128  # opaque blob: Pillow copies it through untouched
        Image.new("RGB", (3000, 2000), "white").save(photo, exif=gps_exif(), icc_profile=icc)
        self.repo.run("jpeg")
        with Image.open(photo) as im:
            self.assertEqual(im.info.get("icc_profile"), icc)

    def test_png_with_gps_fails_check(self):
        exif = Image.Exif()
        exif[oi.GPS_IFD] = {1: "N"}
        Image.new("RGB", (10, 10)).save(self.repo.path("assets/images/g.png"), exif=exif)
        code, out = self.repo.run("check")
        self.assertEqual(code, 1)
        self.assertIn("g.png: carries GPS", out)


class PngToJpeg(unittest.TestCase):
    def setUp(self):
        self.repo = Repo()
        self.addCleanup(self.repo.tmp.cleanup)

    def test_opaque_png_becomes_jpeg_and_references_follow(self):
        png = self.repo.path("assets/images/posts/p/img-01.png")
        Image.new("RGBA", (1024, 1024), (10, 200, 30, 255)).save(png)
        post = self.repo.path("_posts/2025-01-01-p.md")
        post.write_text(
            "---\nbackground: /assets/images/posts/p/img-01.png\n---\n"
            "![x](/assets/images/posts/p/img-01.png)\n![y](/assets/images/posts/p/img-010.png)\n"
        )
        site_copy = self.repo.path("_site/x.html")
        site_copy.parent.mkdir()
        site_copy.write_text("/assets/images/posts/p/img-01.png")

        code, out = self.repo.run("png-to-jpeg", str(png))
        self.assertEqual(code, 0, out)
        self.assertFalse(png.exists())
        jpg = png.with_suffix(".jpg")
        with Image.open(jpg) as im:
            self.assertEqual((im.format, im.size), ("JPEG", (1024, 1024)))
        text = post.read_text()
        self.assertEqual(text.count("/assets/images/posts/p/img-01.jpg"), 2)
        self.assertIn("img-010.png", text)  # a longer name is not touched
        self.assertIn("img-01.png", site_copy.read_text())  # generated output skipped

    def test_png_with_transparency_is_refused_and_left_alone(self):
        png = self.repo.path("assets/images/posts/p/logo.png")
        im = Image.new("RGBA", (50, 50), (0, 0, 0, 255))
        im.putpixel((0, 0), (0, 0, 0, 0))
        im.save(png)
        post = self.repo.path("_posts/a.md")
        post.write_text("/assets/images/posts/p/logo.png")
        code, out = self.repo.run("png-to-jpeg", str(png))
        self.assertEqual(code, 1)
        self.assertIn("transparent", out)
        self.assertTrue(png.exists())
        self.assertFalse(png.with_suffix(".jpg").exists())
        self.assertIn("logo.png", post.read_text())

    def test_colour_key_transparency_is_refused(self):
        # RGB/L PNGs mark one colour transparent with a tRNS chunk, not an alpha band
        for mode, key in (("RGB", (255, 255, 255)), ("L", 255)):
            with self.subTest(mode=mode):
                png = self.repo.path(f"assets/images/posts/p/key-{mode}.png")
                im = Image.new(mode, (20, 20), key)
                im.putpixel((0, 0), 0 if mode == "L" else (0, 0, 0))
                im.save(png, transparency=key)
                code, out = self.repo.run("png-to-jpeg", str(png))
                self.assertEqual(code, 1, out)
                self.assertIn("transparent", out)
                self.assertTrue(png.exists())
                self.assertFalse(png.with_suffix(".jpg").exists())

    def test_failed_jpeg_write_leaves_references_and_png_alone(self):
        png = self.repo.path("assets/images/posts/p/img-03.png")
        Image.new("RGB", (20, 20)).save(png)
        post = self.repo.path("_posts/b.md")
        post.write_text("![x](/assets/images/posts/p/img-03.png)")
        real_write = Path.write_bytes

        def failing_write(self, data):
            if self.suffix == ".jpg":
                raise OSError("disk full")
            return real_write(self, data)

        with mock.patch.object(Path, "write_bytes", failing_write):
            code, out = self.repo.run("png-to-jpeg", str(png))
        self.assertEqual(code, 1, out)
        self.assertIn("disk full", out)
        self.assertIn("img-03.png", post.read_text())
        self.assertTrue(png.exists())
        self.assertFalse(png.with_suffix(".jpg").exists())

    def test_existing_jpeg_is_never_overwritten(self):
        png = self.repo.path("assets/images/posts/p/img-02.png")
        Image.new("RGB", (20, 20)).save(png)
        png.with_suffix(".jpg").write_bytes(b"keep")
        code, out = self.repo.run("png-to-jpeg", str(png))
        self.assertEqual(code, 1)
        self.assertEqual(png.with_suffix(".jpg").read_bytes(), b"keep")
        self.assertTrue(png.exists())


if __name__ == "__main__":
    unittest.main()
