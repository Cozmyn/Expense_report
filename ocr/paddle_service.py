"""Internal-only PaddleOCR v6 adapter.

Images never leave this container. No receipt text or pixels are logged.
One request at a time protects the CPU model and keeps memory bounded.
"""
from __future__ import annotations

import json
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO

MAX_BODY = 25 * 1024 * 1024
MODEL_NAME = "PP-OCRv6"
_LOCK = threading.Lock()
_PIPELINE = None


def normalize_result(result: dict, width: int, height: int, padding: int = 0) -> list[dict]:
    """Use PaddleOCR's documented rec_texts, rec_scores and rec_boxes arrays."""
    if width <= 0 or height <= 0:
        raise ValueError("Invalid image dimensions")
    data = result.get("res", result)
    texts = data.get("rec_texts", [])
    scores = data.get("rec_scores", [])
    boxes = data.get("rec_boxes", [])
    if not (len(texts) == len(scores) == len(boxes)):
        raise ValueError("Inconsistent OCR prediction arrays")
    words = []
    for text, score, box in zip(texts, scores, boxes):
        if not isinstance(text, str) or not text.strip():
            continue
        if len(box) != 4:
            continue
        left, top, right, bottom = (float(value) - padding for value in box)
        x = max(0.0, min(1.0, left / width))
        y = max(0.0, min(1.0, top / height))
        rx = max(0.0, min(1.0, right / width))
        by = max(0.0, min(1.0, bottom / height))
        if rx <= x or by <= y:
            continue
        words.append({
            "text": text[:1000], "x": x, "y": y,
            "width": rx - x, "height": by - y,
            "confidence": max(0.0, min(1.0, float(score))),
        })
    # Retain reading order within lines, and page coordinates for highlights.
    return sorted(words, key=lambda w: (round(w["y"], 2), w["x"]))


def prepare_image(image):
    """Keep ALL source pixels; improve small scans and give edge text a white border."""
    from PIL import Image, ImageOps

    width, height = image.size
    scale = min(3.0, max(1.0, 1800 / max(width, height)), 3000 / max(width, height))
    target = (max(1, round(width * scale)), max(1, round(height * scale)))
    resized = image.resize(target, Image.Resampling.LANCZOS) if target != image.size else image
    padding = 24
    return ImageOps.expand(resized, border=padding, fill="white"), target, padding


def paper_seams(image):
    """Propose persistent nearly-vertical paper edges, including tilted sheets.
    Proposals are NOT document classifications: all crops must pass OCR validation.
    """
    from PIL import Image, ImageFilter
    import numpy as np

    width, height = image.size
    if width < 240 or width / height < .8:
        return []
    scale = min(1.0, 640 / max(width, height))
    small = image.resize((round(width * scale), round(height * scale)), Image.Resampling.BILINEAR)
    g = np.asarray(small.convert("L").filter(ImageFilter.GaussianBlur(1.5)), dtype=float)
    h, w = g.shape
    if w < 160 or h < 80:
        return []
    dx = g[:, 6:] - g[:, :-6]
    ys = np.arange(round(h * .04), round(h * .96))
    xs = np.arange(round(w * .16), round(w * .84))
    scores = np.zeros(len(xs), dtype=float)
    for slope in np.linspace(-.15, .15, 31):
        px = np.clip(np.rint(xs[None, :] + slope * (ys[:, None] - h / 2)).astype(int) - 3, 0, w - 7)
        values = dx[ys[:, None], px]
        score = np.maximum(np.mean(np.clip(values, 0, 40), axis=0),
                           np.mean(np.clip(-values, 0, 40), axis=0))
        scores = np.maximum(scores, score)
    threshold = max(12., float(np.median(scores)) * 1.7)
    selected = []
    for index in np.argsort(scores)[::-1]:
        x = float(xs[index]) / w
        if scores[index] < threshold:
            break
        if all(abs(x - other) >= .16 for other in [0., 1.] + selected):
            selected.append(x)
            if len(selected) == 4:
                break
    return sorted(selected)


def text_gutters(words):
    """Find narrow empty columns without relying on fixed document widths."""
    if len(words) < 8:
        return []
    right = 0.
    proposals = []
    for word in sorted(words, key=lambda row: row["x"]):
        gap = word["x"] - right
        if gap >= .012 and right >= .14 and word["x"] <= .86:
            proposals.append((gap, (right + word["x"]) / 2))
        right = max(right, word["x"] + word["width"])
    chosen = []
    for _, cut in sorted(proposals, reverse=True):
        if all(abs(cut - other) >= .14 for other in [0., 1.] + chosen):
            chosen.append(cut)
            if len(chosen) == 4:
                break
    return sorted(chosen)


def fiscal_evidence(words):
    # Recognizers may emit TOTAL and its amount as separate text boxes.
    # Combine only horizontally aligned boxes within this one paper region.
    rows = []
    for word in sorted(words, key=lambda w: (w["y"] + w["height"]/2, w["x"])):
        center = word["y"] + word["height"]/2
        if rows and abs(center - rows[-1][0]) <= min(word["height"], rows[-1][1]) * .55:
            rows[-1][2].append(word)
        else:
            rows.append((center, word["height"], [word]))
    text = "\n".join(" ".join(w["text"] for w in sorted(row[2], key=lambda w: w["x"])) for row in rows)
    total = re.search(r"(?im)^\s*(?:TOTAL(?:\s+(?:DE\s+PLAT[ĂA]|GENERAL))?|GRAND\s+TOTAL|AMOUNT\s+DUE|SUMA\s+ACHITAT[ĂA])\s*[:=]?\s*(?:RON\s+|LEI\s+|EUR\s+)?[-+]?\d", text)
    heading_or_footer = re.search(r"(?i)\b(?:BON\s+FISCAL|FACTUR[ĂA]|INVOICE)\b", text)
    identity = re.search(r"(?i)\b(?:C\s*\.?\s*[UI]\s*\.?\s*[IF]\s*\.?|COD\s+FISCAL|VAT\s+ID|RO\s*\d{2,})", text)
    date = re.search(r"\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b", text)
    return bool(total and (heading_or_footer or identity and date))


def overlap_fraction(a, b):
    x = max(0., min(a["x"]+a["width"], b["x"]+b["width"]) - max(a["x"], b["x"]))
    y = max(0., min(a["y"]+a["height"], b["y"]+b["height"]) - max(a["y"], b["y"]))
    area = min(a["width"]*a["height"], b["width"]*b["height"])
    return x*y/area if area else 0.


def recognize_image(image, predict):
    """Whole-image pass plus independently recognized, validated paper regions.
    Return coordinates in the original image, never the resized/padded raster.
    """
    import numpy as np

    def read(region):
        padded, (width, height), pad = prepare_image(region)
        items = list(predict(np.array(padded)))
        if len(items) != 1:
            raise ValueError("Expected one image prediction")
        return normalize_result(items[0].json, width, height, padding=pad)

    whole = read(image)
    # A paper seam is useful for photos with no OCR gutter (touching/slanted
    # receipts). Fall back to OCR geometry for white-background PDF scans.
    cuts = paper_seams(image) or text_gutters(whole)
    if not cuts:
        return whole, []
    width, height = image.size
    boundaries = [0] + [round(cut * width) for cut in cuts] + [width]
    panels, merged = [], []
    for left, right in zip(boundaries, boundaries[1:]):
        if right <= left:
            return whole, []
        try:
            local = read(image.crop((left, 0, right, height)))
        except Exception:
            return whole, []
        if not fiscal_evidence(local):
            # Never replace the complete OCR with an unvalidated split.
            return whole, []
        x, span = left / width, (right - left) / width
        projected = [dict(word, x=x + word["x"] * span, width=word["width"] * span) for word in local]
        # Retain edge/header lines recognized by the full-image pass but
        # absent from this independently recognized crop.
        for word in whole:
            if word["x"] >= x - 1e-8 and word["x"] + word["width"] <= x + span + 1e-8:
                if not any(overlap_fraction(word, existing) >= .35 for existing in projected):
                    projected.append(word)
        merged.extend(sorted(projected, key=lambda word: (round(word["y"], 4), word["x"])))
        panels.append({"x": x, "y": 0., "width": span, "height": 1.})
    return merged, panels


class Handler(BaseHTTPRequestHandler):
    server_version = "ExpensePaddleOCR/1"

    def log_message(self, fmt, *args):
        # Deliberately no URLs, request bodies or document information in logs.
        pass

    def respond(self, status: int, data: dict):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.respond(200, {"status": "Ready", "engine": MODEL_NAME, "languages": ["ro", "en"]})
        else:
            self.respond(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/ocr":
            self.respond(404, {"error": "Not found"})
            return
        length = self.headers.get("Content-Length", "")
        if not length.isdigit() or not 0 < int(length) <= MAX_BODY:
            self.respond(413, {"error": "Image exceeds configured size"})
            return
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/octet-stream":
            self.respond(415, {"error": "Expected image bytes"})
            return
        try:
            from PIL import Image, ImageOps

            source = self.rfile.read(int(length))
            with Image.open(BytesIO(source)) as raw:
                # Check dimensions *before* decoding pixels to avoid decompression bombs.
                if raw.width * raw.height > 45_000_000:
                    self.respond(413, {"error": "Image too large"})
                    return
                image = ImageOps.exif_transpose(raw).convert("RGB")
                size = image.size
            with _LOCK:
                words, panels = recognize_image(image, _PIPELINE.predict)
            self.respond(200, {
                "engine": MODEL_NAME, "width": size[0], "height": size[1],
                "words": words, "panels": panels,
            })
        except Exception:
            # Fail closed without returning source image, raw text or stack traces.
            self.respond(422, {"error": "Image recognition failed"})


def main():
    global _PIPELINE
    from paddleocr import PaddleOCR

    _PIPELINE = PaddleOCR(
        lang="ro", ocr_version=MODEL_NAME,
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=True,
        device="cpu",
    )
    port = int(os.environ.get("OCR_PORT", "8750"))
    HTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
