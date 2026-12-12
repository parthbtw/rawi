"""Both real architectures, as tiny random models, through their adapters."""

from __future__ import annotations

import dataclasses

import pytest
import torch

from rawi_train.adapters import ADAPTERS, load_adapter
from rawi_train.config import BASES


@pytest.fixture
def adapter(tiny_models, base_key):
    return load_adapter(BASES[base_key].kind, tiny_models[base_key])


def test_each_base_has_an_adapter():
    assert {base.kind for base in BASES.values()} == set(ADAPTERS)


def test_master_weights_are_32_bit_and_every_weight_is_trainable(adapter):
    parameters = list(adapter.model.parameters())
    assert {parameter.dtype for parameter in parameters} == {torch.float32}
    assert all(parameter.requires_grad for parameter in parameters)


def test_a_training_batch_gives_a_loss_with_gradients(adapter, clips):
    batch = adapter.train_batch(clips[:3])
    assert batch["labels"].shape[0] == 3
    assert batch["input_features"].shape[0] == 3
    loss = adapter.loss(batch)
    assert loss.ndim == 0 and torch.isfinite(loss)
    loss.backward()
    with_gradient = sum(
        parameter.grad is not None and bool(parameter.grad.abs().sum() > 0)
        for parameter in adapter.model.parameters()
    )
    assert with_gradient > 10


def test_labels_cover_the_transcript_and_its_end_token_only(adapter, clips):
    tokenizer = adapter.processor.tokenizer
    short, long = clips[3], clips[2]
    assert len(short.text) < len(long.text)
    labels = adapter.train_batch([short, long])["labels"]
    for row, clip in zip(labels, (short, long), strict=True):
        kept = row[row != -100]
        assert kept[-1].item() == tokenizer.eos_token_id
        decoded = tokenizer.decode(kept, skip_special_tokens=True)
        assert decoded.strip() == clip.text
    # The shorter transcript is padded, and padding is ignored by the loss.
    assert (labels[0] == -100).sum() > (labels[1] == -100).sum()


def test_transcribe_returns_one_text_per_clip(adapter, clips):
    adapter.model.eval()
    texts = adapter.transcribe([clip.audio for clip in clips[:2]], max_new_tokens=4)
    assert len(texts) == 2
    assert all(isinstance(text, str) for text in texts)


def test_a_saved_adapter_loads_again_with_the_same_weights(adapter, tmp_path):
    adapter.save(tmp_path / "saved")
    again = load_adapter(adapter.kind, tmp_path / "saved")
    before = dict(adapter.model.named_parameters())
    for name, parameter in again.model.named_parameters():
        assert torch.equal(parameter, before[name]), name
    assert type(again.processor) is type(adapter.processor)


def test_whisper_refuses_a_transcript_longer_than_its_limit(tiny_models, clips):
    adapter = load_adapter("whisper", tiny_models["whisper-large-v3"])
    too_long = dataclasses.replace(clips[0], text="word " * 600)
    with pytest.raises(ValueError, match="token limit"):
        adapter.train_batch([too_long])


def test_whisper_checkpoints_default_to_arabic_transcription(tiny_models):
    adapter = load_adapter("whisper", tiny_models["whisper-large-v3"])
    assert adapter.model.generation_config.language == "ar"
    assert adapter.model.generation_config.task == "transcribe"
    prefix = adapter.processor.tokenizer.convert_ids_to_tokens(
        adapter.processor.tokenizer("x").input_ids[:4]
    )
    assert prefix == [
        "<|startoftranscript|>",
        "<|ar|>",
        "<|transcribe|>",
        "<|notimestamps|>",
    ]


def test_a_clip_with_no_speech_is_labelled_with_the_end_token_alone(adapter, clips):
    tokenizer = adapter.processor.tokenizer
    silent = dataclasses.replace(clips[0], text="")
    batch = adapter.train_batch([clips[2], silent])
    spoken, quiet = batch["labels"]
    # The spoken clip is labelled as it would be without the silent one.
    alone = adapter.train_batch([clips[2]])["labels"][0]
    assert spoken[spoken != -100].tolist() == alone[alone != -100].tolist()
    kept = quiet[quiet != -100]
    assert tokenizer.decode(kept, skip_special_tokens=True).strip() == ""
    assert kept[-1].item() == tokenizer.eos_token_id
    if adapter.kind == "cohere_asr_v2":
        # Nothing but the end token, at the place of the first word.
        assert kept.tolist() == [tokenizer.eos_token_id]
        first = int((spoken != -100).nonzero()[0])
        assert int((quiet != -100).nonzero()[0]) == first
        after_prompt = batch["decoder_input_ids"][1, first + 1 :]
        assert set(after_prompt.tolist()) <= {tokenizer.pad_token_id}
    loss = adapter.loss(batch)
    assert torch.isfinite(loss)
    # A batch of silent clips alone trains too.
    assert torch.isfinite(adapter.loss(adapter.train_batch([silent, silent])))
