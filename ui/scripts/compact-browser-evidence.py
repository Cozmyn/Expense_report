#!/usr/bin/env python3
"""Compact completed Playwright PNG evidence; never runs or changes a test."""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

try:
    from PIL import Image, ImageChops
except ImportError:
    Image = ImageChops = None

REPORTS = {"visual-results.json", "stage3-hubs-results.json",
           "stage4-visual-results.json", "stage5-visual-results.json"}
MAGICK = shutil.which("magick") or shutil.which("convert")
PNG = b"\x89PNG\r\n\x1a\n"

def sha(data):
    return hashlib.sha256(data).hexdigest()

def dimensions(data):
    if data[:8] != PNG or data[12:16] != b"IHDR":
        raise ValueError("Not a PNG")
    return list(struct.unpack(">II", data[16:24]))

def magick(args):
    if not MAGICK:
        raise RuntimeError("ImageMagick unavailable")
    return subprocess.run([MAGICK, "-limit", "thread", "1", *args],
                          check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, timeout=90).stdout

def rgba(path):
    if Image is not None:
        with Image.open(path) as im:
            return im.convert("RGBA").tobytes()
    return magick([str(path), "-alpha", "on", "-depth", "8", "rgba:-"])

def encode_webp(source, target):
    if Image is not None:
        with Image.open(source) as im:
            original = im.convert("RGBA")
            original.save(target, format="WEBP", lossless=True, method=1, exact=True)
            return original.tobytes()
    return magick([str(source), "-alpha", "on", "-depth", "8", "-write", "rgba:-",
                   "-define", "webp:lossless=true", "-define", "webp:method=1",
                   "-define", "webp:exact=true", str(target)])

def compact_one(source, digest, blobs, png_only=False):
    original = source.read_bytes()
    if sha(original) != digest:
        raise ValueError(f"PNG changed during packaging: {source}")
    size = dimensions(original)
    if png_only:
        # Fast path: exact original PNG bytes, no external process or decode.
        # Every unique original is still checked against SHA-256 and indexed.
        destination = blobs / (digest + ".png")
        destination.write_bytes(original)
        return {"pngSha256": digest, "pngBytes": len(original), "size": size,
                "rgbaSha256": None, "blob": destination.name, "blobSha256": digest,
                "blobBytes": len(original), "fallback": "fast exact PNG deduplication"}
    data, extension, pixel_hash, fallback = original, "png", None, None
    with tempfile.TemporaryDirectory() as temp:
        target = Path(temp) / "image.webp"
        try:
            if max(size) > 16383:
                raise ValueError("WebP dimension limit")
            raw = encode_webp(source, target)
            if len(raw) != size[0] * size[1] * 4 or rgba(target) != raw:
                raise ValueError("Lossless RGBA verification failed")
            pixel_hash = sha(raw)
            webp = target.read_bytes()
            if len(webp) < len(original):
                data, extension = webp, "webp"
            else:
                fallback = "original smaller"
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            fallback = str(error).splitlines()[0][:200]
    blob_hash = sha(data)
    name = f"{blob_hash}.{extension}"
    destination = blobs / name
    # Workers can converge on the same pixel-identical WebP. Publish atomically.
    with tempfile.NamedTemporaryFile(dir=blobs, delete=False) as handle:
        handle.write(data)
        temporary = handle.name
    os.replace(temporary, destination)
    if sha(destination.read_bytes()) != blob_hash:
        raise ValueError(f"Stored blob verification failed: {name}")
    return {"pngSha256": digest, "pngBytes": len(original), "size": size,
            "rgbaSha256": pixel_hash, "blob": name, "blobSha256": blob_hash,
            "blobBytes": len(data), "fallback": fallback}

def comparison_rows(root, files):
    rows = []
    for report in sorted(root.rglob("*results.json")):
        if report.name not in REPORTS:
            continue
        document = json.loads(report.read_text(encoding="utf-8"))
        for case in document["results"]:
            row = {"report": report.relative_to(root).as_posix(), "key": case["key"],
                   "changed": case["changed"], "ratio": case["ratio"]}
            for side in ("before", "after"):
                path = report.parent / case.get(side + "Png", case["key"] + "-" + side + ".png")
                key = path.relative_to(root).as_posix()
                entry = files[key]
                if (entry["pngSha256"] != case[side + "Sha256"] or
                        entry["size"] != case[side]):
                    raise ValueError(f"Original comparison evidence mismatch: {key}")
                row[side] = key
            rows.append(row)
    return rows

def gallery(index):
    esc = lambda s: html.escape(str(s), quote=True)
    files = index["files"]
    def image(key):
        entry = files[key]
        return (f'<a href="blobs/{esc(entry["blob"])}"><img loading="lazy" '
                f'alt="{esc(key)}" src="blobs/{esc(entry["blob"])}"></a>')
    out = ['<!doctype html><meta charset="utf-8"><title>Decont visual evidence</title>',
           '<style>body{font:15px system-ui;margin:24px}details{border-bottom:1px solid #bbb;padding:8px}summary{cursor:pointer}main{display:grid;grid-template-columns:1fr 1fr;gap:12px}img{max-width:100%;height:auto}input{width:min(90%,40rem);padding:8px}small{overflow-wrap:anywhere}</style>',
           '<h1>Decont — full-resolution lossless visual evidence</h1>',
           '<p>All comparisons ran against original PNGs. Open each image for full resolution. Original PNG SHA-256 and RGBA SHA-256 are in index.json; WebP files preserve pixels, not PNG encoding.</p>',
           '<label>Filter by case, theme, language or stage <input id="filter"></label>',
           '<p><label><input id="changed" type="checkbox" style="width:auto"> Changed comparisons only</label></p>']
    paired = set()
    for row in index["comparisons"]:
        a, b = row["before"], row["after"]
        paired.update((a, b))
        title = f'{row["key"]} · {row["changed"]} changed pixels · {row["report"]}'
        out.append(f'<details data-changed="{int(row["changed"] != 0)}"><summary>{esc(title)}</summary>'
                   f'<main><section><h3>Before</h3>{image(a)}</section>'
                   f'<section><h3>After</h3>{image(b)}</section></main></details>')
    for key in sorted(set(files) - paired):
        out.append(f'<details data-changed="0"><summary>{esc(key)}</summary>{image(key)}</details>')
    out.append('''<script>const f=document.querySelector('#filter'),c=document.querySelector('#changed');
function update(){for(const d of document.querySelectorAll('details'))d.hidden=!d.querySelector('summary').textContent.toLowerCase().includes(f.value.toLowerCase())||(c.checked&&d.dataset.changed!=='1')}
f.oninput=c.onchange=update;</script>''')
    return "\n".join(out)

def verify(root, restore=False):
    evidence = root / "evidence"
    index = json.loads((evidence / "index.json").read_text(encoding="utf-8"))
    if index["format"] != 1:
        raise ValueError("Unknown evidence format")
    checked = {}
    for key, entry in index["files"].items():
        path = (root / key).resolve()
        if not path.is_relative_to(root.resolve()) or path.suffix != ".png":
            raise ValueError(f"Invalid evidence path: {key}")
        name = entry["blob"]
        if Path(name).name != name or name != entry["blobSha256"] + Path(name).suffix:
            raise ValueError(f"Invalid blob reference: {name}")
        blob = evidence / "blobs" / name
        metadata = (entry["blobBytes"], tuple(entry["size"]), entry["rgbaSha256"],
                    entry["pngSha256"] if blob.suffix == ".png" else None)
        if name in checked and checked[name] != metadata:
            raise ValueError(f"Inconsistent duplicate blob metadata: {key}")
        if name not in checked:
            data = blob.read_bytes()
            if sha(data) != entry["blobSha256"] or len(data) != entry["blobBytes"]:
                raise ValueError(f"Corrupt evidence blob: {name}")
            if blob.suffix == ".png":
                if sha(data) != entry["pngSha256"] or dimensions(data) != entry["size"]:
                    raise ValueError(f"Original PNG mismatch: {key}")
            elif blob.suffix == ".webp":
                raw = rgba(blob)
                if (len(raw) != entry["size"][0] * entry["size"][1] * 4 or
                        sha(raw) != entry["rgbaSha256"]):
                    raise ValueError(f"Corrupt RGBA evidence: {key}")
            else:
                raise ValueError(f"Unknown blob extension: {name}")
            checked[name] = metadata
        if restore:
            path.parent.mkdir(parents=True, exist_ok=True)
            if path.exists():
                if sha(path.read_bytes()) == entry["pngSha256"]:
                    continue
                if entry["rgbaSha256"] and sha(rgba(path)) == entry["rgbaSha256"]:
                    continue
                raise ValueError(f"Refusing to overwrite {path}")
            if blob.suffix == ".png":
                shutil.copyfile(blob, path)
            elif Image is not None:
                with Image.open(blob) as im:
                    im.save(path, format="PNG")
            else:
                magick([str(blob), "PNG32:" + str(path)])
            if blob.suffix == ".webp" and (dimensions(path.read_bytes()) != entry["size"] or
                                           sha(rgba(path)) != entry["rgbaSha256"]):
                raise ValueError(f"Restored pixels differ: {key}")
    if comparison_rows(root, index["files"]) != index["comparisons"]:
        raise ValueError("Comparison report index mismatch")
    print(f'Verified {len(index["files"])} PNG paths, {len(checked)} unique blobs, '
          f'{len(index["comparisons"])} exact comparison records')
    return index

def pack(root, png_only=False):
    root = root.resolve()
    evidence = root / "evidence"
    if evidence.exists():
        raise ValueError("Evidence already exists; refusing to overwrite")
    pngs = sorted(root.rglob("*.png"))
    if not pngs:
        print("No PNG evidence to compact")
        return
    by_path = {p.relative_to(root).as_posix(): sha(p.read_bytes()) for p in pngs}
    unique = {}
    for key, digest in by_path.items():
        unique.setdefault(digest, root / key)
    with tempfile.TemporaryDirectory(prefix="decont-evidence-", dir=root.parent) as temp:
        staging = Path(temp) / "evidence"
        blobs = staging / "blobs"
        blobs.mkdir(parents=True)
        with ThreadPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as workers:
            records = dict(zip(unique, workers.map(
                lambda item: compact_one(item[1], item[0], blobs, png_only), unique.items())))
        files = {key: records[digest] for key, digest in by_path.items()}
        rows = comparison_rows(root, files)
        index = {"format": 1, "files": files, "comparisons": rows,
                 "originalPngBytes": sum(entry["pngBytes"] for entry in files.values()),
                 "uniqueBlobBytes": sum(p.stat().st_size for p in blobs.iterdir())}
        (staging / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
        (staging / "review.html").write_text(gallery(index), encoding="utf-8")
        os.replace(staging, evidence)
    # Check every stored image and original report before deleting any source.
    # An error leaves original files in place and the Playwright exit nonzero.
    verify(root)
    for path in pngs:
        if sha(path.read_bytes()) != by_path[path.relative_to(root).as_posix()]:
            raise ValueError(f"Original changed before removal: {path}")
    for path in pngs:
        path.unlink()
    print(f'PNG evidence: {index["originalPngBytes"]} -> {index["uniqueBlobBytes"]} bytes; '
          f'{len(pngs)} original paths, {len(unique)} unique original PNGs')

def recompare(root):
    """Independently count exact changed RGBA pixels on compacted evidence."""
    index = verify(root)
    files = index["files"]
    blobs = root / "evidence" / "blobs"
    for row in index["comparisons"]:
        a, b = (files[row[side]] for side in ("before", "after"))
        aw, ah = a["size"]
        bw, bh = b["size"]
        w, h = min(aw, bw), min(ah, bh)
        outside = aw * ah + bw * bh - 2 * w * h
        if a["blob"] == b["blob"]:
            changed = 0
        elif Image is not None:
            with Image.open(blobs / a["blob"]) as ai, Image.open(blobs / b["blob"]) as bi:
                x = ai.convert("RGBA").crop((0, 0, w, h))
                y = bi.convert("RGBA").crop((0, 0, w, h))
                r, g, blue, alpha = ImageChops.difference(x, y).split()
                mask = ImageChops.lighter(ImageChops.lighter(r, g), ImageChops.lighter(blue, alpha))
                changed = outside + w * h - mask.histogram()[0]
        else:
            x = memoryview(rgba(blobs / a["blob"])).cast("I")
            y = memoryview(rgba(blobs / b["blob"])).cast("I")
            changed = outside + sum(sum(i != j for i, j in zip(
                x[r * aw:r * aw + w], y[r * bw:r * bw + w])) for r in range(h))
        if changed != row["changed"]:
            raise ValueError(f'Pixel count mismatch: {row["report"]} {row["key"]}: {changed} != {row["changed"]}')
    print(f'Independently recomputed {len(index["comparisons"])} exact RGBA pixel counts')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["pack", "verify", "restore", "recompare"])
    parser.add_argument("root", type=Path)
    parser.add_argument("--png-only", action="store_true", help="Fast exact original PNG deduplication for successful CI runs")
    args = parser.parse_args()
    if args.command == "pack":
        pack(args.root, png_only=args.png_only)
    elif args.command == "recompare":
        recompare(args.root)
    else:
        verify(args.root, restore=args.command == "restore")

if __name__ == "__main__":
    main()
