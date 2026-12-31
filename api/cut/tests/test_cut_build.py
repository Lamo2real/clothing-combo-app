"""What the image build relies on: the weight check and the pinned files. The image itself is built in CI."""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

import pytest
from fetch_weights import fetch

CUT = Path(__file__).resolve().parents[1]
REPO = CUT.parents[1]


@pytest.mark.parametrize("digest", ["", "REPLACE_WITH_SHA256_OF_MODEL_ONNX", "abc"])
def test_without_a_hash_the_build_stops_before_downloading(digest: str, tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="MODEL_SHA256 is not set"):
        fetch("https://nowhere.invalid/model.onnx", digest, tmp_path / "model.onnx")
    assert list(tmp_path.iterdir()) == []


def test_only_a_matching_file_is_kept(tmp_path: Path) -> None:
    source = tmp_path / "source"
    source.write_bytes(b"weights")
    target = tmp_path / "out" / "model.onnx"
    with pytest.raises(SystemExit, match="does not match"):
        fetch(source.as_uri(), "0" * 64, target)
    assert list(target.parent.iterdir()) == []
    fetch(source.as_uri(), hashlib.sha256(b"weights").hexdigest(), target)
    assert target.read_bytes() == b"weights"


def test_the_dockerfile_pins_the_model_in_the_model_config() -> None:
    """The image tag hashes api/ and not config/, so a model change has to show in the Dockerfile."""
    model = json.loads((REPO / "config" / "models.json").read_text())["cutModel"]
    dockerfile = (CUT / "Dockerfile").read_text()
    url = re.search(r"^ARG MODEL_URL=(\S+)$", dockerfile, re.MULTILINE)
    assert url
    assert url[1] == f"https://huggingface.co/{model['repository']}/resolve/{model['revision']}/{model['file']}"
    assert re.fullmatch(r"[0-9a-f]{40}", model["revision"])
    assert re.fullmatch(r"[0-9a-f]{64}", model["sha256"])
    assert re.findall(r"^ARG MODEL_SHA256=(\S+)$", dockerfile, re.MULTILINE) == [model["sha256"]]


def test_requirements_are_the_locked_ones(tmp_path: Path) -> None:
    out = tmp_path / "requirements.txt"
    export = ["uv", "export", "--frozen", "--offline", "--no-dev", "--no-emit-project", "--no-header", "--no-annotate"]
    subprocess.run([*export, "--output-file", str(out)], cwd=CUT, check=True, capture_output=True)
    assert (CUT / "requirements.txt").read_text() == out.read_text()


def test_the_image_ships_the_versions_the_zip_ships() -> None:
    def pinned(path: Path) -> str:
        found = re.search(r'name = "boto3"\nversion = "([^"]+)"', path.read_text())
        assert found
        return found[1]

    assert pinned(CUT / "uv.lock") == pinned(CUT.parent / "uv.lock")
