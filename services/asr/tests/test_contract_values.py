"""Keeps the values in the code equal to the tables in docs/contract.md.

If the contract changes, these tests fail until the service follows, and the
other way round.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from fastapi.testclient import TestClient

from rawi_asr import config
from rawi_asr.app import create_app
from rawi_asr.errors import HTTP_STATUS, WS_CLOSE_CODE, ErrorCode

CONTRACT = (Path(__file__).parents[3] / "docs" / "contract.md").read_text("utf-8")


def section(heading: str) -> str:
    """The text of one `###` section of the contract."""
    start = CONTRACT.index(f"### {heading}")
    end = CONTRACT.find("\n## ", start)
    next_section = CONTRACT.find("\n### ", start + 1)
    stops = [position for position in (end, next_section) if position != -1]
    return CONTRACT[start : min(stops)]


def code_tables(text: str) -> list[dict[str, int]]:
    """Each table of `code | number | when` rows, as a code to number map."""
    tables: list[dict[str, int]] = []
    current: dict[str, int] = {}
    for line in text.splitlines():
        row = re.match(r"\| `(\w+)` \| (\d+) \|", line)
        if row:
            current[row.group(1)] = int(row.group(2))
        elif current:
            tables.append(current)
            current = {}
    if current:
        tables.append(current)
    return tables


def test_http_error_codes_match_the_contract():
    http_table, _ = code_tables(section("1.4 Errors"))
    assert {code.value: status for code, status in HTTP_STATUS.items()} == http_table
    # Every code is in at least one of the two tables.
    assert set(HTTP_STATUS) | set(WS_CLOSE_CODE) == set(ErrorCode)


def test_websocket_close_codes_match_the_contract():
    _, websocket_table = code_tables(section("1.4 Errors"))
    assert {
        code.value: close for code, close in WS_CLOSE_CODE.items()
    } == websocket_table


def test_accepted_audio_types_match_the_contract():
    text = section("1.2 POST /transcribe")
    accepted_line = next(line for line in text.splitlines() if "Accepted types" in line)
    assert set(re.findall(r"`(audio/[\w-]+)`", accepted_line)) == set(
        config.ACCEPTED_AUDIO_TYPES
    )


def test_transcribe_limits_match_the_contract():
    text = section("1.2 POST /transcribe")
    megabytes, seconds = re.search(
        r"at most (\d+) MB and at most (\d+) seconds", text
    ).groups()
    assert int(megabytes) * 1024 * 1024 == config.MAX_FILE_BYTES
    assert float(seconds) == config.MAX_CLIP_SECONDS


def test_stream_format_and_limit_match_the_contract():
    text = section("1.3 WebSocket /stream")
    assert (
        '{ "type": "start", "sample_rate": 16000, '
        '"encoding": "pcm_s16le", "channels": 1 }'
    ) in text
    assert config.STREAM_SAMPLE_RATE == 16000
    assert config.STREAM_ENCODING == "pcm_s16le"
    assert config.STREAM_CHANNELS == 1
    minutes = re.search(r"at most (\d+) minutes of audio", text).group(1)
    assert int(minutes) * 60 == config.MAX_STREAM_SECONDS


def test_health_example_is_what_the_stub_answers():
    example = re.search(r"```json\n(\{.*?\})\n```", section("1.1 GET /health"), re.S)
    client = TestClient(create_app(config.Settings(model_id="stub")))
    assert client.get("/health").json() == json.loads(example.group(1))
