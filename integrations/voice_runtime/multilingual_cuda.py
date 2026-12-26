"""Keep Chatterbox Multilingual's fixed acoustic masks on the NVIDIA GPU."""
from contextlib import contextmanager

import torch


def fixed_attention_mask(inputs, masks, static_chunk_size, num_left_chunks, subsequent_mask):
    if static_chunk_size > 0:
        chunk = subsequent_mask(inputs.size(1), static_chunk_size, num_left_chunks, inputs.device)
        masks = masks & chunk.unsqueeze(0)
    # Native S3Gen turns every fully masked row on. A boolean reduction with
    # broadcasting preserves that behavior without a scalar read or indexing sync.
    return masks.logical_or_(~masks.any(dim=-1, keepdim=True))


@contextmanager
def acoustic_attention_masks(device):
    if not (torch.version.cuda and device.startswith('cuda:')):
        yield
        return

    from chatterbox.models.s3gen import decoder
    from chatterbox.models.s3gen.transformer import upsample_encoder
    from chatterbox.models.s3gen.utils import mask

    native = mask.add_optional_chunk_mask
    if decoder.add_optional_chunk_mask is not native or upsample_encoder.add_optional_chunk_mask is not native:
        yield
        return

    def attention(inputs, masks, dynamic, dynamic_left, decoding_chunk_size, static_chunk_size,
                  num_left_chunks, enable_full_context=True):
        if dynamic or masks.dtype != torch.bool or not masks.is_cuda:
            return native(inputs, masks, dynamic, dynamic_left, decoding_chunk_size, static_chunk_size,
                          num_left_chunks, enable_full_context)
        return fixed_attention_mask(inputs, masks, static_chunk_size, num_left_chunks, mask.subsequent_chunk_mask)

    # VoicePool owns one request at a time. Restore both import aliases even
    # when cancellation or a CUDA allocation failure interrupts decoding.
    decoder.add_optional_chunk_mask = upsample_encoder.add_optional_chunk_mask = attention
    try:
        yield
    finally:
        decoder.add_optional_chunk_mask = upsample_encoder.add_optional_chunk_mask = native
