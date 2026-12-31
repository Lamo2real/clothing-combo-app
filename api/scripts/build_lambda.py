"""Builds api/dist/lambda.zip, the one package the api, signup, tag and account functions share
(docs/CONTRACTS.md section 4.3): ``wardrobe_api`` plus the locked runtime dependencies as arm64 Linux wheels.

The same inputs give a byte-identical zip (sorted entries, fixed times and modes), so Terraform only redeploys
when something changed.

Run from anywhere:  uv run --project api python api/scripts/build_lambda.py
"""

from __future__ import annotations

import hashlib
import subprocess
import tempfile
import zipfile
from pathlib import Path

API = Path(__file__).resolve().parents[1]
PACKAGE = API / "src" / "wardrobe_api"
OUT = API / "dist" / "lambda.zip"
# The build fails if one of these did not make it into the zip.
VENDORED = ("boto3/__init__.py", "botocore/__init__.py", "cryptography/__init__.py", "wardrobe_api/http.py")
PLATFORM = "aarch64-manylinux_2_28"  # python3.13 on arm64 runs Amazon Linux 2023
FIXED_TIME = (1980, 1, 1, 0, 0, 0)
ELF_AARCH64 = 183
LIMIT_UNZIPPED = 250 * 1024 * 1024  # Lambda's limit for a zip package


def _install(target: Path, scratch: Path) -> None:
    requirements = scratch / "requirements.txt"
    export = ["uv", "export", "--frozen", "--no-dev", "--no-emit-project", "--no-header", "--no-annotate"]
    subprocess.run([*export, "--output-file", str(requirements)], cwd=API, check=True, stdout=subprocess.DEVNULL)
    subprocess.run(
        [
            "uv", "pip", "install", "--quiet",
            "--require-hashes", "--requirement", str(requirements),
            "--target", str(target),
            "--python-platform", PLATFORM,
            "--python-version", "3.13",
            "--only-binary", ":all:",
            "--no-compile",
        ],
        cwd=API,
        check=True,
    )  # fmt: skip


def _files(staging: Path) -> dict[str, Path]:
    """Name in the zip to file on disk. Caches, installer records and command scripts stay out."""
    found: dict[str, Path] = {}
    for root, prefix in ((staging, ""), (PACKAGE, "wardrobe_api/")):
        for path in root.rglob("*"):
            parts = path.relative_to(root).parts
            if not path.is_file() or "__pycache__" in parts or path.suffix == ".pyc":
                continue
            if parts[0] in {"bin", ".lock"} or (
                parts[0].endswith(".dist-info") and parts[-1] in {"RECORD", "INSTALLER"}
            ):
                continue
            found[prefix + "/".join(parts)] = path
    return found


def _check(files: dict[str, Path]) -> None:
    missing = [name for name in VENDORED if name not in files]
    if missing:
        raise SystemExit(f"missing from the package: {missing}")
    for name, path in files.items():
        if path.suffix in {".pyd", ".dylib", ".dll"}:
            raise SystemExit(f"not built for Linux: {name}")
        if ".so" in path.suffixes:
            header = path.read_bytes()[:20]
            if header[:4] != b"\x7fELF" or int.from_bytes(header[18:20], "little") != ELF_AARCH64:
                raise SystemExit(f"not built for arm64 Linux: {name}")
    size = sum(path.stat().st_size for path in files.values())
    if size > LIMIT_UNZIPPED:
        raise SystemExit(f"the package is too large unzipped: {size} bytes")


def build() -> Path:
    with tempfile.TemporaryDirectory() as tmp:
        staging = Path(tmp) / "package"
        _install(staging, Path(tmp))
        files = _files(staging)
        _check(files)
        OUT.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as out:
            for name in sorted(files):
                info = zipfile.ZipInfo(name, FIXED_TIME)
                info.external_attr = 0o100644 << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                out.writestr(info, files[name].read_bytes())
    return OUT


if __name__ == "__main__":
    path = build()
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    print(f"{path} {path.stat().st_size} bytes sha256 {digest}")
