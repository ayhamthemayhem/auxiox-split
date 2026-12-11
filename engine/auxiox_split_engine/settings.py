"""Engine-side settings (GET/PUT /settings), persisted to `<data dir>/settings.json`."""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from .paths import default_output_dir
from .presets import Catalog
from .schemas import EngineSettings, SettingsUpdate


class InvalidSettings(ValueError):
    pass


class SettingsStore:
    def __init__(self, data_dir: Path, catalog: Catalog):
        self.path = data_dir / "settings.json"
        self.catalog = catalog
        self._lock = threading.Lock()
        self._value = self._defaults()
        if self.path.is_file():
            try:
                stored = json.loads(self.path.read_text(encoding="utf-8"))
                merged = {
                    **self._value.model_dump(),
                    **{k: v for k, v in stored.items() if k in EngineSettings.model_fields},
                }
                value = EngineSettings.model_validate(merged)
                if value.default_preset not in catalog.presets:
                    value = value.model_copy(update={"default_preset": catalog.default_preset.id})
                self._value = value
            except (OSError, ValueError):
                pass

    def _defaults(self) -> EngineSettings:
        return EngineSettings(
            output_dir=str(default_output_dir()),
            default_preset=self.catalog.default_preset.id,
            format="wav24",
            device="auto",
            overlap=4,
        )

    def get(self) -> EngineSettings:
        with self._lock:
            return self._value

    def update(self, patch: SettingsUpdate) -> EngineSettings:
        changes = patch.model_dump(exclude_none=True)
        if "default_preset" in changes and changes["default_preset"] not in self.catalog.presets:
            raise InvalidSettings(f"Unknown preset {changes['default_preset']}")
        if "output_dir" in changes:
            p = Path(changes["output_dir"]).expanduser()
            if not p.is_absolute():
                raise InvalidSettings("output_dir must be an absolute path")
            changes["output_dir"] = str(p)
        with self._lock:
            self._value = self._value.model_copy(update=changes)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self._value.model_dump(), indent=1), encoding="utf-8")
            os.replace(tmp, self.path)
            return self._value
