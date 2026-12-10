"""Unit tests run without installing model weights or transferring real documents."""
import random
import unittest
from unittest.mock import patch
from paddle_service import (normalize_result, prepare_image, paper_seams, recognize_image,
                            fiscal_evidence, cpu_options, TimedPrediction, crossing_counter)


class AdapterTests(unittest.TestCase):
    def test_indexed_crossing_matches_legacy_strict_scan(self):
        # Reproducible fictional geometry; include exact endpoints, repeated
        # endpoints, tiny boxes and the clamped candidates around paper seams.
        rng = random.Random(901)
        for axis, size in (("x", "width"), ("y", "height")):
            for n in (0, 1, 4, 25, 100, 500):
                words = []
                for i in range(n):
                    start = rng.choice([.06, .25, .50, .94, rng.random()])
                    span = rng.choice([0., .001, .004, .005, .04, .2, rng.random()])
                    words.append({axis: start, size: min(span, 1. - start)})
                counter = crossing_counter(words, axis)
                probes = [0., .06, .25, .50, .94, 1.]
                for word in words:
                    probes.extend([word[axis] + .002, word[axis] + word[size] - .002])
                for seam in (.06, .33, .50, .67, .94):
                    probes.extend(max(.06, min(.94, seam + k*.004)) for k in range(-9, 10))
                for cut in probes:
                    expected = sum(1 for w in words if w[axis] + .002 < cut < w[axis]+w[size] - .002)
                    self.assertEqual(counter(cut), expected, (axis, n, cut))

    def test_recursive_prediction_order_and_complete_result_match_legacy(self):
        import hashlib
        from PIL import Image, ImageDraw
        from types import SimpleNamespace
        import numpy as np

        def legacy_counter(words, axis):
            size = "width" if axis == "x" else "height"
            return lambda c: sum(1 for w in words if w[axis] + .002 < c < w[axis]+w[size] - .002)

        for layout in ("side-by-side", "stacked", "mixed", "uncertain", "single"):
            image = Image.new("RGB", (640, 600), (245, 245, 245))
            draw = ImageDraw.Draw(image)
            if layout in ("side-by-side", "uncertain"):
                draw.rectangle((251, 0, 639, 599), fill=(160, 160, 160))
            elif layout == "stacked":
                draw.rectangle((0, 213, 639, 599), fill=(160, 160, 160))
            elif layout == "mixed":
                draw.rectangle((251, 0, 639, 212), fill=(160, 160, 160))
                draw.rectangle((251, 213, 639, 599), fill=(204, 204, 204))

            def run():
                calls = []
                def predict(pixels):
                    calls.append((pixels.shape, hashlib.sha256(pixels.tobytes()).hexdigest()))
                    middle = pixels[24:-24, 24:-24, 0]
                    i = int(np.argmax([np.count_nonzero(middle == v) for v in (245, 160, 204)]))
                    texts = ["VENDOR " + str(i+1), "TOTAL " + ["6.50", "4.58", "16.52"][i], "BON FISCAL"]
                    if layout == "uncertain":
                        texts = (["BON FISCAL", "TOTAL 6.50", "BON FISCAL", "TOTAL 16.52"]
                                 if len(calls) == 1 else ["UNREADABLE"])
                    return [SimpleNamespace(json={"rec_texts": texts, "rec_scores": [.99]*len(texts),
                        "rec_boxes": [[25,25+j*36,120,40+j*36] for j in range(len(texts))]})]
                result = recognize_image(image, predict, include_review=True)
                return calls, result

            with self.subTest(layout=layout):
                with patch("paddle_service.crossing_counter", legacy_counter):
                    legacy = run()
                self.assertEqual(run(), legacy)

    def test_cpu_tuning_is_opt_in_and_bounded(self):
        self.assertEqual(cpu_options(None), {})
        self.assertEqual(cpu_options(""), {})
        self.assertEqual(cpu_options("4"), {"cpu_threads": 4})
        for invalid in ("0", "-1", "65", "4.5", "a", " 4"):
            with self.assertRaises(ValueError):
                cpu_options(invalid)

    def test_timing_preserves_results_and_counts_failed_predictions(self):
        expected = [object(), object()]
        timed = TimedPrediction(lambda _: iter(expected))
        self.assertEqual(timed(None), expected)
        self.assertEqual(timed.calls, 1)
        self.assertGreaterEqual(timed.seconds, 0)
        def fail(_):
            raise RuntimeError("test")
        timed.predict = fail
        with self.assertRaises(RuntimeError):
            timed(None)
        self.assertEqual(timed.calls, 2)

    def test_normalized_coordinates_and_confidence(self):
        source = {"res": {"rec_texts": ["Bon fiscal", "TOTAL 123,45 RON"],
                          "rec_scores": [0.99, 0.75],
                          "rec_boxes": [[10, 10, 100, 30], [20, 60, 180, 80]]}}
        words = normalize_result(source, 200, 100)
        self.assertEqual([w["text"] for w in words], ["Bon fiscal", "TOTAL 123,45 RON"])
        self.assertAlmostEqual(words[1]["x"], .1)
        self.assertAlmostEqual(words[1]["y"], .6)
        self.assertAlmostEqual(words[1]["width"], .8)
        self.assertEqual(words[1]["confidence"], .75)

    def test_padding_preserves_first_and_last_source_pixels(self):
        from PIL import Image
        image = Image.new("RGB", (640, 335), "white")
        image.putpixel((0, 0), (0, 0, 0))
        padded, (width, height), margin = prepare_image(image)
        self.assertEqual(padded.size, (width + margin * 2, height + margin * 2))
        self.assertEqual(padded.getpixel((0, 0)), (255, 255, 255))
        raw = {"rec_texts": ["FIRST", "LAST"], "rec_scores": [.9, .9],
               "rec_boxes": [[margin, margin, margin+20, margin+10],
                             [margin+width-20, margin+height-10, margin+width, margin+height]]}
        words = normalize_result(raw, width, height, padding=margin)
        self.assertEqual(words[0]["x"], 0)
        self.assertEqual(words[0]["y"], 0)
        self.assertAlmostEqual(words[1]["x"] + words[1]["width"], 1)
        self.assertAlmostEqual(words[1]["y"] + words[1]["height"], 1)

    def test_single_printed_invoice_is_not_mistaken_for_multiple_sheets(self):
        from PIL import Image, ImageDraw, ImageFont
        from types import SimpleNamespace
        image = Image.new("RGB", (1200, 700), "white")
        draw = ImageDraw.Draw(image)
        # Match the sparse, bold headings and separated rows in the browser
        # regression fixture; their ink used to trigger false paper seams.
        lines = ["TEST VENDOR", "INVOICE NO SCAN-CHROMIUM", "01.01.2026", "TOTAL 10.00 RON"]
        font = ImageFont.load_default(size=48)
        for i, line in enumerate(lines):
            draw.text((80,45+i*120), line, font=font, fill="black")
        self.assertEqual(paper_seams(image, "x"), [])
        self.assertEqual(paper_seams(image, "y"), [])
        rotated = image.rotate(90, expand=True)
        self.assertEqual(paper_seams(rotated, "x"), [])
        self.assertEqual(paper_seams(rotated, "y"), [])
        calls = []
        def predict(pixels):
            calls.append(pixels.shape)
            return [SimpleNamespace(json={"rec_texts":lines,"rec_scores":[.99]*4,
                "rec_boxes":[[104,69+i*120,620,114+i*120] for i in range(4)]})]
        words, panels, review = recognize_image(image, predict, include_review=True)
        self.assertEqual(panels, [])
        self.assertFalse(review)
        self.assertEqual([w["text"] for w in words], lines)
        self.assertEqual(len(calls), 1)

    def test_three_paper_seams_and_independent_crop_passes(self):
        from PIL import Image, ImageDraw
        from types import SimpleNamespace
        image = Image.new("RGB", (640, 335), (235, 235, 235))
        draw = ImageDraw.Draw(image)
        draw.rectangle((218, 0, 426, 334), fill=(195, 195, 195))
        draw.rectangle((427, 0, 639, 334), fill=(241, 241, 241))
        seams = paper_seams(image)
        self.assertEqual(len(seams), 2)
        self.assertAlmostEqual(seams[0], 218/640, delta=.04)
        self.assertAlmostEqual(seams[1], 427/640, delta=.04)
        calls = []
        def predict(pixels):
            calls.append(pixels.shape)
            texts = ["FURNIZOR", "TOTAL 6.50", "BON FISCAL"]
            if len(calls) > 1:
                texts[1] = "TOTAL " + ["6.50", "4.58", "16.52"][len(calls)-2]
            return [SimpleNamespace(json={"rec_texts": texts, "rec_scores": [.99]*3,
                "rec_boxes": [[25,25,100,40],[25,70,100,85],[25,110,100,125]]})]
        words, panels = recognize_image(image, predict)
        self.assertEqual(len(calls), 4)
        self.assertEqual(len(panels), 3)
        self.assertTrue(all(any(w["text"] == "TOTAL " + total for w in words)
                            for total in ["6.50","4.58","16.52"]))
        self.assertAlmostEqual(sum(p["width"] for p in panels), 1)

    def test_unequal_stacked_receipts_use_horizontal_edges_and_separate_ocr(self):
        from PIL import Image, ImageDraw
        from types import SimpleNamespace
        image = Image.new("RGB", (380, 640), (245, 245, 245))
        draw = ImageDraw.Draw(image)
        draw.rectangle((0, 142, 379, 399), fill=(185, 185, 185))
        draw.rectangle((0, 400, 379, 639), fill=(237, 237, 237))
        seams = paper_seams(image, "y")
        self.assertEqual(len(seams), 2)
        self.assertAlmostEqual(seams[0],142/640,delta=.035)
        self.assertAlmostEqual(seams[1],400/640,delta=.035)
        def predict(pixels):
            import numpy as np
            center = pixels[24:-24,24:-24,0]
            levels = [245,185,237]
            counts = [np.count_nonzero(center == color) for color in levels]
            i = int(np.argmax(counts))
            texts = ["FURNIZOR " + str(i+1),"TOTAL " + ["6.50","4.58","16.52"][i],"BON FISCAL"]
            return [SimpleNamespace(json={"rec_texts":texts,"rec_scores":[.99]*3,
                "rec_boxes":[[25,25,100,40],[25,70,100,85],[25,110,100,125]]})]
        words, panels, review = recognize_image(image,predict,include_review=True)
        self.assertEqual(len(panels),3)
        self.assertAlmostEqual(sum(p["height"] for p in panels),1)
        self.assertEqual([round(p["x"],4) for p in panels],[0.,0.,0.])
        self.assertEqual({w["text"] for w in words if w["text"].startswith("TOTAL ")},
                         {"TOTAL 6.50","TOTAL 4.58","TOTAL 16.52"})

    def test_mixed_arrangement_discovers_local_seams_recursively(self):
        from PIL import Image, ImageDraw
        from types import SimpleNamespace
        import numpy as np
        image=Image.new("RGB",(640,600),(245,245,245))
        draw=ImageDraw.Draw(image)
        # One full-height receipt on the left; two differently sized receipts
        # on the right, with a seam that only exists locally.
        draw.rectangle((251,0,639,212),fill=(160,160,160))
        draw.rectangle((251,213,639,599),fill=(204,204,204))
        def predict(pixels):
            middle=pixels[24:-24,24:-24,0]
            levels=[245,160,204]
            i=int(np.argmax([np.count_nonzero(middle==v) for v in levels]))
            texts=["VENDOR "+str(i+1),"TOTAL "+["6.50","4.58","16.52"][i],"BON FISCAL"]
            return [SimpleNamespace(json={"rec_texts":texts,"rec_scores":[.99]*3,
                "rec_boxes":[[25,25,100,40],[25,70,100,85],[25,110,100,125]]})]
        words,panels,review=recognize_image(image,predict,include_review=True)
        self.assertEqual(len(panels),3)
        self.assertAlmostEqual(sum(p["width"]*p["height"] for p in panels),1)
        self.assertEqual({w["text"] for w in words if w["text"].startswith("TOTAL ")},
                         {"TOTAL 6.50","TOTAL 4.58","TOTAL 16.52"})

    def test_uncertain_paper_boundaries_keep_original_for_manual_review(self):
        from PIL import Image, ImageDraw
        from types import SimpleNamespace
        image=Image.new("RGB",(600,400),(245,245,245))
        draw=ImageDraw.Draw(image)
        draw.rectangle((160,0,410,399),fill=(180,180,180))
        draw.rectangle((411,0,599,399),fill=(240,240,240))
        calls=[]
        def predict(pixels):
            calls.append(pixels.shape)
            texts=["BON FISCAL","TOTAL 6.50","BON FISCAL","TOTAL 16.52"] if len(calls)==1 else ["UNREADABLE"]
            return [SimpleNamespace(json={"rec_texts":texts,"rec_scores":[.9]*len(texts),
                "rec_boxes":[[25,25+i*36,120,40+i*36] for i in range(len(texts))]})]
        words,panels,review=recognize_image(image,predict,include_review=True)
        self.assertTrue(review)
        self.assertEqual(panels,[])
        self.assertEqual(len(words),4)

    def test_separate_total_and_amount_boxes_on_same_receipt(self):
        def word(text, x, y):
            return {"text": text, "x": x, "y": y, "width": .20, "height": .035}
        self.assertTrue(fiscal_evidence([
            word("TOTAL", .05, .50), word("16.52", .70, .505),
            word("BON FISCAL", .1, .80),
        ]))
        self.assertFalse(fiscal_evidence([word("TOTAL", .05, .50), word("BON FISCAL", .1, .80)]))

    def test_bad_or_missing_boxes_cannot_be_used(self):
        self.assertEqual([], normalize_result({"rec_texts": [""], "rec_scores": [.4],
                                                 "rec_boxes": [[0, 0, 2, 2]]}, 10, 10))
        with self.assertRaises(ValueError):
            normalize_result({"rec_texts": ["one"], "rec_scores": [], "rec_boxes": []}, 200, 100)

    def test_confidence_and_geometry_are_bounded(self):
        sample = {"rec_texts": ["A"], "rec_scores": [5],
                  "rec_boxes": [[-10, -10, 300, 200]]}
        result = normalize_result(sample, 200, 100)
        self.assertEqual(result[0]["confidence"], 1)
        self.assertEqual(result[0]["x"], 0)
        self.assertEqual(result[0]["width"], 1)


if __name__ == "__main__":
    unittest.main()
