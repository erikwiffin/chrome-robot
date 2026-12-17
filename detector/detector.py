"""AI-text detection with GPTTrace's Ettin-1B v8s classifier.

The model (a ModernBERT-style encoder) reads at most 512 tokens and returns
two logits, [human, machine]. Longer texts are split into near-equal chunks
of at most 512 tokens, each chunk is scored on its own, and the document
score is the token-weighted mean of the chunk logits.

This module reports what the model says and nothing more. Turning the logit
into a verdict (with the model card's calibrated thresholds) happens in the
extension, so every number shown there can be traced back to this output.

torch and transformers are imported only when the model loads, so the pure
helpers here can be tested without them.
"""
from __future__ import annotations

import math
import os
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from normalize import _invisible, normalize_text

MODEL_REPO = "nakas/gpttrace-v8s-1b"
MODEL_REVISION = "80ab78ad0a5a7072ac91cbc72904e6b1ee0c8cc1"
LABELS = ("human", "machine")
MAX_TOKENS = 512  # what the model was trained on, special tokens included
MAX_CHARS = 200_000  # about 40k words; keeps responses well under Chrome's 1 MB limit
BATCH_SIZE = 8
MAX_EXPLAIN_SENTENCES = 400  # one model pass each

# A break is the whitespace after sentence-ending punctuation (and any closing
# quote or bracket), or a line break.
SENTENCE_BREAK = re.compile(r"(?:(?<=[.!?\u2026])|(?<=[.!?\u2026][\"'\u201d\u2019)\]]))\s+|\n\s*")


def plan_chunks(n_tokens: int, budget: int = MAX_TOKENS - 2) -> List[Tuple[int, int]]:
    """Split n_tokens content tokens into the fewest chunks of at most
    `budget` tokens, all close to the same size (so no chunk is a short,
    unreliable tail). Returns half-open (start, end) token ranges."""
    if n_tokens <= 0:
        return []
    count = math.ceil(n_tokens / budget)
    size = math.ceil(n_tokens / count)
    return [(start, min(start + size, n_tokens)) for start in range(0, n_tokens, size)]


def sentence_spans(text: str) -> List[Tuple[int, int]]:
    """Character spans of the sentences (and lines) in text, whitespace trimmed."""
    spans, start = [], 0
    for m in [*SENTENCE_BREAK.finditer(text), None]:
        end = m.start() if m else len(text)
        piece = text[start:end]
        if piece.strip():
            lead = len(piece) - len(piece.lstrip())
            spans.append((start + lead, start + len(piece.rstrip())))
        if m:
            start = m.end()
    return spans


def describe_normalization(original: str, normalized: str) -> Dict[str, Any]:
    """What normalize_text changed: invisible characters it removed and
    lookalike letters it mapped to Latin (a one-for-one substitution)."""
    visible = "".join(c for c in original if not _invisible(c))
    mapped = sum(a != b for a, b in zip(visible, normalized)) if len(visible) == len(normalized) else None
    return {
        "changed": original != normalized,
        "invisible_chars_removed": len(original) - len(visible),
        "lookalikes_mapped": mapped,
    }


def softmax2(a: float, b: float) -> Tuple[float, float]:
    m = max(a, b)
    ea, eb = math.exp(a - m), math.exp(b - m)
    return ea / (ea + eb), eb / (ea + eb)


def pick_device(torch: Any) -> str:
    wanted = os.environ.get("CHROME_ROBOT_DETECTOR_DEVICE")
    if wanted:
        return wanted
    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def cached_model_dir() -> Optional[Path]:
    """The model's folder in the Hugging Face cache (HF_HUB_CACHE or HF_HOME,
    else ~/.cache/huggingface/hub), or None if this revision isn't there.
    Never touches the network."""
    from huggingface_hub import snapshot_download
    from huggingface_hub.errors import LocalEntryNotFoundError

    try:
        snapshot = snapshot_download(MODEL_REPO, revision=MODEL_REVISION, allow_patterns=["model/*"], local_files_only=True)
    except LocalEntryNotFoundError:
        return None
    return Path(snapshot) / "model"


class Detector:
    def __init__(self, model_dir: Optional[Path] = None, device: Optional[str] = None):
        """model_dir overrides the Hugging Face cache (for development)."""
        self._model_dir = Path(model_dir) if model_dir else None
        self.device = device
        self.tokenizer: Any = None
        self.model: Any = None
        self.load_ms: Optional[float] = None
        self.versions: Dict[str, str] = {}

    @property
    def model_dir(self) -> Optional[Path]:
        if self._model_dir is None:
            self._model_dir = cached_model_dir()
        return self._model_dir

    def model_present(self) -> bool:
        return self.model_dir is not None and (self.model_dir / "config.json").exists()

    @property
    def loaded(self) -> bool:
        return self.model is not None

    def load(self) -> None:
        if self.loaded:
            return
        if not self.model_present():
            raise RuntimeError(
                f"{MODEL_REPO}@{MODEL_REVISION[:8]} isn't in the Hugging Face cache ({self.model_dir or 'not found'}). "
                "Run the detector installer again."
            )
        t0 = time.perf_counter()
        import torch
        import transformers
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        device = self.device or pick_device(torch)
        tokenizer = AutoTokenizer.from_pretrained(self.model_dir)
        model = AutoModelForSequenceClassification.from_pretrained(self.model_dir, dtype=torch.float32)
        self.model = model.to(device).eval()
        self.tokenizer = tokenizer
        self.device = device
        self.versions = {"torch": torch.__version__, "transformers": transformers.__version__}
        self.load_ms = (time.perf_counter() - t0) * 1000

    def status(self) -> Dict[str, Any]:
        return {
            "model": self.model_info(),
            "loaded": self.loaded,
            "model_present": self.model_present(),
            "model_dir": str(self.model_dir) if self.model_dir else None,
        }

    def model_info(self) -> Dict[str, Any]:
        return {
            "repo": MODEL_REPO,
            "revision": MODEL_REVISION,
            "labels": list(LABELS),
            "max_tokens": MAX_TOKENS,
            "device": self.device,
            "dtype": "float32",
            **self.versions,
        }

    @staticmethod
    def _validate(text: Any) -> None:
        if not isinstance(text, str) or not text.strip():
            raise ValueError("There is no text to check.")
        if len(text) > MAX_CHARS:
            raise ValueError(f"The selection is too long ({len(text):,} characters; the limit is {MAX_CHARS:,}).")

    def _prepare(self, text: str) -> Tuple[str, List[int], List[Tuple[int, int]], List[Tuple[int, int]]]:
        # The v8s repo's normalize.py leaves typography folding off; pass it
        # explicitly so a stray GT_NORM_TYPO in the environment can't change it.
        normalized = normalize_text(text, typography=False)
        enc = self.tokenizer(normalized, add_special_tokens=False, return_offsets_mapping=True)
        ids: List[int] = enc["input_ids"]
        offsets: List[Tuple[int, int]] = enc["offset_mapping"]
        if not ids:
            raise ValueError("There is no text to check.")
        return normalized, ids, offsets, plan_chunks(len(ids))

    def analyze(self, text: str) -> Dict[str, Any]:
        self._validate(text)
        just_loaded = not self.loaded
        self.load()
        t0 = time.perf_counter()
        normalized, ids, offsets, spans = self._prepare(text)
        t1 = time.perf_counter()

        rows = self._score([ids[s:e] for s, e in spans])
        t2 = time.perf_counter()

        chunks = []
        for i, ((s, e), (h, m)) in enumerate(zip(spans, rows)):
            p_human, p_machine = softmax2(h, m)
            chunks.append({
                "index": i,
                "token_start": s,
                "token_end": e,
                "tokens": e - s + 2,  # with [CLS] and [SEP]
                "char_start": offsets[s][0],
                "char_end": offsets[e - 1][1],
                "logits": {"human": h, "machine": m},
                "logit": m - h,
                "probabilities": {"human": p_human, "machine": p_machine},
            })
        weights = [c["token_end"] - c["token_start"] for c in chunks]
        mean_logit = sum(c["logit"] * w for c, w in zip(chunks, weights)) / sum(weights)

        result: Dict[str, Any] = {
            "model": self.model_info(),
            "input": {
                "chars": len(text),
                "words": len(normalized.split()),
                "tokens": len(ids),
                "normalization": describe_normalization(text, normalized),
            },
            "chunking": {
                "chunks": len(chunks),
                "max_tokens_per_chunk": MAX_TOKENS,
                "aggregation": "token-weighted mean of chunk logits",
            },
            "overall": {"logit": mean_logit, "p_machine": 1 / (1 + math.exp(-mean_logit))},
            "chunks": chunks,
            "timing_ms": {
                "model_load": self.load_ms if just_loaded else 0,
                "tokenize": (t1 - t0) * 1000,
                "inference": (t2 - t1) * 1000,
            },
        }
        if normalized != text:
            result["normalized_text"] = normalized
        return result

    def explain(self, text: str) -> Dict[str, Any]:
        """Which sentences drive the score: each sentence is removed from its
        chunk and the chunk scored again. delta = chunk logit - logit without
        the sentence, so a positive delta means the sentence pushes the score
        towards AI. Offsets are code points in the normalized text, as in
        analyze()."""
        self._validate(text)
        self.load()
        t0 = time.perf_counter()
        normalized, ids, offsets, spans = self._prepare(text)
        t1 = time.perf_counter()

        # Each token belongs to the sentence holding its last character.
        sents = sentence_spans(normalized)
        owner, j = [], 0
        for start, end in offsets:
            pos = max(start, end - 1)
            while j < len(sents) - 1 and pos >= sents[j][1]:
                j += 1
            owner.append(j)

        variants: List[List[int]] = [ids[s:e] for s, e in spans]  # the chunks themselves first
        entries = []
        for c, (s, e) in enumerate(spans):
            for k in sorted(set(owner[s:e])):
                if len(entries) >= MAX_EXPLAIN_SENTENCES:
                    break
                keep = [ids[i] for i in range(s, e) if owner[i] != k]
                removed = (e - s) - len(keep)
                entry = {"index": len(entries), "chunk": c, "char_start": sents[k][0], "char_end": sents[k][1], "tokens": removed}
                if keep:  # a chunk that is one sentence has nothing to compare against
                    entry["variant"] = len(variants)
                    variants.append(keep)
                entries.append(entry)

        rows = self._score(variants)
        chunk_logits = [m - h for h, m in rows[:len(spans)]]
        for entry in entries:
            v = entry.pop("variant", None)
            without = rows[v][1] - rows[v][0] if v is not None else None
            entry["logit_without"] = without
            entry["delta"] = chunk_logits[entry["chunk"]] - without if without is not None else None
        t2 = time.perf_counter()

        return {
            "method": "occlusion: each sentence is removed from its chunk and the chunk is scored again",
            "sentences": entries,
            "chunks": [{"index": i, "logit": lg} for i, lg in enumerate(chunk_logits)],
            "truncated": len(entries) >= MAX_EXPLAIN_SENTENCES and len(set(owner)) > MAX_EXPLAIN_SENTENCES,
            "model_passes": len(variants),
            "timing_ms": {"tokenize": (t1 - t0) * 1000, "inference": (t2 - t1) * 1000},
        }

    def _score(self, chunks: Sequence[List[int]]) -> List[Tuple[float, float]]:
        import torch

        cls, sep, pad = self.tokenizer.cls_token_id, self.tokenizer.sep_token_id, self.tokenizer.pad_token_id
        out: List[Tuple[float, float]] = []
        with torch.inference_mode():
            for i in range(0, len(chunks), BATCH_SIZE):
                batch = [[cls, *c, sep] for c in chunks[i:i + BATCH_SIZE]]
                width = max(len(b) for b in batch)
                input_ids = torch.tensor([b + [pad] * (width - len(b)) for b in batch], device=self.device)
                mask = torch.tensor([[1] * len(b) + [0] * (width - len(b)) for b in batch], device=self.device)
                logits = self.model(input_ids=input_ids, attention_mask=mask).logits.float().cpu().tolist()
                out.extend((row[0], row[1]) for row in logits)
        return out
