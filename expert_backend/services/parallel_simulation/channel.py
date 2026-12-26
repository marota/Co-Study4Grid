# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""One helper process as the server sees it: started, asked, ended."""
from __future__ import annotations

import os
import pickle
import subprocess
import sys
import tempfile
from typing import Any

from expert_backend.services.parallel_simulation.helper_count import ENV
from expert_backend.services.parallel_simulation.helper_process import PROTOCOL

# With the import path of this process: the same code, from wherever it runs
_COMMAND = ("import sys; sys.path[:] = sys.argv[1:]; "
            "from expert_backend.services.parallel_simulation.helper_process import main; main()")


class HelperError(Exception):
    """A question the helper could not answer. It is there for the next one."""


class Helper:
    """A process, its questions and answers, and the state it has reached."""

    def __init__(self) -> None:
        self.contingency: list[str] | None = None  # the last one it was told
        self.n_1: dict[str, Any] | None = None  # its state there, None when it has none
        self._process: subprocess.Popen | None = None
        self._ended = False
        self._errors = tempfile.TemporaryFile()

    def start(self) -> None:
        self._process = subprocess.Popen(
            [sys.executable, "-c", _COMMAND, *sys.path],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self._errors,
            env={**os.environ, ENV: "0"},  # no helpers of its own
            start_new_session=True,  # Ctrl+C in the terminal is for the server
        )
        if self._ended:  # meanwhile
            self._process.kill()

    def ask(self, method: str, *arguments: Any) -> Any:
        """The result of a method of ``helper_process.Study``.

        ``HelperError`` when that method failed; any other exception means that
        the process is lost.
        """
        assert self._process is not None and self._process.stdin and self._process.stdout
        try:
            packed = pickle.dumps(arguments, PROTOCOL)
        except Exception as e:
            raise HelperError(f"cannot be sent: {e}") from e
        pickle.dump((method, packed), self._process.stdin, PROTOCOL)
        self._process.stdin.flush()
        ok, result = pickle.load(self._process.stdout)
        if not ok:
            raise HelperError(result)
        return result

    def end(self) -> None:
        """End the process, whatever it is doing. It writes no file."""
        self._ended = True
        if self._process is not None:
            self._process.kill()

    def close(self) -> str:
        """End the process and let go of its pipes. Returns how it ended, for a log."""
        self.end()
        if self._process is None or self._errors.closed:
            return ""
        code = self._process.wait()
        for pipe in (self._process.stdin, self._process.stdout):
            try:
                if pipe is not None:
                    pipe.close()
            except OSError:
                pass  # a question it did not read
        with self._errors as errors:
            errors.seek(max(0, errors.seek(0, os.SEEK_END) - 2000))
            return f"exit code {code} {errors.read().decode(errors='replace')}".strip()
