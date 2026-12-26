# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""The JSON text of the large responses: what ``jsonable_encoder`` gives, without
going through the values ``json`` writes by itself."""

import datetime
import gzip
import json
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel

from expert_backend.services import gzip_response
from expert_backend.services.gzip_response import maybe_gzip_json, maybe_gzip_svg_text


class _Row(BaseModel):
    name: str
    loading: float | None = None


NATIVE = {
    "flow_deltas": {"L1": {"delta": -12.5, "category": "negative", "flip_arrow": False}},
    "branch_loading": {"L1": [98.2, None]}, "lines": ["Poste à élève", "é"], "nothing": {}, "ratio": 1e-09,
}


def _request(accept=""):
    return SimpleNamespace(headers={"accept-encoding": accept})


def _reference(payload) -> bytes:
    return json.dumps(jsonable_encoder(payload), separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def test_same_text_as_through_the_encoder():
    payload = {**NATIVE, "row": _Row(name="L1"), "rows": [_Row(name="L2", loading=0.5)],
               "day": datetime.date(2026, 1, 14), "pair": (1, 2), "nan": float("nan"), "ids": {1: True, None: 2}}
    assert maybe_gzip_json(payload, _request()).body == _reference(payload)


def test_plain_values_do_not_go_through_the_encoder():
    with patch.object(gzip_response, "jsonable_encoder", side_effect=AssertionError("called")):
        assert maybe_gzip_json(NATIVE, _request()).body == _reference(NATIVE)


def test_the_diagram_line_is_the_same_text():
    diagram = {**NATIVE, "row": _Row(name="L1"), "svg": "<svg/>"}
    header, svg = maybe_gzip_svg_text(diagram, _request()).body.split(b"\n", 1)
    assert header == _reference({k: v for k, v in diagram.items() if k != "svg"})
    assert svg == b"<svg/>"
    assert "svg" in diagram  # the caller's own payload is left alone


def test_a_large_payload_is_compressed_when_the_client_takes_it():
    payload = {"lines": [f"L{i}" for i in range(5000)]}
    response = maybe_gzip_json(payload, _request("gzip, br"))
    assert response.headers["content-encoding"] == "gzip"
    assert gzip.decompress(response.body) == _reference(payload)
