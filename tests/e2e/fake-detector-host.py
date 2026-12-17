"""Stand-in detector host for the e2e test: the real protocol and result
assembly (detector/host.py, detector/detector.py) with a fake tokenizer and
a fixed score instead of the 4 GB model."""
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2] / "detector"
sys.path.insert(0, str(root))

import host  # noqa: E402
from test_detector import fake_detector  # noqa: E402

sys.stdout = sys.stderr
host.serve(fake_detector([(-1.0, 11.5)] * 100), sys.stdin.buffer, sys.__stdout__.buffer)
