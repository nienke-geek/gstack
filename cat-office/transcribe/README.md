# Echo, the Transcriber cat

Echo turns speech in an audio or video file into text. It runs **on your computer** with local Whisper.
Your recording is never uploaded or copied, and the transcript only lives in your Cat Office task.

- Formats: MP3, M4A, WAV, MP4 (also AAC, FLAC, OGG, OPUS, WMA, M4V, MOV, MKV, WEBM, AVI, MPEG)
- Languages: English and Dutch, with automatic detection or a manual choice
- Version 1 is plain transcription only. Speaker labels, summaries and action items come later.

## One-time setup on Windows

You need to do this once. It needs the internet for the downloads. After that, transcribing works offline.

1. **Install Python 3.12** from https://www.python.org/downloads/ (choose a 3.12 release).
   - On the first screen tick **Add python.exe to PATH**, then click Install Now.
   - Newer Python versions may not have all the needed parts yet, so please use 3.12.
2. **Open Command Prompt in the cat-office folder.** Open the folder in File Explorer, click the address bar, type `cmd`, press Enter.
3. **Run the setup** (one command, it takes a few minutes):
   ```
   py -3.12 transcribe\setup.py
   ```
   It makes a private Python environment in `transcribe\.venv`, installs the Whisper tools, and downloads the
   **small** model (about 480 MB) into `transcribe\models`. Nothing is installed anywhere else on your computer.
4. **Start Cat Office** (`npm start`), click **Echo** (the yellow cat with headphones), then **New transcription task**.
   The task shows "Local Whisper is ready" when everything is in place.

If something fails, the setup stops and tells you which step failed. It is safe to run it again.

### Choosing a model (optional)
- `small` (default): good for English and Dutch. About 480 MB.
- `base`: faster and smaller (145 MB), less accurate. `py -3.12 transcribe\setup.py base`
- `medium`: more accurate, slower, about 1.5 GB. `py -3.12 transcribe\setup.py medium`
- To use a different model than `small`, set it once and restart Cat Office: `setx CAT_WHISPER_MODEL base`

## Using it

1. Echo, then **New transcription task** (or make a task on the Task board and assign it to Echo).
2. **Choose audio or video file**. Pick the **Language** (Detect automatically, English or Dutch).
3. **Start transcribing**. A progress bar shows the steps. The first run also loads the model, which takes a little longer.
4. The transcript appears as the task's output. **Copy transcript** or **Save as .txt**. Then Approve or Send back, like any task.

Good to know:
- **Stop** keeps the text so far and marks it "[Stopped early. This transcript is incomplete.]".
- A long pause in the speech starts a new paragraph.
- If automatic detection is unsure (shown under the file name), choose English or Dutch and transcribe again.
- A video without a sound track, a damaged file, or a missing model each give a clear message. Nothing is half-saved as if it were finished.
- Speed depends on your computer. Try a 1 minute clip first, then a longer recording.

## Privacy

- The engine is started with the internet switched off for models (`HF_HUB_OFFLINE`), and it opens the model from disk only (`local_files_only=True`).
- The only step that uses the internet is `setup.py` (it downloads the Python packages and the model, never a recording).
- Only you choose the file, in the normal Windows file dialog. Cat Office remembers the file location in its own data folder, but the task keeps only the file name.
- Cat Office does not copy the recording. The text is stored in `tasks.json` in the app data folder, like all task output.
- Whiskers (the WhatsApp monitor) is not connected to Echo in any way.

## Troubleshooting

| Message | What to do |
| --- | --- |
| Python was not found | Install Python 3.12 (step 1), then run the setup again. |
| The local Whisper tools are not installed yet | Run `py -3.12 transcribe\setup.py` in the cat-office folder. |
| The Whisper model is not downloaded yet | Run the same setup command. It downloads the model. |
| This file could not be read | The file may be damaged. Convert it to MP3 or WAV and try again. |
| No audio track was found | The video has no sound. Choose a different file. |
| The computer ran out of memory | Close other programs, use a shorter recording, or use the `base` model. |

## For developers

- `transcribe.js` (main process) runs the engine and parses its line protocol. `transcribe/transcribe.py` is the engine (faster-whisper).
- `transcribe/demo-engine.js` is a stand-in with the same protocol, used by demo mode and the tests. Set `CAT_TRANSCRIBE_ENGINE` to use another engine.
- `av` is pinned in `requirements.txt` because the newest release breaks faster-whisper 1.2.1.
- Tests: `npm test` (includes real Whisper tests when `transcribe/setup.py tiny` has been run and espeak-ng and ffmpeg are installed), `npm run test:e2e`.
