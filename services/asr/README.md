# services/asr

The Rawi speech service: a FastAPI app deployed on Modal. It implements the
endpoints in [docs/contract.md](../../docs/contract.md).

This folder is an empty skeleton for now. The stub endpoints, the Modal app
and the deploy workflow are built in the speech service thread.

The model is chosen by the environment variable `RAWI_MODEL_ID`. The value
`stub` selects fixed fake captions.

## Run the tests

```bash
cd services/asr
uv sync
uv run pytest
```
