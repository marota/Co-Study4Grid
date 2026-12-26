# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""How many helper processes to run beside the server.

Each one holds its own copy of the study: 0.5 GB on the French 225/400 kV grid
(1,990 branches), 0.9 GB on the pan-European one (7,853), 1 GB on the MATPOWER
one (9,037) after eight contingencies. A bit more is counted here.
"""
from __future__ import annotations

import logging
import os
from collections.abc import Mapping

from expert_backend.gateway.capacity import MB, read_cgroup_limit_mb, read_total_memory_mb

logger = logging.getLogger(__name__)

# "auto" (or unset), or a number: 0 leaves every simulation to the server.
ENV = "COSTUDY4GRID_SIMULATION_HELPERS"
MAX_HELPERS = 3
# On a smaller grid a simulation takes a few milliseconds.
MIN_BRANCHES = 1000
HELPER_MB = 350
HELPER_MB_PER_BRANCH = 0.1
# All of them together, of the machine's memory
MEMORY_SHARE = 0.25
UNKNOWN_MEMORY_MB = 8 * 1024


def _cpus() -> int:
    if hasattr(os, "sched_getaffinity"):
        return len(os.sched_getaffinity(0))
    return os.cpu_count() or 1


def _memory_mb() -> int:
    """The memory of the machine, or of the container."""
    known = [mb for mb in (read_cgroup_limit_mb(), read_total_memory_mb()) if mb]
    if not known and hasattr(os, "sysconf") and "SC_PHYS_PAGES" in os.sysconf_names:  # macOS
        known = [os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") // MB]
    return min(known) if known else UNKNOWN_MEMORY_MB


def helper_count(branches: int, env: Mapping[str, str] = os.environ) -> int:
    """The number of helpers for a grid of ``branches`` lines and transformers."""
    asked = env.get(ENV, "").strip().lower()
    if asked not in ("", "auto"):
        try:
            return max(0, int(asked))
        except ValueError:
            logger.warning("%s=%r is not a number: helpers chosen automatically.", ENV, asked)
    if branches < MIN_BRANCHES:
        return 0
    held = int(_memory_mb() * MEMORY_SHARE / (HELPER_MB + HELPER_MB_PER_BRANCH * branches))
    # The server simulates too, and two logical processors are often one core.
    return min(MAX_HELPERS, _cpus() // 2, held)
