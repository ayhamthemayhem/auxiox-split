"""Parses and validates presets.yaml: the model catalog and the preset pipelines."""

from __future__ import annotations

from pathlib import Path
from typing import Annotated, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .schemas import PresetSpeed, StemName


class _Base(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class ModelFile(_Base):
    name: str
    size: int
    sha256: str
    urls: list[str]


class CatalogFile(_Base):
    name: str
    urls: list[str]


class ModelSpec(_Base):
    id: str = ""
    name: str
    architecture: str
    arch: Literal["mdxc", "demucs"]
    role: str
    load: str = Field(description="The filename audio-separator's load_model() takes.")
    license: str
    source: str
    source_url: str
    notes: str
    files: list[ModelFile]

    @property
    def size_bytes(self) -> int:
        return sum(f.size for f in self.files)


class SeparateStep(_Base):
    op: Literal["separate"]
    model: str
    input: str
    map: dict[str, str]


class EnsembleStep(_Base):
    op: Literal["ensemble"]
    models: list[str] = Field(min_length=2)
    input: str
    stem: str
    into: str


class SubtractStep(_Base):
    op: Literal["subtract"]
    a: str
    b: str
    into: str


class AddStep(_Base):
    op: Literal["add"]
    a: str
    b: str
    into: str


Step = Annotated[SeparateStep | EnsembleStep | SubtractStep | AddStep, Field(discriminator="op")]


class PresetSpec(_Base):
    id: str = ""
    name: str
    default: bool = False
    speed: PresetSpeed
    description: str
    pipeline: list[str]
    steps: list[Step]
    outputs: list[StemName]

    @property
    def model_ids(self) -> list[str]:
        """Models in the order the pipeline runs them (each once)."""
        seen: list[str] = []
        for step in self.steps:
            ids = (
                [step.model]
                if isinstance(step, SeparateStep)
                else step.models
                if isinstance(step, EnsembleStep)
                else []
            )
            for m in ids:
                if m not in seen:
                    seen.append(m)
        return seen

    @property
    def model_runs(self) -> list[str]:
        """Every model invocation in order (a model used twice runs twice)."""
        runs: list[str] = []
        for step in self.steps:
            if isinstance(step, SeparateStep):
                runs.append(step.model)
            elif isinstance(step, EnsembleStep):
                runs.extend(step.models)
        return runs


class Catalog(_Base):
    catalog_files: list[CatalogFile]
    models: dict[str, ModelSpec]
    presets: dict[str, PresetSpec]

    @model_validator(mode="after")
    def _check(self) -> Catalog:
        defaults = [p for p in self.presets.values() if p.default]
        if len(defaults) != 1:
            raise ValueError("exactly one preset must be marked default")
        for pid, preset in self.presets.items():
            buffers = {"mix"}
            for step in preset.steps:
                if isinstance(step, SeparateStep | EnsembleStep):
                    for m in [step.model] if isinstance(step, SeparateStep) else step.models:
                        if m not in self.models:
                            raise ValueError(f"preset {pid} uses unknown model {m}")
                    if step.input not in buffers:
                        raise ValueError(f"preset {pid} reads {step.input} before it exists")
                    buffers |= set(step.map.values()) if isinstance(step, SeparateStep) else {step.into}
                else:
                    for src in (step.a, step.b):
                        if src not in buffers:
                            raise ValueError(f"preset {pid} reads {src} before it exists")
                    buffers.add(step.into)
            missing = [o for o in preset.outputs if o not in buffers]
            if missing:
                raise ValueError(f"preset {pid} never produces {missing}")
        return self

    @property
    def default_preset(self) -> PresetSpec:
        return next(p for p in self.presets.values() if p.default)

    def used_by(self, model_id: str) -> list[str]:
        return [pid for pid, p in self.presets.items() if model_id in p.model_ids]


def load_catalog(path: Path) -> Catalog:
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    for key, section in (("models", raw.get("models", {})), ("presets", raw.get("presets", {}))):
        for item_id, item in section.items():
            item["id"] = item_id
        raw[key] = section
    return Catalog.model_validate(raw)
