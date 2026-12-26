# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""The loaded study, kept out of the garbage collector's way.

A study is several hundred thousand Python objects (361,000 on the European
grid) that live until the next one is loaded. Every full collection walks them
all, 0.2 to 0.3 s each time, to free none of them.

See docs/performance/overflow-graph-step-audit-2026-12.md (G4).
"""
from __future__ import annotations

import gc

_PYTHON_DEFAULTS = gc.get_threshold()
# With the study out of view little is left in it, and Python runs a full
# collection each time that grows by a quarter: on the European grid, five or
# six per analysis with its own first threshold (700 new objects), one at most
# with this one.
_WITH_A_STUDY = (10_000, 10, 10)


def freeze_study() -> None:
    """Take everything alive out of the collector's view. For the end of a study load.

    The collection comes first, so that no garbage is frozen: in a process that
    loads several studies, the one this one replaces.
    """
    gc.collect()
    gc.freeze()
    gc.set_threshold(*_WITH_A_STUDY)


def unfreeze_study() -> None:
    """Undo ``freeze_study``, so that the study can be collected once nothing uses it."""
    gc.set_threshold(*_PYTHON_DEFAULTS)
    gc.unfreeze()
