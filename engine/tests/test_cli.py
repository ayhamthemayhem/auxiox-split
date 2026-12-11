import pytest

from auxiox_split_engine import __version__
from auxiox_split_engine.__main__ import main


def test_serve_refuses_to_start_without_a_token(monkeypatch, tmp_path):
    monkeypatch.delenv("AUXIOX_SPLIT_ENGINE_TOKEN", raising=False)
    with pytest.raises(SystemExit) as exit_:
        main(["serve", "--port", "0", "--data-dir", str(tmp_path)])
    assert exit_.value.code == 2


def test_version_is_a_top_level_flag(capsys):
    with pytest.raises(SystemExit) as exit_:
        main(["--version"])
    assert exit_.value.code == 0
    assert capsys.readouterr().out.strip() == __version__
