"""Synthetic response parity and numeric telemetry; no model downloads."""
import contextlib
import io
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from PIL import Image
import paddle_service as service

MARKER = "SYNTHETIC_TEST_MARKER"


class TimingTests(unittest.TestCase):
    def invoke(self, mode, *, single=True, fail=False, health=False, request_mode=None):
        data = io.BytesIO()
        Image.new("RGB", (300, 100), "white").save(data, format="PNG")
        source = data.getvalue()
        handler = service.Handler.__new__(service.Handler)
        handler.path = "/health" if health else "/ocr"
        handler.headers = {
            "Content-Length": str(len(source)),
            "Content-Type": "application/octet-stream",
            "X-OCR-Single-Region": "1" if single else "0",
        }
        if request_mode is not None:
            handler.headers["X-OCR-Timing-Mode"] = request_mode
        handler.rfile = io.BytesIO(source)
        responses = []
        handler.respond = lambda status, body: responses.append((status, body))

        def predict(_):
            if fail:
                raise RuntimeError(MARKER)
            return [SimpleNamespace(json={
                "rec_texts": [MARKER], "rec_scores": [.99],
                "rec_boxes": [[30, 30, 150, 45]],
            })]

        log = io.StringIO()
        with patch.dict(os.environ, {"OCR_TIMING_LOGS": mode}), \
                patch.object(service, "_PIPELINE", SimpleNamespace(predict=predict)), \
                patch.object(service, "_INVALID_TIMING_REPORTED", False), \
                contextlib.redirect_stdout(log):
            if health:
                handler.do_GET()
            else:
                handler.do_POST()
        return responses, log.getvalue()

    def test_parity_and_schema(self):
        for single in (True, False):
            baseline, log = self.invoke("off", single=single)
            self.assertEqual(log, "")
            self.assertEqual(baseline[0][0], 200)
            self.assertEqual(baseline[0][1]["words"][0]["text"], MARKER)
            for mode in ("shadow", "on", "1"):
                result, log = self.invoke(mode, single=single)
                self.assertEqual(result, baseline)
                self.assertNotIn(MARKER, log)
                events = {e["event"]: e for e in map(json.loads, log.splitlines())}
                v2 = events["ocr_timing_v2"]
                self.assertEqual(v2["schemaVersion"], 2)
                self.assertEqual(v2["outcome"], "success")
                self.assertEqual(v2["predictionCalls"], 1)
                for key in ("predictionCalls", "predictionMs", "recognitionMs"):
                    self.assertEqual(v2[key], events["ocr_timing"][key])
                for key in ("bodyReadMs", "decodeMs", "lockWaitProxyMs",
                            "preprocessMs", "predictionMs", "recognitionMs", "requestMs"):
                    self.assertIsInstance(v2[key], int)
                    self.assertGreaterEqual(v2[key], 0)

    def test_invalid_is_off_and_does_not_echo_input(self):
        baseline, _ = self.invoke("off")
        result, log = self.invoke(MARKER)
        self.assertEqual(result, baseline)
        self.assertNotIn(MARKER, log)
        self.assertEqual(json.loads(log)["code"], "INVALID_TIMING_MODE")

    def test_failure_parity(self):
        baseline, _ = self.invoke("off", fail=True)
        result, log = self.invoke("shadow", fail=True)
        self.assertEqual(result, baseline)
        self.assertEqual(result[0][0], 422)
        self.assertNotIn(MARKER, log)
        v2 = next(e for e in map(json.loads, log.splitlines())
                  if e["event"] == "ocr_timing_v2")
        self.assertEqual(v2["outcome"], "failed")
        self.assertEqual(v2["predictionCalls"], 1)

    def test_operation_mode_overrides_process_setting_without_changing_results(self):
        baseline, _ = self.invoke("off")
        for mode in ("on", "shadow", "off", MARKER):
            result, log = self.invoke("on" if mode == "off" else "off", request_mode=mode)
            self.assertEqual(result, baseline)
            self.assertNotIn(MARKER, log)
            if mode in ("on", "shadow"):
                self.assertIn('"ocr_timing_v2"', log)
            elif mode == "off":
                self.assertEqual(log, "")
            else:
                self.assertEqual(json.loads(log)["code"], "INVALID_TIMING_MODE")

    def test_health_parity(self):
        baseline, log = self.invoke("off", health=True)
        self.assertEqual(log, "")
        result, log = self.invoke("on", health=True)
        self.assertEqual(result, baseline)
        self.assertEqual(json.loads(log)["event"], "ocr_health_timing")
