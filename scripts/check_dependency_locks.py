"""Verify that the runtime, test and audit locks reflect their inputs."""

import re
from pathlib import Path

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

ROOT = Path(__file__).resolve().parents[1]
CI = ROOT / ".github/requirements"


def check(source: Path) -> dict[str, str]:
    lock = source.with_suffix(".lock")
    pins: dict[str, str] = {}
    for line in lock.read_text(encoding="utf-8").replace("\\\n", " ").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        spec, *hashes = line.split()
        name, sep, version = spec.partition("==")
        key = canonicalize_name(name)
        if not sep or not version or key in pins or not hashes or not all(
            re.fullmatch(r"--hash=sha256:[a-f0-9]{64}", item) for item in hashes
        ):
            raise ValueError(f"{lock.name} has an invalid or repeated pin for {name}")
        pins[key] = version
    for line in source.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or line == "-r ../../backend/requirements.txt":
            continue
        req = Requirement(line)
        version = pins.get(canonicalize_name(req.name))
        if version is None or not req.specifier.contains(version):
            raise ValueError(f"Regenerate {lock.name} for {req}")
    return pins


if __name__ == "__main__":
    runtime = check(ROOT / "backend/requirements.txt")
    tests = check(CI / "tests.in")
    check(CI / "audit.in")
    check(CI / "semgrep.in")
    if not runtime.items() <= tests.items():
        raise SystemExit("Test and runtime dependency versions differ")
    print(f"Checked four hashed locks, including {len(runtime)} runtime packages")
