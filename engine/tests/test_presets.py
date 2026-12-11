import pytest
import yaml

from auxiox_split_engine.paths import presets_file
from auxiox_split_engine.presets import Catalog, load_catalog


def test_shipped_catalog_is_valid():
    cat = load_catalog(presets_file())
    assert cat.default_preset.id == "ultimate"
    assert cat.presets["ultimate"].model_ids == [
        "bs-roformer-viperx",
        "melband-roformer-big-beta4",
        "bs-roformer-sw",
    ]
    assert cat.presets["ultimate"].outputs == ["vocals", "drums", "bass", "guitar", "piano", "other"]
    assert cat.presets["vocals-max"].model_runs == [
        "bs-roformer-viperx",
        "melband-roformer-big-beta4",
        "vocals-mel-band-roformer",
    ]
    for m in cat.models.values():
        assert m.files and all(len(f.sha256) == 64 and f.urls for f in m.files), m.id
        assert m.license and m.source_url.startswith("https://")


def _raw():
    raw = yaml.safe_load(presets_file().read_text())
    for section in ("models", "presets"):
        for key, item in raw[section].items():
            item["id"] = key
    return raw


def test_rejects_unknown_model():
    raw = _raw()
    raw["presets"]["vocals"]["steps"][0]["model"] = "nope"
    with pytest.raises(ValueError, match="unknown model"):
        Catalog.model_validate(raw)


def test_rejects_reading_a_buffer_before_it_exists():
    raw = _raw()
    raw["presets"]["vocals"]["steps"] = list(reversed(raw["presets"]["vocals"]["steps"]))
    with pytest.raises(ValueError, match="before it exists"):
        Catalog.model_validate(raw)


def test_rejects_outputs_never_produced():
    raw = _raw()
    raw["presets"]["vocals"]["outputs"] = ["vocals", "drums"]
    with pytest.raises(ValueError, match="never produces"):
        Catalog.model_validate(raw)


def test_requires_exactly_one_default():
    raw = _raw()
    raw["presets"]["vocals"]["default"] = True
    with pytest.raises(ValueError, match="default"):
        Catalog.model_validate(raw)
