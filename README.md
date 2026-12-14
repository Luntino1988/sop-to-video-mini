# SOP-to-Video Mini v1

## Project status

This is an experimental prototype released for reference and exploration. Commercial development has stopped and the project is not actively maintained. End-to-end functionality is incomplete and has not been fully validated. Do not rely on it for production or safety-critical training. No support or future updates are promised.

A Next.js tool for turning an English operational checklist into a phone-friendly staff training MP4. Paste or upload the procedure, add original equipment photos, enter a learning objective, review the three narration fields for each step, and approve the script. The video player provides an MP4 download and one factual correction round. To correct an error, describe it, edit the affected scene, and approve again.

## Run locally or on a Node host

Requires Node.js 22 or newer. With ElevenLabs configured, a current browser that supports H.264 encoding assembles the captioned MP4 locally. On a local Node host, the offline test mode requires FFmpeg, FFprobe and DejaVu Sans, with libx264, AAC, drawtext, libass subtitles, and flite. On Debian, the `ffmpeg` and `fonts-dejavu-core` packages provide these dependencies.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. For production, use `npm run build` followed by `npm start`. On Vercel, each narration request processes one scene and has an 18-second provider deadline. Equipment photos and MP4 assembly stay in the browser, so the export needs no FFmpeg binary or long serverless invocation. Keep the tab open while exporting. The local offline test uses temporary disk space and requires a single Node instance with a writable temporary directory. The in-progress form and finished download live in the current browser tab.

## Configuration

Copy `.env.example` to `.env.local` to configure an existing provider.

- `ELEVENLABS_API_KEY` enables ElevenLabs English speech and subtitle timing. The test path uses the offline flite voice and marks the video. The optional `ELEVENLABS_VOICE_ID` overrides the default voice.
- `SOP_LLM_ENDPOINT` and `SOP_LLM_MODEL` enable automatic drafting from an existing OpenAI-compatible chat completions service. Set the endpoint to its full chat completions URL. `SOP_LLM_API_KEY` is optional if that service accepts unauthenticated requests. With no configured model, the app pulls steps from the SOP into a worksheet and asks the owner to supply missing narration.

For Gemini, set `SOP_LLM_ENDPOINT=https://generativelanguage.googleapis.com/v1beta/models`,
`SOP_LLM_MODEL=gemini-3.8-flash`, and store the API key in `SOP_LLM_API_KEY` (or `GEMINI_API_KEY` as a fallback). The endpoint may also be the API version root, have a trailing slash, or include a model and `:generateContent`. `SOP_LLM_MODEL` selects the model in every case.
The app calls Gemini's native `generateContent` API. When Gemini 3.8 Flash times out or returns HTTP 502, 503 or 504, it retries once with Gemini 3.5 Flash-Lite. Each attempt has a 25-second budget. Use a Google AI Studio project with billing disabled for free-tier-only usage. If your Node 24 environment routes outbound requests through an HTTPS proxy, launch with `NODE_USE_ENV_PROXY=1 npm run dev` or `NODE_USE_ENV_PROXY=1 npm start`.

Keep `ELEVENLABS_API_KEY` in the server environment or the Git-ignored `.env.local` file. Use a key with text-to-speech permission. On Node 24 behind an HTTPS proxy, the same `NODE_USE_ENV_PROXY=1` launch setting applies to ElevenLabs. With the app running, `GET /api/voice` reports the selected voiceover path. To test synthesis, approve a sample script, render it, and play the downloaded video's narration.

The server sends the SOP, learning objective and equipment photo filenames to the configured script model. It sends approved narration to ElevenLabs when that service is configured.

SOP uploads accept TXT, Markdown, DOCX and PDFs with extractable text. Photos accept JPG, PNG, WebP, HEIC and HEIF. The browser converts HEIC and HEIF to JPEG before preview and submission. Up to eight photos can be added, with a 3 MB limit per file before and after conversion. Owners assign photos to scenes during script review. Scenes without a matching photo use simple step diagrams. Exports use portrait H.264 video, AAC audio and burned-in captions derived from the same text used for speech.

This video does not replace mandatory WSQ training, accredited certification, required supervision, or practical competency assessment.
