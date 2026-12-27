"""Local, disposable Chatterbox conditioning. Never deserialize Python objects."""
import hashlib
import json
import os
import stat
import tempfile
from pathlib import Path

import torch

from .startup_cache import cache_dir, runtime_key


_LIMIT = 1024 * 1024
_T3 = ('speaker_emb', 'cond_prompt_speech_tokens', 'emotion_adv')
_GEN = ('prompt_token', 'prompt_token_len', 'prompt_feat', 'embedding')


def _validate(tensors):
    if set(tensors) != set(_T3 + _GEN):
        raise ValueError('Unexpected conditioning fields')
    tokens = tensors['prompt_token']
    speech = tensors['cond_prompt_speech_tokens']
    if not (tokens.ndim == speech.ndim == 2 and 0 < tokens.shape[1] <= 500
            and 0 < speech.shape[1] <= 375):
        raise ValueError('Invalid reference length')
    length = tokens.shape[1]
    shapes = {
        'speaker_emb': (1, 256), 'cond_prompt_speech_tokens': (1, speech.shape[1]),
        'emotion_adv': (1, 1, 1), 'prompt_token': (1, length),
        'prompt_token_len': (1,), 'prompt_feat': (1, 2 * length, 80), 'embedding': (1, 192),
    }
    for key, shape in shapes.items():
        value = tensors[key]
        if tuple(value.shape) != shape:
            raise ValueError('Invalid conditioning shape')
        if key in ('prompt_token', 'cond_prompt_speech_tokens', 'prompt_token_len'):
            if value.dtype != torch.long or value.min() < 0 or value.max() >= 6561:
                raise ValueError('Invalid reference tokens')
        elif value.dtype != torch.float32 or not torch.isfinite(value).all():
            raise ValueError('Invalid reference features')
    if tensors['prompt_token_len'].item() != length or tensors['emotion_adv'].item() != 0.5:
        raise ValueError('Inconsistent reference data')


class ReferenceCache:
    """Keep one slot per character and backend, independent of the model installation."""
    def __init__(self, root, character, backend, profile, model, options):
        self.backend = backend
        slot = hashlib.sha256(f'{character}/{backend}'.encode()).hexdigest()[:16]
        self.path = cache_dir(root, 'references') / (slot + '.bin')
        identity = [1, runtime_key(), character, backend, profile, model, options]
        self.key = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).digest()

    def restore(self, engine):
        from safetensors.torch import load
        from chatterbox.models.t3.modules.cond_enc import T3Cond
        if self.path.is_symlink() or not stat.S_ISREG(self.path.lstat().st_mode):
            return False
        with self.path.open('rb') as stream:
            data = stream.read(_LIMIT + 1)
        if (len(data) > _LIMIT or data[:32] != self.key
                or data[32:64] != hashlib.sha256(data[64:]).digest()):
            return False
        tensors = load(data[64:])
        _validate(tensors)
        if self.backend == 'turbo':
            from chatterbox.tts_turbo import Conditionals
        else:
            from chatterbox.mtl_tts import Conditionals
        t3 = T3Cond(**{key: tensors[key] for key in _T3})
        gen = {key: tensors[key] for key in _GEN}
        engine.conds = Conditionals(t3, dict(gen, prompt_feat_len=None))
        return True

    def store(self, conds):
        from safetensors.torch import save
        if (set(conds.gen) != {*_GEN, 'prompt_feat_len'} or conds.gen['prompt_feat_len'] is not None
                or {k for k, v in vars(conds.t3).items() if v is not None} != set(_T3)):
            return
        tensors = {key: getattr(conds.t3, key) for key in _T3}
        tensors.update({key: conds.gen[key] for key in _GEN})
        _validate(tensors)
        payload = save({k: v.detach().cpu().contiguous() for k, v in tensors.items()})
        if len(payload) + 64 > _LIMIT:
            return
        stream = tempfile.NamedTemporaryFile(dir=self.path.parent, delete=False)
        temp = Path(stream.name)
        try:
            with stream:
                stream.write(self.key + hashlib.sha256(payload).digest() + payload)
            os.replace(temp, self.path)
        finally:
            temp.unlink(missing_ok=True)


def prepare_cached_reference(engine, reference, *, root, character, backend, profile, model, **options):
    """Called only after the model, voice pack and reference have been verified."""
    from .reference_memory import prepare_reference
    cache = None
    hit = False
    try:
        cache = ReferenceCache(root, character, backend, profile, model, options)
        hit = cache.restore(engine)
    except Exception:
        # A missing, incompatible or damaged cache must never block normal synthesis.
        pass
    result = prepare_reference(engine, None if hit else str(reference), **options)
    if not hit and cache is not None:
        try:
            cache.store(engine.conds)
        except Exception:
            pass
    return dict(result, referenceCacheHit=hit)
