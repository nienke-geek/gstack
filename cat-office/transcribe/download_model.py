"""One-time download of a Whisper model for the Transcriber cat.

This is the ONLY step that uses the internet, and it only downloads the model (no recordings are involved).
After this, the Transcriber works fully offline.

Usage: python download_model.py [tiny|base|small|medium] [models-folder]
"""
import os
import sys

NAMES = {"tiny": "Systran/faster-whisper-tiny", "base": "Systran/faster-whisper-base",
         "small": "Systran/faster-whisper-small", "medium": "Systran/faster-whisper-medium"}
SIZES = {"tiny": "75 MB", "base": "145 MB", "small": "480 MB", "medium": "1.5 GB"}


def main():
    model = sys.argv[1] if len(sys.argv) > 1 else "small"
    base = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")
    if model not in NAMES:
        print("Unknown model '%s'. Choose one of: %s" % (model, ", ".join(NAMES)))
        return 2
    target = os.path.join(base, model)
    os.makedirs(target, exist_ok=True)
    print("Downloading the '%s' model (about %s) to %s" % (model, SIZES[model], target))
    from huggingface_hub import snapshot_download
    snapshot_download(NAMES[model], local_dir=target,
                      allow_patterns=["config.json", "model.bin", "tokenizer.json", "vocabulary.*", "preprocessor_config.json"])
    ok = os.path.isfile(os.path.join(target, "model.bin")) and os.path.isfile(os.path.join(target, "config.json"))
    print("Model ready." if ok else "The download did not finish. Run this again.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
