"""Local speech-to-text for the Transcriber cat. Runs faster-whisper on this computer.

Privacy: this script never uses the network. The model must already be on disk (see setup.py), and it is
opened with local_files_only=True. It only reads the one file it is given and writes JSON lines to stdout.

Protocol (one JSON object per line, ASCII only):
  {"type":"stage","stage":"loading"|"transcribing"}
  {"type":"info","language":"nl","probability":0.98,"duration":61.2}
  {"type":"segment","start":0.0,"end":4.2,"text":"..."}
  {"type":"done","segments":12}
  {"type":"error","code":"...","message":"..."}
  {"type":"check","python":"3.12.1","faster_whisper":"1.2.1","model":"small","model_ok":true}
"""
import argparse
import json
import os
import sys

# Never touch the network from here, even by accident.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def fail(code, message, status=2):
    emit({"type": "error", "code": code, "message": message})
    sys.exit(status)


def model_dir_for(base, model):
    return os.path.join(base, model)


def model_present(base, model):
    d = model_dir_for(base, model)
    return os.path.isfile(os.path.join(d, "model.bin")) and os.path.isfile(os.path.join(d, "config.json"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file")
    ap.add_argument("--language", default="auto")
    ap.add_argument("--model", default="small")
    ap.add_argument("--model-dir", required=True)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--compute-type", default="int8")
    args = ap.parse_args()

    try:
        import faster_whisper
    except Exception as e:  # not installed
        if args.check:
            emit({"type": "check", "python": sys.version.split()[0], "faster_whisper": None,
                  "model": args.model, "model_ok": model_present(args.model_dir, args.model)})
            return
        fail("missing_package", "faster-whisper is not installed (%s)." % type(e).__name__, 3)

    if args.check:
        emit({"type": "check", "python": sys.version.split()[0], "faster_whisper": faster_whisper.__version__,
              "model": args.model, "model_ok": model_present(args.model_dir, args.model)})
        return

    if not args.file:
        fail("no_file", "No file was given.")
    if not os.path.isfile(args.file):
        fail("file_missing", "The file is not there any more.")
    if not model_present(args.model_dir, args.model):
        fail("no_model", "The Whisper model '%s' is not downloaded yet." % args.model, 4)

    language = None if args.language in ("", "auto", None) else args.language
    if language not in (None, "en", "nl"):
        fail("bad_language", "Only English, Dutch or automatic detection are supported.")

    # Look at the file first, so a video without sound or a damaged file gets a clear message.
    try:
        import av
        with av.open(args.file) as container:
            if not container.streams.audio:
                fail("no_audio", "No audio track was found in this file.")
    except SystemExit:
        raise
    except Exception:
        fail("decode_failed", "This file could not be read as audio or video. It may be damaged or in an unsupported format.")

    try:
        emit({"type": "stage", "stage": "loading"})
        model = faster_whisper.WhisperModel(
            model_dir_for(args.model_dir, args.model), device=args.device,
            compute_type=args.compute_type, local_files_only=True)
        segments, info = model.transcribe(
            args.file, language=language, vad_filter=True, beam_size=5,
            condition_on_previous_text=False)
        emit({"type": "info", "language": info.language, "probability": round(float(info.language_probability), 3),
              "duration": round(float(info.duration), 2)})
        emit({"type": "stage", "stage": "transcribing"})
        n = 0
        for seg in segments:
            text = (seg.text or "").strip()
            if not text:
                continue
            n += 1
            emit({"type": "segment", "start": round(seg.start, 2), "end": round(seg.end, 2), "text": text})
        emit({"type": "done", "segments": n})
    except MemoryError:
        fail("out_of_memory", "The computer ran out of memory. Try a shorter recording or the smaller model.")
    except Exception as e:
        name = type(e).__name__
        msg = str(e)
        low = msg.lower()
        if "no audio" in low or "does not contain any stream" in low or "no audio stream" in low or "stream" in low and "audio" in low:
            fail("no_audio", "No audio track was found in this file.")
        if name in ("InvalidDataError", "FileNotFoundError", "ValueError", "OSError") or "invalid data" in low or "avcodec" in low or "av." in low:
            fail("decode_failed", "This file could not be read as audio or video. It may be damaged or in an unsupported format.")
        fail("unknown", "%s: %s" % (name, msg[:200]))


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except BaseException as e:  # last resort, still speak the protocol
        fail("unknown", "%s: %s" % (type(e).__name__, str(e)[:200]))
