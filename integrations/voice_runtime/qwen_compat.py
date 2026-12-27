"""Checked compatibility edits for the Qwen TTS 0.1.1 wheel and Transformers 5.27.1."""
# SPDX-License-Identifier: GPL-3.0-only
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
import sys
import sysconfig
from tempfile import NamedTemporaryFile

from integrations.model_download import _regular_path

# Reviewed upstream wheel bytes and the corresponding adapted bytes. Only
# the dedicated, inference-only environment is eligible for these replacements.
TALKER = 'models/modeling_qwen3_tts.py'
CODEC = 'tokenizer_12hz/modeling_qwen3_tts_tokenizer_v2.py'
HASHES = {
    TALKER: (
        '25c42656bcf810f06ef6bc1839bd7083f3c8cfedac3a147c4060b4262b1c96a0',
        '0e456895bb6494c8ca7b403a6626c0d1c07c18c40100bf2e3d80438cfc823a12',
    ),
    CODEC: (
        '844e8dd8c0182ef9c6463c874631c22ef3c5a4fd1899dd657016164cc5379628',
        'c0f4f6d155d21aeebf92c12b85de35cb3b74c9517eb437c2822c7d708e547576',
    ),
}

# Transformers 5 moved the unscaled RoPE calculation into each model.
ROTARY = '''def default_rope(cfg, device):
            dim = getattr(cfg, "head_dim", None) or cfg.hidden_size // cfg.num_attention_heads
            theta = getattr(cfg, "rope_theta", None) or cfg.rope_parameters["rope_theta"]
            exponents = torch.arange(0, dim, 2, dtype=torch.float32, device=device) / dim
            return 1.0 / (theta ** exponents), 1.0
        self.rope_init_fn = default_rope if self.rope_type == "default" else ROPE_INIT_FUNCTIONS[self.rope_type]'''

# The Mimi encoder's layers were split into separate submodules. Without
# this mapping the loader silently initializes new random encoder weights.
TOKENIZER_ARGS = r'''            speech_tokenizer_dir,
            *model_args,
            key_mapping={
                r"^encoder\.encoder\.layers": "encoder.encoder.encoder_seanet.layers",
                r"^encoder\.encoder_transformer\.": "encoder.encoder.encoder_transformer.",
                r"^encoder\.downsample\.": "encoder.encoder.downsample.",
            },
            **{k: v for k, v in kwargs.items() if not k.startswith("_")},'''


def adapt(name, data):
    text = data.decode('utf-8')
    text = text.replace('self.rope_init_fn = ROPE_INIT_FUNCTIONS[self.rope_type]', ROTARY)
    text = text.replace('"input_embeds": inputs_embeds', '"inputs_embeds": inputs_embeds')
    text = text.replace('                "cache_position": cache_position,\n', '')
    if name == TALKER:
        text = text.replace('self.padding_idx = config.pad_token_id',
                            'self.padding_idx = getattr(config, "pad_token_id", None)')
        text = text.replace('input_embeds=inputs_embeds,', 'inputs_embeds=inputs_embeds,')
        text = text.replace('            cache_position=cache_position,\n'
                            '            past_key_values=past_key_values,\n'
                            '            position_ids=text_position_ids,',
                            '            past_key_values=past_key_values,\n'
                            '            position_ids=text_position_ids,')
        text = text.replace('            speech_tokenizer_dir,\n            *model_args,\n            **kwargs,',
                            TOKENIZER_ARGS)
    elif name == CODEC:
        # The new Mimi decoder owns these two read-only properties.
        text = text.replace('        self.upsample = None\n        self.decoder_transformer = None\n', '')
        text = text.replace('@check_model_inputs()\n    @auto_docstring', '@check_model_inputs')
    return ('# Modified by CapriCore for Transformers 5 inference.\n' + text).encode('utf-8')


def apply_compatibility(core, *, verify_only=False):
    pending = []
    for name, (original, patched) in HASHES.items():
        path = core / name
        _regular_path(path)
        data = path.read_bytes()
        digest = sha256(data).hexdigest()
        if digest == patched:
            continue
        if verify_only or digest != original:
            raise RuntimeError(f'Qwen compatibility check failed for {name}. Rebuild voice dependencies.')
        updated = adapt(name, data)
        if sha256(updated).hexdigest() != patched:
            raise RuntimeError(f'Unexpected Qwen compatibility output for {name}.')
        pending.append((path, updated))

    for path, updated in pending:
        with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
            stage = Path(tmp.name)
            tmp.write(updated)
        try:
            stage.replace(path)
        finally:
            stage.unlink(missing_ok=True)
    return len(pending)


def check_installation(root, *, verify_only=True):
    env = Path(sys.prefix).resolve()
    if env.parent != (root / '.runtime').resolve() or env.name not in (
        'qwen-tts-venv', 'qwen-tts-cuda-venv', 'qwen-tts-rocm-venv'
    ):
        raise RuntimeError('Qwen compatibility requires a dedicated voice environment.')
    site = Path(sysconfig.get_path('purelib'))
    if not site.resolve().is_relative_to(env) or version('qwen-tts') != '0.1.1' or version('transformers') != '5.27.1':
        raise RuntimeError('Unexpected Qwen speech packages.')
    apply_compatibility(site / 'qwen_tts/core', verify_only=verify_only)


if __name__ == '__main__':
    check_installation(Path(__file__).resolve().parents[2], verify_only=False)
