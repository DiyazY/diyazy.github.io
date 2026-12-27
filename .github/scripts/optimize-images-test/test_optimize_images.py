"""Tests for .github/scripts/optimize-images.py (needs Pillow).

Run: python3 -m unittest discover -s .github/scripts/optimize-images-test
"""

import importlib.util
import io
import struct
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


def fix_hint(out):
    """The commands `check` tells the author to run, in order."""
    line = next(l for l in out.splitlines() if "fix with:" in l)
    return [part.split()[-1] for part in line.split("fix with:")[1].split(" and ")]


def frames(path):
    """Decoded RGBA bytes of every frame: equal means identical pixels."""
    with Image.open(path) as im:
        out = []
        for i in range(getattr(im, "n_frames", 1)):
            im.seek(i)
            out.append(im.convert("RGBA").tobytes())
        return out


class FixHint(unittest.TestCase):
    def setUp(self):
        self.repo = Repo()
        self.addCleanup(self.repo.tmp.cleanup)

    def test_names_only_jpeg_when_only_jpegs_fail(self):
        Image.new("RGB", (2000, 100)).save(self.repo.path("assets/images/w.jpg"))
        code, out = self.repo.run("check")
        self.assertEqual((code, fix_hint(out)), (1, ["jpeg"]))

    def test_names_only_strip_gps_when_only_png_or_webp_fail(self):
        Image.new("RGB", (10, 10)).save(self.repo.path("assets/images/g.png"), exif=gps_exif())
        Image.new("RGB", (10, 10)).save(self.repo.path("assets/images/g.webp"), exif=gps_exif())
        code, out = self.repo.run("check")
        self.assertEqual((code, fix_hint(out)), (1, ["strip-gps"]))

    def test_names_both_when_both_fail(self):
        Image.new("RGB", (10, 10)).save(self.repo.path("assets/images/g.jpg"), exif=gps_exif())
        Image.new("RGB", (10, 10)).save(self.repo.path("assets/images/g.png"), exif=gps_exif())
        code, out = self.repo.run("check")
        self.assertEqual((code, fix_hint(out)), (1, ["jpeg", "strip-gps"]))


class StripGps(unittest.TestCase):
    def setUp(self):
        self.repo = Repo()
        self.addCleanup(self.repo.tmp.cleanup)
        self.icc = b"\1" * 128

    def run_suggested_fix(self):
        """check fails, run what it suggests, check passes; a second run changes nothing."""
        code, out = self.repo.run("check")
        self.assertEqual(code, 1, out)
        for cmd in fix_hint(out):
            code, out = self.repo.run(cmd)
            self.assertEqual(code, 0, out)
        code, out = self.repo.run("check")
        self.assertEqual(code, 0, out)
        files = {p: p.read_bytes() for p in self.repo.path("assets/images").rglob("*.*")}
        self.assertEqual(self.repo.run("strip-gps")[0], 0)
        self.assertEqual({p: p.read_bytes() for p in files}, files)

    def assert_metadata_kept(self, path, before_frames):
        self.assertEqual(frames(path), before_frames)
        with Image.open(path) as im:
            exif = im.getexif()
            self.assertFalse(exif.get_ifd(oi.GPS_IFD))
            self.assertEqual(exif.get(274), 6)  # still displays rotated
            self.assertEqual(exif.get_ifd(0x8769).get(0x9003), "2026:01:01 00:00:00")
            self.assertEqual(im.info.get("icc_profile"), self.icc)
            self.assertNotIn("xmp", im.info)
            return im.mode

    def exif(self):
        exif = gps_exif()
        exif[0x8769] = {0x9003: "2026:01:01 00:00:00"}  # date taken: not location, kept
        return exif

    def rgba(self):
        im = Image.new("RGBA", (31, 17), (200, 10, 30, 255))
        for x in range(31):
            im.putpixel((x, 3), (x * 8, 255 - x, 7, x * 8))
        return im

    def test_png_loses_gps_and_keeps_pixels_alpha_profile_orientation(self):
        png = self.repo.path("assets/images/posts/p/alpha.png")
        self.rgba().save(png, exif=self.exif(), icc_profile=self.icc,
                         pnginfo=self.xmp_info())
        before = frames(png)
        self.run_suggested_fix()
        self.assertEqual(self.assert_metadata_kept(png, before), "RGBA")

    def xmp_info(self):
        from PIL import PngImagePlugin
        info = PngImagePlugin.PngInfo()
        info.add_itxt("XML:com.adobe.xmp", "<x:xmpmeta><exif:GPSLatitude>60</exif:GPSLatitude></x:xmpmeta>")
        return info

    def test_lossy_webp_is_not_re_encoded(self):
        webp = self.repo.path("assets/images/posts/p/photo.webp")
        self.rgba().save(webp, quality=40, exif=self.exif(), icc_profile=self.icc,
                         xmp=b"<x:xmpmeta>GPS</x:xmpmeta>")
        before = frames(webp)
        self.run_suggested_fix()
        self.assertEqual(self.assert_metadata_kept(webp, before), "RGBA")
        data = webp.read_bytes()
        self.assertEqual(int.from_bytes(data[4:8], "little"), len(data) - 8)
        self.assertEqual(data[20] & 0x0C, 0x08)  # VP8X: EXIF still there, XMP gone
        self.assertNotIn(b"XMP ", data)  # the chunk itself, not just its flag

    def test_animated_webp_keeps_every_frame(self):
        webp = self.repo.path("assets/images/anim.webp")
        a, b = self.rgba(), Image.new("RGBA", (31, 17), (0, 0, 255, 128))
        a.save(webp, save_all=True, append_images=[b], duration=100, loop=0,
               lossless=True, exif=self.exif(), icc_profile=self.icc)
        before = frames(webp)
        self.assertEqual(len(before), 2)
        self.run_suggested_fix()
        self.assert_metadata_kept(webp, before)
        with Image.open(webp) as im:
            self.assertTrue(im.is_animated)

    def test_exif_with_only_gps_is_dropped_whole(self):
        exif = Image.Exif()
        exif[oi.GPS_IFD] = {1: "N"}
        png = self.repo.path("assets/images/only.png")
        webp = self.repo.path("assets/images/only.webp")
        Image.new("RGB", (5, 5), "red").save(png, exif=exif)
        Image.new("RGB", (5, 5), "red").save(webp, exif=exif, lossless=True)
        self.run_suggested_fix()
        for path in (png, webp):
            with Image.open(path) as im:
                im.load()
                self.assertNotIn("exif", im.info)
        self.assertEqual(webp.read_bytes()[20] & 0x08, 0)  # VP8X EXIF flag cleared

    def test_passing_files_are_byte_identical(self):
        ok_png = self.repo.path("assets/images/ok.png")
        ok_webp = self.repo.path("assets/images/ok.webp")
        exif = Image.Exif()
        exif[274] = 6
        Image.new("RGB", (5, 5)).save(ok_png, exif=exif)
        Image.new("RGB", (5, 5)).save(ok_webp, exif=exif, xmp=b"<x/>")
        Image.new("RGB", (5, 5)).save(self.repo.path("assets/images/bad.png"), exif=gps_exif())
        before = ok_png.read_bytes(), ok_webp.read_bytes()
        self.run_suggested_fix()
        self.assertEqual((ok_png.read_bytes(), ok_webp.read_bytes()), before)

    def test_gps_outside_exif_chunk_is_reported_not_hidden(self):
        # ImageMagick's legacy "Raw profile type exif" text chunk: Pillow reads it,
        # strip-gps does not rewrite it, so the file must be named, not left silently.
        from PIL import PngImagePlugin
        raw = gps_exif().tobytes()
        info = PngImagePlugin.PngInfo()
        info.add_text("Raw profile type exif", "\nexif\n%8d\n%s\n" % (len(raw), raw.hex()))
        png = self.repo.path("assets/images/legacy.png")
        Image.new("RGB", (5, 5)).save(png, pnginfo=info)
        self.assertEqual(self.repo.run("check")[0], 1)
        before = png.read_bytes()
        code, out = self.repo.run("strip-gps")
        self.assertEqual(code, 1, out)
        self.assertIn("skipped: assets/images/legacy.png", out)
        self.assertEqual(png.read_bytes(), before)

    def test_damaged_exif_is_skipped_and_the_rest_still_fixed(self):
        # XResolution stored as text: Pillow reads it but can't write it back (TypeError)
        tiff = struct.pack("<2sHIH", b"II", 42, 8, 2)
        tiff += struct.pack("<HHI4s", 282, 2, 2, b"a\0")
        tiff += struct.pack("<HHII", oi.GPS_IFD, 4, 1, 38) + struct.pack("<I", 0)
        tiff += struct.pack("<HHHI4sI", 1, 1, 2, 2, b"N\0", 0)
        bad = self.repo.path("assets/images/a-bad.png")
        good = self.repo.path("assets/images/b-good.png")
        Image.new("RGB", (5, 5)).save(bad, exif=tiff)
        Image.new("RGB", (5, 5)).save(good, exif=gps_exif())
        before = bad.read_bytes()
        code, out = self.repo.run("strip-gps")
        self.assertEqual(code, 1, out)
        self.assertIn("skipped: assets/images/a-bad.png: damaged EXIF", out)
        self.assertIn("b-good.png: GPS removed", out)
        self.assertEqual(bad.read_bytes(), before)
        with Image.open(good) as im:
            self.assertFalse(oi.has_gps(im))

    def test_failed_write_leaves_the_image_whole(self):
        png = self.repo.path("assets/images/g.png")
        Image.new("RGB", (5, 5)).save(png, exif=gps_exif())
        before = png.read_bytes()

        def disk_full(path, data):
            with open(path, "wb") as f:
                f.write(data[:10])
            raise OSError("No space left on device")

        with mock.patch.object(Path, "write_bytes", disk_full):
            code, out = self.repo.run("strip-gps")
        self.assertEqual(code, 1, out)
        self.assertIn("skipped: assets/images/g.png: No space left", out)
        self.assertEqual(png.read_bytes(), before)
        self.assertEqual([p.name for p in png.parent.glob("g.png*")], ["g.png"])

    def test_odd_sized_chunks_and_data_after_the_image_survive(self):
        icc = b"\1" * 127  # odd: WebP pads it, the size field doesn't count the pad
        for name in ("t.png", "t.webp"):
            for tail in (b"xyz", b"tail longer than a chunk header"):
                with self.subTest(name=name, tail=tail):
                    path = self.repo.path("assets/images/" + name)
                    self.rgba().save(path, exif=gps_exif(), icc_profile=icc, lossless=True)
                    path.write_bytes(path.read_bytes() + tail)
                    before = frames(path)
                    code, out = self.repo.run("strip-gps")
                    self.assertEqual(code, 0, out)
                    self.assertTrue(path.read_bytes().endswith(tail))
                    self.assertEqual(frames(path), before)
                    with Image.open(path) as im:
                        self.assertFalse(oi.has_gps(im))
                        self.assertEqual(im.info.get("icc_profile"), icc)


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
