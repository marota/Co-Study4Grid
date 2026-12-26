# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""What names and places the elements of a table — the network's, not a state's.

Names are the app's display names (``services/element_names``), places the
Context tab's zoning: the RTE region on its region mesh, the country always.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class TableMeta:
    """``{id: value}`` maps; an element one of them misses reads without."""

    #: Branch, generator and load → display name.
    names: dict[str, str] = field(default_factory=dict)
    vl_names: dict[str, str] = field(default_factory=dict)
    nominal_kv: dict[str, float] = field(default_factory=dict)
    #: Voltage level → RTE region (only on the region mesh).
    vl_region: dict[str, str] = field(default_factory=dict)
    #: Voltage level → ISO country code.
    vl_country: dict[str, str] = field(default_factory=dict)
    #: ISO code → country name, for the codes ``vl_country`` uses.
    country_names: dict[str, str] = field(default_factory=dict)
    #: Generator the network leaves untyped → the main type of the plants
    #: matched onto it (``context_map/plants``).
    plant_types: dict[str, str] = field(default_factory=dict)

    def place(self, vl: str) -> dict[str, Any]:
        """Where a voltage level is: its name, voltage, region and country."""
        return {
            "vl_name": self.vl_names.get(vl) or vl,
            "kv": self.nominal_kv.get(vl),
            "region": self.vl_region.get(vl),
            "country": self.vl_country.get(vl),
        }

    def ends(self, vl1: str, vl2: str) -> dict[str, Any]:
        """The end columns of a branch between two voltage levels."""
        end1, end2 = self.place(vl1), self.place(vl2)
        return {
            "vl1": vl1, "vl2": vl2,
            "vl1_name": end1["vl_name"], "vl2_name": end2["vl_name"],
            "kv1": end1["kv"], "kv2": end2["kv"],
            "region1": end1["region"], "region2": end2["region"],
            "country1": end1["country"], "country2": end2["country"],
        }


def zone_places(zoning: Any, country_name: Any) -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    """``(vl_region, vl_country, country_names)`` of the Context tab's
    ``zoning`` (``context_map.aggregate.Zoning``): a voltage level's region
    when its zone is one (the RTE-region mesh), its country always —
    ``country_name``: ISO code → name, or ``None``."""
    vl_region: dict[str, str] = {}
    vl_country: dict[str, str] = {}
    for vl, zone in zoning.vl_zone.items():
        if zoning.kind(zone) == "region":
            vl_region[vl] = zone.title()
        country = zoning.zone_country.get(zone)
        if country:
            vl_country[vl] = country
    names = {code: country_name(code) or code for code in set(vl_country.values())}
    return vl_region, vl_country, names


def study_table_meta() -> tuple[TableMeta, str | None]:
    """The loaded study's :class:`TableMeta` and the Context tab's zone mesh
    (``region`` / ``country``, ``None`` without a zoning). Each part is read
    on its own: one missing (no network loaded in the network service — the
    unit tests — or no Context map) leaves its columns empty, never the table."""
    from expert_backend.services.network_service import network_service

    meta = TableMeta()
    mesh: str | None = None
    try:
        meta.names = network_service.get_display_names()
        meta.vl_names = network_service.voltage_level_namer().as_dict()
        meta.nominal_kv = network_service.get_nominal_voltages()
    except Exception as e:
        logger.debug("State table: network names unavailable: %s", e)
    try:
        from expert_backend.services.context_map import context_map_service
        from expert_backend.services.context_map.geography import load_basemap

        study = context_map_service.study()
        if study is not None:
            cmap, snapshot = study
            if snapshot.plants is not None:
                meta.plant_types = {gen: max(expected, key=lambda f: expected[f])
                                    for gen, expected in snapshot.plants.expected.items()}
            basemap = load_basemap()
            meta.vl_region, meta.vl_country, meta.country_names = zone_places(
                cmap.zoning, lambda code: (basemap.get(code) or {}).get("name"))
            mesh = cmap.zoning.mesh
    except Exception as e:
        logger.debug("State table: zones unavailable: %s", e)
    return meta, mesh
