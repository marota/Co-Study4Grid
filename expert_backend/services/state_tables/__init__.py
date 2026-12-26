# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""The *Table* of each tab — ``docs/features/state-tables.md``.

One table per state of the study, each in two views:

=================== ============================ ==========================
State               ``flows`` / ``injections``   Beside
=================== ============================ ==========================
``n``               the N state                  —
``contingency``     the N-1 state                N
``action``          the state after an action    the contingency (N-1)
=================== ============================ ==========================

and ``context``, the situation as loaded (what the Context tab maps):
``injections`` and ``consignations``.

Modules:
  - :mod:`places` — names and places (substation, voltage, region, country)
    every row shares
  - :mod:`branch_rows` — every branch: flow and loading
  - :mod:`injection_rows` — every generator, battery, load and exchange
  - :mod:`consignation_rows` — the consigned 400 / 225 kV circuits
  - :mod:`context_tables` — the Context tab's two tables, from its snapshot

Rows are built here, pure; ``state_table_mixin`` positions the variants. The
dependency on ``services/context_map`` is one-way: it never imports this
package.
"""
