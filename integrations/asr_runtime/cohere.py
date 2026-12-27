"""Offline Cohere Transcribe 2, using the same final-utterance protocol as Parakeet."""
import hashlib
import json
import math
import os
from pathlib import PurePosixPath


COHERE_MODELS = frozenset({'cohere-transcribe-2.0', 'cohere-transcribe-2.0-nano'})


def cohere_spec(root, model_id):
    catalog = json.loads((root / 'config/asr-model-catalog.json').read_text(encoding='utf-8'))
    if catalog.get('schemaVersion') != 1 or model_id not in COHERE_MODELS:
        raise ValueError('Invalid Cohere recognition model')
    return next(model for model in catalog['models'] if model['id'] == model_id)


def verified_cohere_folder(root, spec):
    folder = (root / spec['directory']).resolve()
    speech = root / 'data/speech'
    if folder == speech or not folder.is_relative_to(speech):
        raise ValueError('Cohere speech model must stay inside data/speech')
    for item in spec['files']:
        relative = PurePosixPath(item['file'])
        if relative.is_absolute() or any(
                piece in {'.', '..'} or '\\' in piece or ':' in piece for piece in relative.parts):
            raise ValueError('Invalid Cohere model filename')
        path = folder / relative
        if path.resolve() != path or not path.is_file() or path.stat().st_size != item['bytes']:
            raise ValueError('Cohere speech model is missing or incomplete')
        with path.open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != item['sha256']:
                raise ValueError('Cohere speech model checksum mismatch')
    return folder


def aligned_boundaries(text, chunks, sample_count):
    """Keep offsets tied to the exact returned text, including CJK and apostrophes."""
    cursor, boundaries = 0, []
    for chunk in chunks:
        token = chunk['text']
        offset = text.find(token, cursor)
        if not token or offset < cursor or text[cursor:offset].strip():
            return []
        start, end = chunk['timestamp']
        if not math.isfinite(start) or not math.isfinite(end) or not 0 <= start < end:
            return []
        begin = min(sample_count, round(start * 16000))
        finish = min(sample_count, round(end * 16000))
        if begin >= finish:
            return []
        cursor = offset + len(token)
        boundaries.append(dict(start=offset, end=cursor, startSample=begin, endSample=finish))
    # An unaligned tail may be part of the command. Do not remove it with a wake prefix.
    return boundaries if not text[cursor:].strip() else []


def inference_device(torch, safe_startup):
    """CUDA availability may be true even when the worker cannot see a device."""
    cuda = torch.cuda
    if not safe_startup:
        try:
            if cuda.is_available() and cuda.device_count() > 0:
                return 'cuda', torch.bfloat16 if cuda.is_bf16_supported() else torch.float16
        except (AssertionError, RuntimeError):
            # A device may disappear between enumeration and capability lookup.
            pass
    return 'cpu', torch.float32


class CohereRecognizer:
    def __init__(self, config, root, wake_engine_factory):
        folder = verified_cohere_folder(root, config['cohereModel'])
        os.environ['HF_HUB_OFFLINE'] = '1'
        os.environ['HF_HUB_DISABLE_PROGRESS_BARS'] = '1'
        import torch
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor
        from transformers.utils import logging

        logging.disable_progress_bar()

        self.torch = torch
        self.language = config['cohereLanguage']
        self.wake_engine_factory = wake_engine_factory
        self.wake_engine = None
        torch.set_num_threads(config['cpuThreads'])
        self.processor = AutoProcessor.from_pretrained(
            folder, local_files_only=True, trust_remote_code=False)
        self.provider, self.dtype = inference_device(torch, config['safeStartup'])

        def load():
            return AutoModelForSpeechSeq2Seq.from_pretrained(
                folder, local_files_only=True, trust_remote_code=False, use_safetensors=True,
                dtype=self.dtype, attn_implementation='sdpa').to(self.provider).eval()

        try:
            self.model = load()
            return
        except torch.OutOfMemoryError:
            if self.provider != 'cuda':
                raise
        self.provider, self.dtype = 'cpu', torch.float32
        torch.cuda.empty_cache()
        self.model = load()

    def recognize(self, pcm, *, wake=False, addressed=False, wake_character='capri'):
        if wake:
            if self.wake_engine is None:
                self.wake_engine = self.wake_engine_factory()
            return self.wake_engine.recognize(pcm, wake=True, wake_character=wake_character)
        with self.torch.inference_mode():
            inputs = self.processor.apply_transcription_request(
                pcm, language=self.language).to(self.provider, dtype=self.dtype)
            output = self.model.generate(**inputs, return_alignment_logits=True)
            segments = self.processor.decode(output.sequences, skip_special_tokens=True)
            text = self.processor.decode(
                output.sequences, audio_chunk_index=inputs['audio_chunk_index'], skip_special_tokens=True)[0]
            text = ' '.join(text.split())
            if len(text) > 4096:
                raise ValueError('Final transcript exceeds limit')
            if not text:
                return dict(text='', boundaries=[])
            words = self.processor.align_word_timestamps(
                segments, output.alignment_logits, inputs['attention_mask'],
                language=self.language, audio_chunk_index=inputs['audio_chunk_index'])[0]['chunks']
        return dict(text=text, boundaries=aligned_boundaries(text, words, len(pcm)))

    def transcribe(self, pcm):
        return self.recognize(pcm)['text']

    def close(self):
        self.model = None
        self.wake_engine = None
        if self.provider == 'cuda':
            self.torch.cuda.empty_cache()
