# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""The suggested actions of an analysis, simulated several at a time.

A few processes beside the server's hold the same study and simulate the actions
it sends them; the results are the ones it would have computed itself.

- ``helpers``: what the processes are given to do; ``channel``: one of them, seen from the server.
- ``helper_process``: what one of them runs.
- ``helper_count``: how many are worth starting on this machine and this grid.
- ``variants``: the state of these actions, solved on the server's network too.

See docs/performance/parallel-action-simulation.md.
"""
from expert_backend.services.parallel_simulation.helpers import SimulationHelpers
from expert_backend.services.parallel_simulation.variants import solve_variants_in_background

__all__ = ["SimulationHelpers", "solve_variants_in_background"]
