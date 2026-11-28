import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {readFile, writeFile} from "node:fs/promises";
import {ElevenLabsClient} from "@elevenlabs/elevenlabs-js";
import {fields, phases, words} from "./draft.js";

const exec = promisify(execFile);
const run = (dir, program, args) => exec(program, args, {cwd: dir, timeout: 120000});
const ffmpeg = (dir, ...args) => run(dir, "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-threads", "2", "-filter_threads", "2", ...args]);
const timecode = (seconds) => {
  const ms = Math.round(seconds * 1000);
  return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
    .map(n => String(n).padStart(2, "0")).join(":") + "," + String(ms % 1000).padStart(3, "0");
};

function cues(text) {
  return [...text.matchAll(/\S+(?:\s+\S+){0,7}/g)].map(match => ({
    text: match[0], start: match.index, end: match.index + match[0].length
  }));
}

function draw(file, size, y, color = "white") {
  return "drawtext=font='DejaVu Sans':textfile=" + file +
    ":expansion=none:fontsize=" + size + ":fontcolor=" + color + ":x=(w-tw)/2:y=" + y;
}

export async function renderVideo(dir, script, photoFiles) {
  const key = process.env.ELEVENLABS_API_KEY;
  const voice = key ? new ElevenLabsClient({apiKey: key}) : null;
  const segments = [];
  for (const [sceneIndex, scene] of script.scenes.entries()) {
    for (const [phaseIndex, field] of fields.entries()) {
      const id = "part-" + segments.length;
      const narration = scene[field];
      const lines = cues(narration);
      const audio = id + ".mp3";
      let alignment;
      if (voice) {
        let result;
        try {
          result = await voice.textToSpeech.convertWithTimestamps(process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb", {
            text: narration, modelId: "eleven_flash_v2", languageCode: "en", outputFormat: "mp3_44100_64"
          });
        } catch {
          throw new Error("ElevenLabs could not generate the voiceover. Check the server configuration and try again.");
        }
        alignment = result.alignment;
        if (alignment?.characters?.join("") !== narration || !alignment.characterStartTimesSeconds ||
          !alignment.characterEndTimesSeconds) {
          throw new Error("ElevenLabs returned incomplete subtitle timing. Try rendering again.");
        }
        await writeFile(dir + "/" + audio, Buffer.from(result.audioBase64, "base64"));
      } else {
        const clips = [];
        let cursor = 0;
        for (const [index, line] of lines.entries()) {
          const name = id + "-cue-" + index;
          await writeFile(dir + "/" + name + ".txt", line.text);
          await ffmpeg(dir, "-f", "lavfi", "-i", "flite=textfile=" + name + ".txt:voice=slt", name + ".wav");
          line.startTime = cursor;
          cursor += await duration(dir, name + ".wav");
          line.endTime = cursor;
          clips.push("file " + name + ".wav");
        }
        await writeFile(dir + "/" + id + "-audio.txt", clips.join("\n"));
        await ffmpeg(dir, "-f", "concat", "-safe", "1", "-i", id + "-audio.txt", audio);
      }
      const actual = await duration(dir, audio);
      const seconds = Math.round(words(narration) / 2.5 * 24) / 24;
      const tempo = actual / seconds;
      let remaining = tempo;
      const audioFilters = [];
      while (remaining > 2) { audioFilters.push("atempo=2"); remaining /= 2; }
      while (remaining < 0.5) { audioFilters.push("atempo=0.5"); remaining *= 2; }
      audioFilters.push("atempo=" + remaining, "apad");
      const subtitle = lines.map((line, index) => {
        const start = (alignment ? alignment.characterStartTimesSeconds[line.start] : line.startTime) / tempo;
        const end = (alignment ? alignment.characterEndTimesSeconds[line.end - 1] : line.endTime) / tempo;
        const content = line.text.replace(/[{}]/g, "").replace(/\\/g, "／").replace(/</g, "‹").replace(/>/g, "›");
        return (index + 1) + "\n" + timecode(start) + " --> " + timecode(Math.min(seconds, Math.max(start + 0.05, end))) + "\n" + content + "\n";
      }).join("\n");
      await writeFile(dir + "/" + id + ".srt", subtitle);
      await writeFile(dir + "/label.txt", "STEP " + (sceneIndex + 1) + "  /  " + phases[phaseIndex].toUpperCase());
      const titleLines = scene.title.match(/.{1,27}(?:\s|$)|.{1,27}/g)?.map(line => line.trim()) || [];
      await writeFile(dir + "/title.txt", titleLines.slice(0, 4).join("\n"));
      const photo = scene.photo && photoFiles.get(scene.photo);
      const image = photo ? ["-loop", "1", "-framerate", "24", "-i", photo] :
        ["-f", "lavfi", "-i", "color=c=0x202e25:s=720x960:r=24"];
      const filters = [
        "scale=720:740:force_original_aspect_ratio=decrease",
        "pad=720:960:(ow-iw)/2:(oh-ih)/2:color=0x202e25",
        draw("label.txt", 27, 45, "0xc1f2bc")
      ];
      if (!photo) {
        [0, 1, 2].forEach(n => filters.push("drawbox=x=" + (225 + n * 96) + ":y=495:w=78:h=10:color=" +
          (n === phaseIndex ? "0xc1f2bc" : "0x597063") + ":t=fill"));
        filters.push(draw("title.txt", 42, 320));
      }
      if (!voice) {
        await writeFile(dir + "/voice.txt", "PLACEHOLDER VOICE · TEST EXPORT");
        filters.push(draw("voice.txt", 20, 87, "0xc1f2bc"));
      }
      filters.push("subtitles=" + id + ".srt:force_style='FontName=DejaVu Sans,FontSize=16,Outline=2,BorderStyle=3,BackColour=&H60000000,MarginV=18,MarginL=20,MarginR=20'");
      await ffmpeg(dir, ...image, "-i", audio, "-vf", filters.join(","), "-af", audioFilters.join(","),
        "-t", String(seconds), "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "1", id + ".mp4");
      segments.push("file " + id + ".mp4");
    }
  }
  await writeFile(dir + "/segments.txt", segments.join("\n"));
  await ffmpeg(dir, "-f", "concat", "-safe", "1", "-i", "segments.txt", "-c", "copy", "-movflags", "+faststart", "training.mp4");
  return readFile(dir + "/training.mp4");
}

async function duration(dir, file) {
  const {stdout} = await run(dir, "ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("The narration audio could not be read.");
  return seconds;
}
