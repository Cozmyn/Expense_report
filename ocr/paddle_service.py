"""Internal-only PaddleOCR v6 adapter.

Images never leave this container. No receipt text or pixels are logged.
One request at a time protects the CPU model and keeps memory bounded.
"""
from __future__ import annotations

from bisect import bisect_left, bisect_right

import json
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO

MAX_BODY = 25 * 1024 * 1024
MODEL_NAME = "PP-OCRv6"
_LOCK = threading.Lock()
_PIPELINE = None
_INVALID_TIMING_REPORTED = False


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


def paper_seams(image, axis="x"):
    """Propose persistent nearly-vertical paper edges, including tilted sheets.
    Proposals are NOT document classifications: all crops must pass OCR validation.
    """
    from PIL import Image, ImageFilter
    import numpy as np

    if axis == "y":
        image = image.transpose(Image.Transpose.TRANSPOSE)
    width, height = image.size
    if width < 120 or height < 80:
        return []
    scale = min(1.0, 640 / max(width, height))
    small = image.resize((round(width * scale), round(height * scale)), Image.Resampling.BILINEAR)
    # Estimate the paper background before looking for persistent edges.
    # Dark printed strokes (particularly a long bold invoice heading) can
    # create convincing horizontal seams on an otherwise uniform white page.
    # Morphological closing removes thin dark ink while retaining a sustained
    # brightness transition between adjacent sheets. Only the edge detector
    # uses this filtered image; recognition still sees the unmodified crop.
    background = small.convert("L").filter(ImageFilter.MaxFilter(11)).filter(ImageFilter.MinFilter(11))
    g = np.asarray(background.filter(ImageFilter.GaussianBlur(1.5)), dtype=float)
    h, w = g.shape
    if w < 160 or h < 80:
        return []
    dx = g[:, 6:] - g[:, :-6]
    # Clipping commutes with indexing. Compute each polarity once for the
    # small background image, rather than twice for every candidate slope.
    positive_edges = np.clip(dx, 0, 40)
    negative_edges = np.clip(-dx, 0, 40)
    ys = np.arange(round(h * .04), round(h * .96))
    xs = np.arange(round(w * .07), round(w * .93))
    scores = np.zeros(len(xs), dtype=float)
    for slope in np.linspace(-.15, .15, 31):
        px = np.clip(np.rint(xs[None, :] + slope * (ys[:, None] - h / 2)).astype(int) - 3, 0, w - 7)
        # Require a persistent edge, but tolerate a missing end caused by a
        # shorter or slightly overlapping/tilted receipt.
        positive = positive_edges[ys[:, None], px]
        negative = negative_edges[ys[:, None], px]
        score = np.maximum(np.mean(positive, axis=0), np.mean(negative, axis=0))
        # A local edge supported over at least two thirds of the span.
        n = max(1, len(ys) // 3)
        for start in (0, n):
            section = slice(start, min(len(ys), start + 2*n))
            score = np.maximum(score, .82 * np.maximum(np.mean(positive[section], axis=0),
                                                       np.mean(negative[section], axis=0)))
        scores = np.maximum(scores, score)
    threshold = max(12., float(np.median(scores)) * 1.7)
    selected = []
    for index in np.argsort(scores)[::-1]:
        x = float(xs[index]) / w
        if scores[index] < threshold:
            break
        if all(abs(x - other) >= .075 for other in [0., 1.] + selected):
            selected.append(x)
            if len(selected) == 7:
                break
    return sorted(selected)


def text_gutters(words, axis="x"):
    """Gaps in OCR line geometry, not preset columns or equal-width strips."""
    if len(words) < 4:
        return []
    size = "width" if axis == "x" else "height"
    right = 0.
    proposals = []
    for word in sorted(words, key=lambda row: row[axis]):
        gap = word[axis] - right
        if gap >= (.008 if axis == "x" else .018) and right >= .06 and word[axis] <= .94:
            cut = (right + word[axis]) / 2
            left = [w for w in words if w[axis] + w[size] <= cut]
            other = [w for w in words if w[axis] >= cut]
            if fiscal_evidence(left) and fiscal_evidence(other):
                proposals.append((gap, cut))
        right = max(right, word[axis] + word[size])
    chosen = []
    for _, cut in sorted(proposals, reverse=True):
        if all(abs(cut - other) >= .07 for other in [0., 1.] + chosen):
            chosen.append(cut)
            if len(chosen) == 7:
                break
    return sorted(chosen)


def word_rows(words):
    rows = []
    for word in sorted(words, key=lambda w: (w["y"] + w["height"]/2, w["x"])):
        center = word["y"] + word["height"]/2
        if rows and abs(center - rows[-1][0]) <= min(word["height"], rows[-1][1]) * .55:
            rows[-1][2].append(word)
        else:
            rows.append((center, word["height"], [word]))
    return [" ".join(w["text"] for w in sorted(row[2], key=lambda w: w["x"])) for row in rows]


_TOTAL = re.compile(r"(?im)^\s*(?:TOTAL(?:\s+(?:DE\s+PLAT[ĂA]|GENERAL))?|GRAND\s+TOTAL|AMOUNT\s+DUE|SUMA\s+(?:ACHITAT[ĂA]|DE\s+PLAT[ĂA]))\s*[:=]?\s*(?:RON\s+|LEI\s+|EUR\s+)?[-+]?\d")
_FISCAL = re.compile(r"(?i)\b(?:BON\s+FISCAL|FACTUR[ĂA]|INVOICE)\b")
_IDENTITY = re.compile(r"(?i)\b(?:C\s*\.?\s*[UI]\s*\.?\s*[IF]\s*\.?|COD\s+FISCAL|VAT\s+ID|RO\s*\d{2,})")
_DATE = re.compile(r"\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2})\b")


def fiscal_evidence(words):
    rows = word_rows(words)
    text = "\n".join(rows)
    total = bool(_TOTAL.search(text))
    if not total:
        total = any(re.fullmatch(r"(?i)\s*(?:TOTAL|TOTAL DE PLAT[ĂA]|GRAND TOTAL)\s*:?\s*", row)
                    and re.fullmatch(r"\s*[-+]?\d[\d .,]*(?:\s*(?:RON|LEI|EUR|[A-Z]))?\s*", rows[i+1])
                    for i, row in enumerate(rows[:-1]))
    return bool(total and (_FISCAL.search(text) or _IDENTITY.search(text) and _DATE.search(text)))


def multiple_fiscal_signals(words):
    text = "\n".join(word_rows(words))
    return len(_TOTAL.findall(text)) > 1 and (len(_FISCAL.findall(text)) > 1
        or len(_IDENTITY.findall(text)) > 1 or len(_DATE.findall(text)) > 1)


def overlap_fraction(a, b):
    x = max(0., min(a["x"]+a["width"], b["x"]+b["width"]) - max(a["x"], b["x"]))
    y = max(0., min(a["y"]+a["height"], b["y"]+b["height"]) - max(a["y"], b["y"]))
    area = min(a["width"]*a["height"], b["width"]*b["height"])
    return x*y/area if area else 0.


def crossing_counter(words, axis):
    """Count exactly the same strict cut intersections as the legacy scan.

    Pre-sort the endpoints once per axis. The count at c is the number of
    nonempty intervals starting strictly before c minus those ending at or
    before c. Preserve the legacy floating-point expressions, inequalities,
    and treatment of narrow boxes. This is geometry bookkeeping only.
    """
    size = "width" if axis == "x" else "height"
    starts, ends = [], []
    for word in words:
        lo = word[axis] + .002
        hi = word[axis] + word[size] - .002
        if lo < hi:
            starts.append(lo)
            ends.append(hi)
    starts.sort()
    ends.sort()

    def count(cut):
        return bisect_left(starts, cut) - bisect_right(ends, cut)

    return count


def recognize_image(image, predict, *, single_region=False, include_review=False, timings=None):
    """Bounded recursive XY partition using both paper edges and OCR geometry.

    Unequal, horizontal, vertical and mixed arrangements are considered. Every
    proposed leaf is independently recognized. Paper overlap is safe only when
    visible text can be assigned to non-overlapping regions; otherwise flag review.
    """
    import numpy as np

    width, height = image.size
    start = time.monotonic()
    cache = {}
    max_reads = 20

    def read(box):
        if box not in cache:
            if len(cache) >= max_reads or time.monotonic() - start > 100:
                raise TimeoutError("Segmentation budget exhausted")
            started = time.monotonic() if timings is not None else None
            try:
                padded, (w, h), pad = prepare_image(image.crop(box))
                pixels = np.array(padded)
            finally:
                if timings is not None:
                    timings["preprocessSeconds"] += time.monotonic() - started
            items = list(predict(pixels))
            if len(items) != 1:
                raise ValueError("Expected one image prediction")
            cache[box] = normalize_result(items[0].json, w, h, padding=pad)
        return cache[box]

    def project(words, box):
        x1,y1,x2,y2 = box
        x,y,span_x,span_y = x1/width,y1/height,(x2-x1)/width,(y2-y1)/height
        return [dict(w, x=x+w["x"]*span_x, y=y+w["y"]*span_y,
                     width=w["width"]*span_x, height=w["height"]*span_y) for w in words]

    def partition(box, local, depth):
        left, top, right, bottom = box
        if depth >= 5 or len(cache) >= max_reads or min(right-left,bottom-top) < 80:
            return [(box, local)], multiple_fiscal_signals(local)
        crop = image.crop(box)
        proposals = []
        for axis in ("x", "y"):
            size = "width" if axis == "x" else "height"
            extent = (right-left) if axis == "x" else (bottom-top)
            if extent < 160:
                continue
            seams = paper_seams(crop, axis)
            gutters = text_gutters(local, axis)
            # Shift a tilted physical seam to a nearby visible-text gutter.
            # Do not silently discard a line that crosses the final cut.
            cuts = []
            if not seams and not gutters:
                continue
            crossing = crossing_counter(local, axis)
            for seam in seams + gutters:
                candidates = [max(.06,min(.94,seam + k*.004)) for k in range(-9,10)]
                cut = min(candidates, key=lambda c: (crossing(c), abs(c-seam)))
                if all(abs(cut-other) >= .065 for other in [0.,1.]+cuts):
                    cuts.append(cut)
            cuts.sort()
            if cuts:
                # Try all plausible cuts on one axis, then individual alternatives.
                # This also handles a short receipt beside a long one: recurse in
                # each successful child to discover cuts on the other axis.
                proposals.append((axis,cuts,len(seams),len(gutters)))
                if len(cuts)>1:
                    proposals.extend((axis,[c],int(any(abs(c-s)<.045 for s in seams)),len(gutters)) for c in cuts)
        proposals.sort(key=lambda p: (len(p[1]),p[2]+2*p[3]), reverse=True)
        uncertain = multiple_fiscal_signals(local)
        for axis,cuts,paper_count,gutter_count in proposals:
            start_px,end_px = (left,right) if axis=="x" else (top,bottom)
            span=end_px-start_px
            points=[start_px]+[start_px+round(c*span) for c in cuts]+[end_px]
            boxes=[(a,top,b,bottom) if axis=="x" else (left,a,right,b)
                   for a,b in zip(points,points[1:]) if b-a>=32]
            if len(boxes)!=len(points)-1:
                continue
            try:
                recognised=[read(b) for b in boxes]
            except Exception:
                uncertain = True
                continue
            valid=[fiscal_evidence(w) for w in recognised]
            if not all(valid):
                # If paper evidence shows separate sheets but OCR could not
                # confirm each one, never present the surviving total as certain.
                if paper_count >= 2 or (paper_count and any(valid) and len(boxes)>1 and (
                    multiple_fiscal_signals(local)
                    or sum(1 for w in local if w[axis]<cuts[0])>=2
                    and sum(1 for w in local if w[axis]>cuts[-1])>=2)):
                    uncertain=True
                continue
            size="width" if axis=="x" else "height"
            crossed=any(w[axis]+.002<c<w[axis]+w[size]-.002 for w in local for c in cuts)
            leaves=[]
            child_review=False
            for b,w in zip(boxes,recognised):
                sub,needs=partition(b,w,depth+1)
                leaves.extend(sub)
                child_review=child_review or needs
            return leaves, crossed or child_review
        return [(box,local)], uncertain

    original=(0,0,width,height)
    whole=read(original)
    if single_region:
        return (whole,[],False) if include_review else (whole,[])
    leaves,review=partition(original,whole,0)
    if len(leaves)==1:
        return (whole,[],review) if include_review else (whole,[])
    merged,panels=[],[]
    for box,words in sorted(leaves,key=lambda item:(item[0][1],item[0][0])):
        x1,y1,x2,y2=box
        x,y,span_x,span_y=x1/width,y1/height,(x2-x1)/width,(y2-y1)/height
        projected=project(words,box)
        for word in whole:
            if (word["x"] >= x-1e-8 and word["x"]+word["width"] <= x+span_x+1e-8
                and word["y"] >= y-1e-8 and word["y"]+word["height"] <= y+span_y+1e-8):
                if not any(overlap_fraction(word, existing)>=.35 for existing in projected):
                    # The independently validated crop owns the fiscal total.
                    # Do not import a competing total from the full-page pass.
                    if _TOTAL.search(word["text"]) and any(_TOTAL.search(w["text"]) for w in projected):
                        if not any(w["text"] == word["text"] for w in projected):
                            review = True
                        continue
                    projected.append(word)
        merged.extend(sorted(projected,key=lambda w:(round(w["y"],4),w["x"])))
        panels.append({"x":x,"y":y,"width":span_x,"height":span_y})
    return (merged,panels,review) if include_review else (merged,panels)


def cpu_options(value):
    """Leave the model defaults intact unless an operator explicitly tunes CPU threads."""
    if value is None or value == "":
        return {}
    if not value.isascii() or not value.isdecimal() or not 1 <= int(value) <= 64:
        raise ValueError("OCR_CPU_THREADS must be an integer from 1 to 64")
    return {"cpu_threads": int(value)}


class TimedPrediction:
    """Collect numeric inference timings only; never retain source or text."""
    def __init__(self, predict):
        self.predict = predict
        self.calls = 0
        self.seconds = 0.0

    def __call__(self, pixels):
        start = time.monotonic()
        self.calls += 1
        try:
            return list(self.predict(pixels))
        finally:
            self.seconds += time.monotonic() - start


def emit_timing(event):
    try:
        print(json.dumps(event), flush=True)
    except Exception:
        # A diagnostic sink failure must not change the OCR result.
        pass


def timing_enabled(request_mode=None):
    global _INVALID_TIMING_REPORTED
    mode = os.environ.get("OCR_TIMING_LOGS", "off") if request_mode is None else request_mode
    if mode in ("on", "shadow", "1"):
        return True
    if mode not in ("off", "0", "") and not _INVALID_TIMING_REPORTED:
        _INVALID_TIMING_REPORTED = True
        emit_timing({"event": "ocr_timing_configuration", "schemaVersion": 2,
                     "code": "INVALID_TIMING_MODE"})
    return False


def elapsed_ms(started):
    return round((time.monotonic() - started) * 1000)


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
            started = time.monotonic() if timing_enabled() else None
            try:
                self.respond(200, {"status": "Ready", "engine": MODEL_NAME, "languages": ["ro", "en"]})
            finally:
                if started is not None:
                    emit_timing({"event": "ocr_health_timing", "schemaVersion": 2,
                                 "healthResponseMs": elapsed_ms(started)})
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
        timing = timing_enabled(self.headers.get("X-OCR-Timing-Mode"))
        request_started = time.monotonic() if timing else None
        metrics = {"preprocessSeconds": 0.0} if timing else None
        outcome = "incomplete"
        try:
            from PIL import Image, ImageOps

            read_started = time.monotonic() if timing else None
            source = self.rfile.read(int(length))
            if timing:
                metrics["bodyReadMs"] = elapsed_ms(read_started)
            decode_started = time.monotonic() if timing else None
            with Image.open(BytesIO(source)) as raw:
                # Check dimensions *before* decoding pixels to avoid decompression bombs.
                if raw.width * raw.height > 45_000_000:
                    outcome = "rejected"
                    self.respond(413, {"error": "Image too large"})
                    return
                image = ImageOps.exif_transpose(raw).convert("RGB")
                size = image.size
            if timing:
                metrics["decodeMs"] = elapsed_ms(decode_started)
            lock_started = time.monotonic() if timing else None
            with _LOCK:
                if timing:
                    metrics["lockWaitProxyMs"] = elapsed_ms(lock_started)
                start = time.monotonic()
                prediction = TimedPrediction(_PIPELINE.predict)
                try:
                    words, panels, boundary_review = recognize_image(image, prediction,
                        single_region=self.headers.get("X-OCR-Single-Region") == "1",
                        include_review=True, timings=metrics)
                finally:
                    if timing:
                        metrics.update({
                            "predictionCalls": prediction.calls,
                            "predictionMs": round(prediction.seconds * 1000),
                            "recognitionMs": elapsed_ms(start),
                        })
                        # Preserve the old event's names and boundaries.
                        emit_timing({"event": "ocr_timing", **{
                            key: metrics[key] for key in
                            ("predictionCalls", "predictionMs", "recognitionMs")}})
            self.respond(200, {
                "engine": MODEL_NAME, "width": size[0], "height": size[1],
                "words": words, "panels": panels, "boundaryReview": boundary_review,
            })
            outcome = "success"
        except (BrokenPipeError, ConnectionResetError):
            outcome = "disconnected"
            # The caller timed out or disconnected; never write a second response.
            print(json.dumps({"event":"ocr_client_disconnected"}), flush=True)
        except Exception as error:
            outcome = "failed"
            # Emit only a bounded exception category, never its message or
            # stack trace, filename, recognized text or document bytes.
            print(json.dumps({"event":"ocr_recognition_failed",
                              "kind":type(error).__name__}), flush=True)
            self.respond(422, {"error": "Image recognition failed"})
        finally:
            if timing:
                metrics["preprocessMs"] = round(metrics.pop("preprocessSeconds") * 1000)
                emit_timing({"event": "ocr_timing_v2", "schemaVersion": 2,
                             "outcome": outcome, "requestMs": elapsed_ms(request_started),
                             **metrics})


def main():
    global _PIPELINE
    from paddleocr import PaddleOCR

    _PIPELINE = PaddleOCR(
        lang="ro", ocr_version=MODEL_NAME,
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=True,
        device="cpu",
        **cpu_options(os.environ.get("OCR_CPU_THREADS")),
    )
    port = int(os.environ.get("OCR_PORT", "8750"))
    HTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
