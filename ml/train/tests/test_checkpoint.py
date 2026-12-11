"""Saving a checkpoint and loading it back, including on a GPU.

CI has no GPU, so the first test plays the part of one: it hands
`load_checkpoint` the random number generator states the way `torch.load`
returns them when the file is read onto a GPU, and holds
`torch.cuda.set_rng_state_all` to the rule the real one enforces.
"""

from __future__ import annotations

import pytest
import torch

from rawi_train.checkpoint import load_checkpoint, save_checkpoint


class OnGpu(torch.Tensor):
    """Stands in for a tensor that `torch.load` placed on the GPU."""

    def cpu(self) -> torch.Tensor:
        return self.as_subclass(torch.Tensor)


def _model_and_optimizer(
    device: str = "cpu",
) -> tuple[torch.nn.Module, torch.optim.Optimizer]:
    model = torch.nn.Linear(4, 2).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.01)
    model(torch.ones(1, 4, device=device)).sum().backward()
    optimizer.step()
    return model, optimizer


def test_a_checkpoint_saved_on_a_gpu_resumes_on_a_gpu(tmp_path, monkeypatch):
    gpu_state = torch.arange(16, dtype=torch.uint8)
    restored: list[torch.Tensor] = []

    def set_rng_state_all(states):
        # The real function raises this for any state that is not on the CPU.
        for state in states:
            on_cpu = not isinstance(state, OnGpu) and state.device.type == "cpu"
            if not on_cpu or state.dtype != torch.uint8:
                raise TypeError("RNG state must be a torch.ByteTensor")
        restored.extend(states)

    real_load = torch.load

    def load_onto_gpu(*arguments, **options):
        # `map_location` moves every tensor in the file, these states included.
        assert options["map_location"] is not None
        extras = real_load(*arguments, **options)
        extras["torch_rng"] = extras["torch_rng"].as_subclass(OnGpu)
        extras["cuda_rng"] = [s.as_subclass(OnGpu) for s in extras["cuda_rng"]]
        return extras

    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.cuda, "device_count", lambda: 1)
    monkeypatch.setattr(torch.cuda, "get_rng_state_all", lambda: [gpu_state.clone()])
    monkeypatch.setattr(torch.cuda, "set_rng_state_all", set_rng_state_all)
    monkeypatch.setattr(torch, "load", load_onto_gpu)

    model, optimizer = _model_and_optimizer()
    checkpoint = save_checkpoint(tmp_path, 1, model, optimizer, {"epoch": 0})
    cpu_state = torch.get_rng_state()
    torch.rand(3)

    other_model, other_optimizer = _model_and_optimizer()
    state = load_checkpoint(checkpoint, other_model, other_optimizer)

    assert state["step"] == 1
    assert len(restored) == 1
    assert torch.equal(restored[0], gpu_state)
    assert torch.equal(torch.get_rng_state(), cpu_state)
    assert torch.equal(other_model.weight, model.weight)


def test_states_of_another_number_of_gpus_are_left_alone(tmp_path, monkeypatch):
    calls: list[object] = []
    two_gpus = [torch.zeros(16, dtype=torch.uint8), torch.ones(16, dtype=torch.uint8)]
    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.cuda, "device_count", lambda: 1)
    monkeypatch.setattr(torch.cuda, "get_rng_state_all", lambda: two_gpus)
    monkeypatch.setattr(torch.cuda, "set_rng_state_all", calls.append)

    model, optimizer = _model_and_optimizer()
    checkpoint = save_checkpoint(tmp_path, 1, model, optimizer, {"epoch": 0})
    load_checkpoint(checkpoint, model, optimizer)

    assert calls == []


@pytest.mark.skipif(not torch.cuda.is_available(), reason="needs a GPU")
def test_a_checkpoint_resumes_on_a_real_gpu(tmp_path):
    model, optimizer = _model_and_optimizer("cuda")
    checkpoint = save_checkpoint(tmp_path, 1, model, optimizer, {"epoch": 0})
    expected = torch.rand(3, device="cuda")

    load_checkpoint(checkpoint, model, optimizer)

    assert torch.equal(torch.rand(3, device="cuda"), expected)
