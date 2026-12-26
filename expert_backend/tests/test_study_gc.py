# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""The loaded study kept out of the garbage collector's way
(``services/study_gc.py``). ``/api/config`` freezes it last: ``TestConfigLoad``
in ``test_api_endpoints.py``."""

import gc
import weakref

import pytest

from expert_backend.services.study_gc import freeze_study, unfreeze_study


class _Cycle:
    """Holds itself: only the collector can free it."""

    def __init__(self):
        self.itself = self


@pytest.fixture(autouse=True)
def nothing_frozen():
    unfreeze_study()
    yield
    unfreeze_study()


def test_the_study_is_out_of_view_until_reset(recommender_service_instance):
    python_threshold = gc.get_threshold()
    actions = recommender_service_instance._dict_action = {"action": _Cycle()}

    freeze_study()
    assert not any(o is actions for o in gc.get_objects())
    assert gc.get_threshold()[0] > python_threshold[0]

    recommender_service_instance.reset()
    assert any(o is actions for o in gc.get_objects())
    assert gc.get_freeze_count() == 0
    assert gc.get_threshold() == python_threshold


def test_a_replaced_study_is_freed(recommender_service_instance):
    """A desktop process loads several studies in a row."""
    study = _Cycle()
    alive = weakref.ref(study)
    recommender_service_instance._dict_action = study
    del study
    freeze_study()

    recommender_service_instance.reset()
    freeze_study()  # the next study, loaded

    assert alive() is None


def test_no_garbage_is_frozen():
    garbage = _Cycle()
    alive = weakref.ref(garbage)
    del garbage

    freeze_study()

    assert alive() is None
