"""Tool registry: what the auditor may call, and how other modules plug in.

A module plugs in by exporting ``TOOLS`` from ``backend.<module>.tools``; each entry is a
``ToolSpec`` or a dict with the same keys. A tool with the same name as a stub replaces it.
See README.md for the function signature and return shape.
"""

from __future__ import annotations

import importlib
import logging
from dataclasses import dataclass, field
from typing import Callable

from backend.contract import ClaimType

PLUGINS = ("backend.water.tools",)
ALL_TYPES = tuple(ClaimType)
log = logging.getLogger(__name__)


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    func: Callable
    parameters: dict = field(default_factory=lambda: {"type": "object", "properties": {}})
    claim_types: tuple = ALL_TYPES
    external: bool = False  # called with (aoi, claim, ...) instead of the audit context
    stub: bool = False  # returns sample data, never a measurement


class Registry:
    def __init__(self, specs=()):
        self.specs: dict[str, ToolSpec] = {}
        for spec in specs:
            self.register(spec)

    def register(self, spec: ToolSpec) -> None:
        self.specs[spec.name] = spec

    def for_claim(self, claim_type: ClaimType) -> dict[str, ToolSpec]:
        return {n: s for n, s in self.specs.items() if claim_type in s.claim_types}

    def load_plugins(self, modules=PLUGINS) -> "Registry":
        for module in modules:
            try:
                entries = importlib.import_module(module).TOOLS
                for entry in entries:
                    spec = entry if isinstance(entry, ToolSpec) else ToolSpec(**{**entry, "external": True})
                    self.register(spec)
            except ModuleNotFoundError as error:
                if error.name != module:
                    log.warning("%s could not be loaded: %s", module, error)
            except Exception:  # a broken plug-in must not take the auditor down
                log.exception("%s could not be loaded", module)
        return self
