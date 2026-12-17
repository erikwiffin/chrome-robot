"""Tests for the detector host that need neither torch nor the model:
chunk planning, normalization reporting, result assembly (with a fake
tokenizer and scorer) and the native messaging protocol.

    python3 -m unittest discover -s detector -p "test_*.py"
"""
import contextlib
import io
import json
import os
import struct
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import host  # noqa: E402
from detector import MAX_CHARS, Detector, describe_normalization, plan_chunks, sentence_spans  # noqa: E402


class PlanChunks(unittest.TestCase):
    def test_short_text_is_one_chunk(self):
        self.assertEqual(plan_chunks(10), [(0, 10)])
        self.assertEqual(plan_chunks(510), [(0, 510)])

    def test_long_text_splits_into_even_chunks(self):
        spans = plan_chunks(1021)  # 3 chunks of at most 510
        self.assertEqual(len(spans), 3)
        self.assertEqual(spans[0][0], 0)
        self.assertEqual(spans[-1][1], 1021)
        sizes = [e - s for s, e in spans]
        self.assertLessEqual(max(sizes), 510)
        self.assertLessEqual(max(sizes) - min(sizes), 2)
        for (_, end), (start, _) in zip(spans, spans[1:]):
            self.assertEqual(end, start)

    def test_one_over_the_budget_gives_two_halves(self):
        self.assertEqual(plan_chunks(511), [(0, 256), (256, 511)])

    def test_empty(self):
        self.assertEqual(plan_chunks(0), [])


class Normalization(unittest.TestCase):
    def test_unchanged(self):
        self.assertEqual(describe_normalization("plain text", "plain text"),
                         {"changed": False, "invisible_chars_removed": 0, "lookalikes_mapped": 0})

    def test_counts_removed_and_mapped(self):
        from normalize import normalize_text
        original = "h\u200bell\u043e w\u043erld"  # a zero-width space and two Cyrillic o's
        normalized = normalize_text(original, typography=False)
        self.assertEqual(normalized, "hello world")
        self.assertEqual(describe_normalization(original, normalized),
                         {"changed": True, "invisible_chars_removed": 1, "lookalikes_mapped": 2})


class Sentences(unittest.TestCase):
    def test_splits_on_end_punctuation_and_lines(self):
        text = 'Hello there. "Quoted end." Next one!\n\nNew line\nLast'
        self.assertEqual([text[a:b] for a, b in sentence_spans(text)],
                         ["Hello there.", '"Quoted end."', "Next one!", "New line", "Last"])

    def test_does_not_split_inside_numbers_or_without_space(self):
        text = "Version 2.5 is out.It works"
        self.assertEqual([text[a:b] for a, b in sentence_spans(text)], ["Version 2.5 is out.It works"])


class FakeTokenizer:
    """One token per word; offsets are code-point indices like a fast tokenizer's."""
    cls_token_id, sep_token_id, pad_token_id = 1, 2, 0

    def __call__(self, text, add_special_tokens, return_offsets_mapping):
        assert add_special_tokens is False and return_offsets_mapping is True
        ids, offsets, pos = [], [], 0
        for word in text.split():
            start = text.index(word, pos)
            ids.append(10 + len(word))
            offsets.append((start, start + len(word)))
            pos = start + len(word)
        return {"input_ids": ids, "offset_mapping": offsets}


def fake_detector(logits_per_chunk):
    d = Detector(Path("/nonexistent"), device="cpu")
    d.tokenizer = FakeTokenizer()
    d.model = object()  # counts as loaded
    d.calls = []

    def score(chunks):
        d.calls.append([len(c) for c in chunks])
        return logits_per_chunk[: len(chunks)]

    d._score = score
    return d


class Analyze(unittest.TestCase):
    def test_single_chunk(self):
        d = fake_detector([(-2.0, 3.0)])
        r = d.analyze("one two three")
        self.assertEqual(d.calls, [[3]])
        self.assertEqual(r["input"], {"chars": 13, "words": 3, "tokens": 3,
                                      "normalization": {"changed": False, "invisible_chars_removed": 0, "lookalikes_mapped": 0}})
        (c,) = r["chunks"]
        self.assertEqual((c["char_start"], c["char_end"], c["tokens"]), (0, 13, 5))
        self.assertEqual(c["logits"], {"human": -2.0, "machine": 3.0})
        self.assertAlmostEqual(c["logit"], 5.0)
        self.assertAlmostEqual(c["probabilities"]["machine"] + c["probabilities"]["human"], 1.0)
        self.assertAlmostEqual(r["overall"]["logit"], 5.0)
        self.assertNotIn("normalized_text", r)
        self.assertEqual(r["model"]["repo"], "nakas/gpttrace-v8s-1b")
        json.dumps(r, allow_nan=False)  # must be sendable

    def test_long_text_is_chunked_and_token_weighted(self):
        text = " ".join(f"w{i}" for i in range(600))  # 600 tokens → chunks of 300 and 300
        d = fake_detector([(0.0, 10.0), (0.0, 0.0)])
        r = d.analyze(text)
        self.assertEqual(d.calls, [[300, 300]])
        self.assertEqual(r["chunking"]["chunks"], 2)
        self.assertAlmostEqual(r["overall"]["logit"], 5.0)
        first, second = r["chunks"]
        self.assertEqual(text[first["char_start"]:first["char_end"]].split()[0], "w0")
        self.assertEqual(text[second["char_start"]:second["char_end"]].split()[0], "w300")

    def test_reports_normalized_text(self):
        r = fake_detector([(0.0, 1.0)]).analyze("h\u200bi there")
        self.assertEqual(r["normalized_text"], "hi there")
        self.assertTrue(r["input"]["normalization"]["changed"])

    def test_rejects_empty_and_oversized(self):
        d = fake_detector([])
        for bad in ["", "   \n", None, "x" * (MAX_CHARS + 1)]:
            with self.assertRaises(ValueError):
                d.analyze(bad)

    def test_missing_model_is_reported(self):
        with self.assertRaises(RuntimeError) as ctx:
            Detector(Path("/nonexistent")).analyze("some text")
        self.assertIn("installer", str(ctx.exception))


class Explain(unittest.TestCase):
    def detector(self):
        """Score = number of "automaton" tokens in the chunk (as the machine logit).
        FakeTokenizer ids are 10 + word length, and no other word here has 9 letters."""
        d = fake_detector([])
        robot = 10 + len("automaton")

        def score(chunks):
            d.calls.append([len(c) for c in chunks])
            return [(0.0, float(sum(t == robot for t in c))) for c in chunks]

        d._score = score
        return d

    def test_each_sentence_gets_its_effect_on_the_score(self):
        text = "automaton automaton is here. Plain words. One automaton too."
        r = self.detector().explain(text)
        got = [(text[e["char_start"]:e["char_end"]], e["delta"]) for e in r["sentences"]]
        self.assertEqual(got, [("automaton automaton is here.", 2.0), ("Plain words.", 0.0), ("One automaton too.", 1.0)])
        self.assertEqual(r["chunks"], [{"index": 0, "logit": 3.0}])
        self.assertEqual(r["model_passes"], 4)  # the chunk + one per sentence

    def test_single_sentence_chunk_has_no_delta(self):
        r = self.detector().explain("Just automaton.")
        self.assertIsNone(r["sentences"][0]["delta"])
        json.dumps(r, allow_nan=False)


def frame(obj):
    body = json.dumps(obj).encode()
    return struct.pack("<I", len(body)) + body


def read_all(data):
    out, stream = [], io.BytesIO(data)
    while (msg := host.read_message(stream)) is not None:
        out.append(msg)
    return out


class Protocol(unittest.TestCase):
    def run_host(self, data, detector=None):
        stdout = io.BytesIO()
        host.serve(detector or fake_detector([(0.0, 4.0)] * 10), io.BytesIO(data), stdout)
        return read_all(stdout.getvalue())

    def test_detect_and_status_keep_ids(self):
        replies = self.run_host(frame({"id": 7, "type": "detect", "text": "hello there"}) + frame({"id": 8, "type": "status"})
                                + frame({"id": 9, "type": "explain", "text": "One. Two."}))
        self.assertEqual([r["id"] for r in replies], [7, 8, 9])
        self.assertEqual(len(replies[2]["result"]["sentences"]), 2)
        self.assertTrue(replies[0]["ok"])
        self.assertAlmostEqual(replies[0]["result"]["overall"]["logit"], 4.0)
        self.assertTrue(replies[1]["result"]["loaded"])

    def test_errors_are_replies_not_crashes(self):
        replies = self.run_host(frame({"id": 1, "type": "detect", "text": ""}) + frame({"id": 2, "type": "nope"}) + frame([1]))
        self.assertEqual([(r["id"], r["ok"]) for r in replies], [(1, False), (2, False), (None, False)])
        self.assertIn("no text", replies[0]["error"])

    def test_unexpected_exceptions_are_reported(self):
        d = fake_detector([])

        def boom(_chunks):
            raise MemoryError("out of memory")

        d._score = boom
        with contextlib.redirect_stderr(io.StringIO()):  # the host logs the traceback
            (reply,) = self.run_host(frame({"id": 3, "type": "detect", "text": "hi"}), d)
        self.assertEqual((reply["id"], reply["ok"]), (3, False))
        self.assertIn("out of memory", reply["error"])

    def test_bad_json_is_skipped(self):
        bad = struct.pack("<I", 5) + b"{nope"
        replies = self.run_host(bad + frame({"id": 4, "type": "status"}))
        self.assertEqual([(r["id"], r["ok"]) for r in replies], [(None, False), (4, True)])

    def test_bad_length_stops_the_host(self):
        replies = self.run_host(struct.pack("<I", 0) + frame({"id": 5, "type": "status"}))
        self.assertEqual(len(replies), 1)
        self.assertFalse(replies[0]["ok"])

    def test_oversized_response_becomes_an_error(self):
        encoded = host.encode_message({"id": 9, "ok": True, "result": "x" * (host.MAX_RESPONSE_BYTES + 1)})
        (reply,) = read_all(encoded)
        self.assertEqual((reply["id"], reply["ok"]), (9, False))


class Watchdog(unittest.TestCase):
    def make(self, timeout=600):
        now = [0.0]
        fired = []
        dog = host.IdleWatchdog(timeout, lambda: fired.append(now[0]), clock=lambda: now[0])
        return dog, now, fired

    def test_fires_after_the_idle_timeout(self):
        dog, now, fired = self.make()
        now[0] = 599
        self.assertFalse(dog.check())
        now[0] = 600
        self.assertTrue(dog.check())
        self.assertEqual(fired, [600])

    def test_each_request_restarts_the_clock(self):
        dog, now, fired = self.make()
        now[0] = 500
        dog.begin()
        dog.end()
        now[0] = 1000
        self.assertFalse(dog.check())
        now[0] = 1100
        self.assertTrue(dog.check())

    def test_never_fires_while_a_request_is_running(self):
        dog, now, fired = self.make()
        dog.begin()
        now[0] = 10_000  # a very slow check
        self.assertFalse(dog.check())
        dog.end()
        self.assertFalse(dog.check())
        self.assertEqual(fired, [])

    def test_serve_marks_requests_busy(self):
        dog, now, fired = self.make()
        seen = []

        class Spy:
            def status(self):
                seen.append(dog.busy)
                now[0] = 700  # the request itself takes a while
                return {}

        stdout = io.BytesIO()
        host.serve(Spy(), io.BytesIO(frame({"id": 1, "type": "status"})), stdout, dog)
        self.assertEqual(seen, [True])
        self.assertFalse(dog.busy)
        self.assertEqual(dog.last, 700)
        self.assertFalse(dog.check())

    def test_real_process_exits_when_idle(self):
        import subprocess
        env = {**os.environ, "CHROME_ROBOT_DETECTOR_IDLE_SECONDS": "0.5"}
        proc = subprocess.Popen([sys.executable, str(Path(host.__file__)), "--model-dir", "/nonexistent"],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        proc.stdin.write(frame({"id": 1, "type": "status"}))
        proc.stdin.flush()
        (reply,) = read_all(proc.stdout.read(4 + struct.unpack("<I", proc.stdout.peek(4)[:4])[0]))
        self.assertEqual(reply["id"], 1)
        self.assertEqual(proc.wait(timeout=10), 0)  # stdin still open: the watchdog ended it
        self.assertIn(b"idle", proc.stderr.read())
        proc.stdin.close()


if __name__ == "__main__":
    unittest.main()
