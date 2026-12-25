#!/usr/bin/env python3
"""Keep the site's images small and free of location data.

Images in assets/images/ ship to every reader as they are: Jekyll copies them
unchanged. Phone photos arrive at 4032x3024 with GPS coordinates in their EXIF,
and AI illustrations arrive as 1-2 MB PNGs, while posts show them at most
800 px wide (assets/css/post.css).

Commands (run from anywhere; needs Pillow:
`pip install -r .github/scripts/optimize-images-test/requirements.txt`):

  optimize-images.py check
      Exit 1 if any JPEG in assets/images/ is wider than MAX_WIDTH px,
      or any JPEG/PNG/WebP there carries GPS EXIF. Changes nothing.

  optimize-images.py jpeg
      Fix what `check` reports for JPEGs: apply the EXIF rotation, scale the
      width down to MAX_WIDTH, drop EXIF (keeps the colour profile) and
      re-save at JPEG_QUALITY. JPEGs that pass `check` are left untouched.

  optimize-images.py png-to-jpeg FILE.png [...]
      Convert opaque PNGs (photos, illustrations) to JPEG next to them, delete
      the PNG and rewrite every reference to it in the repo's sources. Name the
      files yourself: screenshots of code or UI stay PNG, because JPEG blurs
      small text. A PNG with any transparent pixel is refused.
"""

from __future__ import annotations

import argparse
import io
import os
import sys
from pathlib import Path

from PIL import Image, ImageOps

MAX_WIDTH = 1600  # 2x the 800 px post column; tall images keep their height
JPEG_QUALITY = 82
PNG_TO_JPEG_QUALITY = 85  # illustrations with lettering: a little higher
GPS_IFD = 0x8825
ROTATED = {5, 6, 7, 8}  # EXIF orientations that swap width and height
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
JPEG_SUFFIXES = {".jpg", ".jpeg"}
# Where image paths are written; generated output and tooling are skipped.
SOURCE_SUFFIXES = {".md", ".html", ".yml", ".yaml", ".json", ".xml", ".css", ".js", ".txt"}
SKIP_DIRS = {".git", "_site", "node_modules", ".claude", ".jekyll-cache", ".sass-cache", "vendor"}

REPO = Path(__file__).resolve().parents[2]


def has_gps(im: Image.Image) -> bool:
    if im.format == "PNG":
        im.load()  # a PNG's eXIf chunk may follow the pixel data
    exif = im.getexif()
    return bool(exif) and bool(exif.get_ifd(GPS_IFD))


def jpeg_problems(path: Path) -> list[str]:
    with Image.open(path) as im:
        problems = []
        width = im.height if im.getexif().get(274) in ROTATED else im.width
        if width > MAX_WIDTH:
            problems.append(f"{width} px wide, over {MAX_WIDTH} px")
        if has_gps(im):
            problems.append("carries GPS location")
        return problems


def image_files(root: Path) -> list[Path]:
    images = root / "assets" / "images"
    return sorted(p for p in images.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_SUFFIXES)


def check(root: Path) -> list[str]:
    report = []
    for path in image_files(root):
        rel = path.relative_to(root)
        if path.suffix.lower() in JPEG_SUFFIXES:
            problems = jpeg_problems(path)
        else:
            with Image.open(path) as im:
                problems = ["carries GPS location"] if has_gps(im) else []
        report += [f"{rel}: {p}" for p in problems]
    return report


def shrink(im: Image.Image) -> Image.Image:
    """Scale down to MAX_WIDTH wide, keeping the aspect ratio; never scales up."""
    if im.width <= MAX_WIDTH:
        return im
    height = round(im.height * MAX_WIDTH / im.width)
    return im.resize((MAX_WIDTH, height), Image.Resampling.LANCZOS)


def save_jpeg(im: Image.Image, quality: int) -> bytes:
    """JPEG bytes without EXIF; the colour profile is kept so colours don't shift."""
    out = io.BytesIO()
    kwargs = {"quality": quality, "progressive": True, "optimize": True}
    if im.info.get("icc_profile"):
        kwargs["icc_profile"] = im.info["icc_profile"]
    im.save(out, "JPEG", **kwargs)
    return out.getvalue()


def fix_jpeg(path: Path) -> tuple[int, int] | None:
    """Re-save one JPEG if it fails `check`; returns (old, new) bytes or None."""
    if not jpeg_problems(path):
        return None
    with Image.open(path) as src:
        icc = src.info.get("icc_profile")
        im = ImageOps.exif_transpose(src)  # rotation lives in EXIF, which is dropped
        im = shrink(im.convert("RGB"))
        if icc:
            im.info["icc_profile"] = icc
        data = save_jpeg(im, JPEG_QUALITY)
    old = path.stat().st_size
    path.write_bytes(data)
    return old, len(data)


def is_opaque(im: Image.Image) -> bool:
    if "A" in im.getbands():
        return im.getchannel("A").getextrema()[0] == 255
    if "transparency" in im.info:  # tRNS: a palette entry, or one colour in RGB/L mode
        return is_opaque(im.convert("RGBA"))
    return True


def source_files(root: Path):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if Path(name).suffix.lower() in SOURCE_SUFFIXES:
                yield Path(dirpath) / name


def png_to_jpeg(root: Path, png: Path) -> tuple[Path, int, int, list[Path]]:
    """Convert one PNG; returns (jpeg path, old bytes, new bytes, files rewritten)."""
    png = png.resolve()
    if png.suffix.lower() != ".png":
        raise ValueError(f"{png} is not a PNG")
    jpg = png.with_suffix(".jpg")
    if jpg.exists():
        raise ValueError(f"{jpg.relative_to(root)} already exists")
    with Image.open(png) as im:
        if not is_opaque(im):
            raise ValueError(f"{png.relative_to(root)} has transparent pixels; keep it a PNG")
        icc = im.info.get("icc_profile")
        rgb = im.convert("RGB")
        rgb = shrink(rgb)
        if icc:
            rgb.info["icc_profile"] = icc
        data = save_jpeg(rgb, PNG_TO_JPEG_QUALITY)

    # Order matters: write the JPEG, then point references at it, and delete the
    # PNG last, so a failure part-way never leaves a page linking a missing file.
    old = png.stat().st_size
    try:
        jpg.write_bytes(data)
    except OSError:
        jpg.unlink(missing_ok=True)
        raise

    old_ref = "/" + png.relative_to(root).as_posix()
    new_ref = "/" + jpg.relative_to(root).as_posix()
    rewritten = []
    for src in source_files(root):
        text = src.read_text(encoding="utf-8", errors="surrogateescape")
        if old_ref in text:
            src.write_text(text.replace(old_ref, new_ref), encoding="utf-8", errors="surrogateescape")
            rewritten.append(src)

    png.unlink()
    return jpg, old, len(data), rewritten


def main(argv: list[str] | None = None, root: Path = REPO) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check")
    sub.add_parser("jpeg")
    conv = sub.add_parser("png-to-jpeg")
    conv.add_argument("files", nargs="+", type=Path)
    args = parser.parse_args(argv)
    root = root.resolve()  # input paths are resolved too; /var vs /private/var on macOS

    if args.command == "check":
        report = check(root)
        for line in report:
            print(line)
        if report:
            print(f"{len(report)} problem(s); fix with: {Path(__file__).name} jpeg", file=sys.stderr)
            return 1
        print("images OK")
        return 0

    if args.command == "jpeg":
        total_old = total_new = 0
        for path in image_files(root):
            if path.suffix.lower() in JPEG_SUFFIXES:
                result = fix_jpeg(path)
                if result:
                    total_old += result[0]
                    total_new += result[1]
                    print(f"{path.relative_to(root)}: {result[0] // 1000} KB -> {result[1] // 1000} KB")
        print(f"JPEGs: {total_old // 1000} KB -> {total_new // 1000} KB")
        return 0

    total_old = total_new = 0
    status = 0
    for f in args.files:
        try:
            jpg, old, new, rewritten = png_to_jpeg(root, f if f.is_absolute() else Path.cwd() / f)
        except ValueError as e:
            print(f"skipped: {e}", file=sys.stderr)
            status = 1
            continue
        except OSError as e:  # missing, unreadable or corrupt file; failed write
            print(f"skipped: {f}: {e}", file=sys.stderr)
            status = 1
            continue
        total_old += old
        total_new += new
        refs = ", ".join(str(p.relative_to(root)) for p in rewritten) or "no references found"
        print(f"{jpg.relative_to(root)}: {old // 1000} KB -> {new // 1000} KB ({refs})")
    print(f"PNG -> JPEG: {total_old // 1000} KB -> {total_new // 1000} KB")
    return status


if __name__ == "__main__":
    sys.exit(main())
