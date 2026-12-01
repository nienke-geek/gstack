"""One-time setup for the Transcriber cat (Windows, Mac, Linux).

Run it once from the cat-office folder:   py -3.12 transcribe\\setup.py        (Windows)
                                          python3 transcribe/setup.py          (Mac / Linux)
Optional: add a model name (tiny, base, small, medium). Default is small.

It does three things, all inside the cat-office folder:
  1. makes a private Python environment in transcribe/.venv
  2. installs faster-whisper there (needs the internet once)
  3. downloads the Whisper model into transcribe/models (needs the internet once)
After that nothing needs the internet, and recordings never leave this computer.
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
VENV = os.path.join(HERE, ".venv")
PY = os.path.join(VENV, "Scripts", "python.exe") if os.name == "nt" else os.path.join(VENV, "bin", "python")


def run(cmd, what):
    print("\n== " + what)
    r = subprocess.run(cmd)
    if r.returncode != 0:
        print("\nThis step failed: %s\nNothing else was changed. You can run this setup again." % what)
        sys.exit(1)


def main():
    model = sys.argv[1] if len(sys.argv) > 1 else "small"
    if sys.version_info < (3, 9):
        print("Python 3.9 or newer is needed. Python 3.12 is recommended.")
        return 1
    if not os.path.exists(PY):
        run([sys.executable, "-m", "venv", VENV], "Creating a private Python environment")
    run([PY, "-m", "pip", "install", "--upgrade", "pip"], "Updating pip")
    run([PY, "-m", "pip", "install", "-r", os.path.join(HERE, "requirements.txt")], "Installing faster-whisper")
    run([PY, os.path.join(HERE, "download_model.py"), model, os.path.join(HERE, "models")], "Downloading the Whisper model")
    run([PY, os.path.join(HERE, "transcribe.py"), "--check", "--model", model, "--model-dir", os.path.join(HERE, "models")], "Checking the setup")
    print("\nAll done. Start Cat Office and open the Transcriber cat.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
