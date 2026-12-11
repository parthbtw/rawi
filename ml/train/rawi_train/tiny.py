"""Builds tiny random versions of the base models for tests and dry runs.

A tiny model has the real architecture and the real processor of its base,
with a few layers of a few dozen units. It trains in milliseconds on a CPU,
so the whole pipeline can run in CI. Only the small processor and config
files of the base are downloaded, never its weights.
"""

from __future__ import annotations

from pathlib import Path

import torch

from rawi_train.config import BaseSpec

_SMALL_FILES = ["*.json", "*.jinja", "*.txt", "alignment_tokenizer/*"]
_SKIPPED_FILES = ["*.safetensors", "*.bin", "*.msgpack", "tests/*", "assets/*"]


def _shrink_cohere(config: dict) -> None:
    config["encoder_config"].update(
        hidden_size=64,
        num_hidden_layers=2,
        intermediate_size=64,
        subsampling_conv_channels=8,
    )
    config["decoder_config"].update(
        hidden_size=64,
        num_hidden_layers=2,
        head_dim=8,
        intermediate_size=64,
        encoder_hidden_size=64,
    )
    config["alignment_head_config"].update(
        word_timestamp_layer=0, word_boundary_layer=1, hidden_size=8
    )


def _shrink_whisper(config: dict) -> None:
    config.update(
        d_model=32,
        encoder_layers=2,
        decoder_layers=2,
        encoder_attention_heads=2,
        decoder_attention_heads=2,
        encoder_ffn_dim=64,
        decoder_ffn_dim=64,
    )


_SHRINKERS = {"cohere_asr_v2": _shrink_cohere, "whisper": _shrink_whisper}


def build_tiny(
    base: BaseSpec, folder: Path, seed: int = 0, token: str | None = None
) -> Path:
    """Save a tiny random model of `base` in `folder` and return the folder."""
    from huggingface_hub import snapshot_download
    from transformers import (
        AutoConfig,
        AutoModelForSpeechSeq2Seq,
        AutoProcessor,
        GenerationConfig,
    )

    files = snapshot_download(
        base.model_id,
        revision=base.revision,
        allow_patterns=_SMALL_FILES,
        ignore_patterns=_SKIPPED_FILES,
        token=token,
    )
    real = AutoConfig.from_pretrained(files)
    shrunk = real.to_dict()
    _SHRINKERS[base.kind](shrunk)
    shrunk["dtype"] = "float32"
    shrunk.pop("torch_dtype", None)
    torch.manual_seed(seed)
    model = AutoModelForSpeechSeq2Seq.from_config(type(real).from_dict(shrunk))
    # Language and task tokens for generation are in the base's own file.
    model.generation_config = GenerationConfig.from_pretrained(files)
    folder.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(folder)
    AutoProcessor.from_pretrained(files).save_pretrained(folder)
    return folder
