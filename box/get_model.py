"""Download the camera model once: RF-DETR Nano as an ONNX file (108 MB, Apache 2.0).

    box/.venv/Scripts/python box/get_model.py

The exact version is pinned and its fingerprint is checked, so everyone gets the same file.
It is too big for GitHub and is git-ignored.
"""

import hashlib
import sys
import urllib.request
from pathlib import Path

URL = (
    "https://huggingface.co/onnx-community/rfdetr_nano-ONNX/resolve/"
    "eae21cee0687a91bcf9fa071605c48d7705d2d91/onnx/model.onnx"
)
SHA256 = "9cbac6b11ce34a03034e4d5a24cfac5f18632fd6761d1311dd640232088d7fee"
MODEL_FILE = Path(__file__).parent / "models" / "rfdetr_nano.onnx"


def fingerprint(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def main() -> int:
    if MODEL_FILE.exists() and fingerprint(MODEL_FILE) == SHA256:
        print(f"Already there: {MODEL_FILE}")
        return 0

    MODEL_FILE.parent.mkdir(parents=True, exist_ok=True)
    partial = MODEL_FILE.with_suffix(".part")
    print("Downloading RF-DETR Nano (108 MB)...")
    urllib.request.urlretrieve(URL, partial)

    if fingerprint(partial) != SHA256:
        partial.unlink()
        print("The downloaded file is not the expected one, so it was deleted. Please try again.", file=sys.stderr)
        return 1

    partial.replace(MODEL_FILE)
    print(f"Saved and checked: {MODEL_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
