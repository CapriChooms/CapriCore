"""Recover a single low-confidence word spanning a hole in a TDT token alignment."""
import math
import numpy as np


def evidence(text, result):
    """Keep local decoder evidence only. No raw tokens are added to events or reports."""
    scores = getattr(result, 'ys_log_probs', None)
    if not scores or not text or len(text) > 64:
        return {}
    tokens, starts, lengths = result.tokens, result.timestamps, result.durations
    if not (len(scores) == len(tokens) == len(starts) == len(lengths)):
        return {}
    values = [score for score, token in zip(scores, tokens) if any(c.isalpha() for c in token)]
    if not values or not all(math.isfinite(v) and v <= 0 for v in values):
        return {}
    # Use the geometric mean so a longer alternative gains no length advantage.
    score = math.exp(sum(values) / len(values))
    if len(text.split()) != 1:
        return {'alignmentScore': score}
    if score >= .72 or not text.rstrip('.!?…').isalpha():
        return {}
    # At least four missing 80 ms frames *inside* the word. Silence
    # between words and a delayed punctuation token are not holes.
    gaps = []
    for i in range(1, len(tokens)):
        start = starts[i-1] + lengths[i-1]
        end = starts[i]
        if .319 <= end - start <= 1 and 0 <= start < end:
            left = ''.join(tokens[:i]).strip().casefold()
            right = ''.join(tokens[i:]).rstrip('.!?…').casefold()
            if min(len(left), len(right)) >= 2:
                gaps.append((round(start * 16000), round(end * 16000), left, right[:2]))
    if len(gaps) == 1:
        return {'alignmentHole': gaps[0], 'alignmentScore': score}
    return {}


def recover_collapsed(audio, original, decode, current):
    """Require a voiced hole, both lexical anchors, and independent matching decodes."""
    gap = original.get('alignmentHole')
    if not gap or len(audio) > 64000:
        return original
    start, end, left, right = gap
    if not 0 <= start < end <= len(audio):
        return original
    span = audio[start:end]
    frames = span[:len(span) // 320 * 320].reshape(-1, 320)
    voiced = np.sqrt(np.mean(frames * frames, axis=1)) > max(.002, .025 * np.max(np.abs(audio)))
    if np.count_nonzero(voiced) < 6:
        return original
    consensus = None
    # Shift the same unmodified audio by one and one-and-a-half frames.
    # A mismatch never substitutes a best guess or rewrites part of a command.
    for offset in (1280, 1920):
        if not current():
            return original
        alternative = decode(np.pad(audio, (offset, 0)))
        text = alternative['text']
        words = text.casefold().rstrip('.!?…').split()
        if (alternative.get('alignmentScore', 0) < max(.8, original['alignmentScore'] + .2) or
                not 3 <= len(words) <= 5 or not words[0].startswith(left) or right not in words[-1] or
                (consensus is not None and consensus != text)):
            return original
        consensus = text
    return dict(text=consensus, boundaries=[], liveRetry=True) if current() else original
