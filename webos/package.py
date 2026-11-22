"""Package a source-pinned CuePool WebOS build."""
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys

root = Path(__file__).resolve().parent.parent
wasm, output = map(Path, sys.argv[1:])
output.mkdir(exist_ok=False)


def git(*args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()


artifacts = {
    "index.mjs": root / "webos/app.mjs",
    "webos/workspace.css": root / "webos/workspace.css",
    "legal/LICENSE-MIT": root / "LICENSE-MIT",
    "legal/LICENSE-APACHE": root / "LICENSE-APACHE",
    "legal/THIRD_PARTY.md": root / "webos/THIRD_PARTY.md",
    "webos/native/cuepool.js": wasm / "cuepool.js",
    "webos/native/cuepool_bg.wasm": wasm / "cuepool_bg.wasm",
}
receipt = {
    "schema": "webos-component-build/1",
    "component": "cuepool",
    "sourceCommit": git("rev-parse", "HEAD"),
    "sourceTree": git("rev-parse", "HEAD^{tree}"),
    "cargoLockSHA256": sha256((root / "webos/engine/Cargo.lock").read_bytes()).hexdigest(),
    "wasmBindgen": "0.2.129",
    "files": [],
}
for name, source in artifacts.items():
    target = output / name
    target.parent.mkdir(parents=True, exist_ok=True)
    data = source.read_bytes()
    target.write_bytes(data)
    receipt["files"].append({"path": name, "bytes": len(data), "sha256": sha256(data).hexdigest()})
(output / "component-build.json").write_text(json.dumps(receipt, indent=2) + "\n")
