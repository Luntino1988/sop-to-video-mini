import {AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeAudio, canEncodeVideo} from "mediabunny";
import {fields, phases, words} from "./draft.js";

const width = 540;
const height = 720;
const sampleRate = 44100;
const bitrate = 850_000;

function drawLines(ctx, text, top, lineHeight, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const candidate = line ? line + " " + word : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  lines.forEach((value, index) => ctx.fillText(value, width / 2, top + index * lineHeight, maxWidth));
}

function drawSlide(ctx, scene, index, cue, image) {
  ctx.fillStyle = "#202e25";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#c1f2bc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText("STEP " + (index + 1) + "  /  " + phases[cue.phase].toUpperCase(), width / 2, 48);
  if (image) {
    const scale = Math.min(500 / image.width, 450 / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    ctx.drawImage(image, (width - w) / 2, 78 + (450 - h) / 2, w, h);
  } else {
    ctx.fillStyle = "white";
    ctx.font = "bold 32px sans-serif";
    drawLines(ctx, scene.title, 250, 39, 460);
    phases.forEach((_, phase) => {
      ctx.fillStyle = phase === cue.phase ? "#c1f2bc" : "#597063";
      ctx.fillRect(171 + 70 * phase, 425, 58, 8);
    });
  }
  ctx.fillStyle = "#142018";
  ctx.fillRect(20, 550, 500, 142);
  ctx.fillStyle = "white";
  ctx.font = "bold 28px sans-serif";
  drawLines(ctx, cue.text, 578, 32, 455);
}

function captionCues(scene) {
  let offset = 0;
  return fields.flatMap((field, phase) => {
    const text = scene[field];
    const cues = [...text.matchAll(/\S+(?:\s+\S+){0,6}/g)].map(match => ({
      phase, text: match[0], offset: offset + match.index
    }));
    offset += text.length + 1;
    return cues;
  });
}

export async function renderInBrowser(script, photos, reportProgress) {
  if (!(await canEncodeVideo("avc", {width, height, bitrate}))) {
    throw new Error("This browser cannot encode H.264 MP4. Open the app in a current version of Chrome, Edge or Safari and try again.");
  }
  if (!(await canEncodeAudio("aac", {sampleRate, numberOfChannels: 1}))) {
    const {registerAacEncoder} = await import("@mediabunny/aac-encoder");
    registerAacEncoder();
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", {alpha: false});
  const target = new BufferTarget();
  const output = new Output({format: new Mp4OutputFormat({fastStart: "in-memory"}), target});
  const video = new CanvasSource(canvas, {codec: "avc", bitrate});
  const audio = new AudioBufferSource({codec: "aac", bitrate: 80_000});
  output.addVideoTrack(video);
  output.addAudioTrack(audio);

  const decoder = new OfflineAudioContext(1, 1, sampleRate);
  const images = new Map();
  let elapsed = 0;
  try {
    await output.start();
    for (const [index, scene] of script.scenes.entries()) {
      reportProgress("Preparing scene " + (index + 1) + " of " + script.scenes.length + "…");
      const response = await fetch("/api/voice", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({script, index, approved: true}),
        signal: AbortSignal.timeout(30000)
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.audio) {
        throw new Error("Scene " + (index + 1) + ": " + (payload?.error || "Could not retrieve the narration."));
      }
      const decoded = await decoder.decodeAudioData(Uint8Array.from(atob(payload.audio), char => char.charCodeAt(0)).buffer);
      const frames = Math.round(fields.reduce((sum, field) => sum + words(scene[field]), 0) * sampleRate / 2.5);
      const mix = new OfflineAudioContext(1, frames, sampleRate);
      const source = mix.createBufferSource();
      source.buffer = decoded;
      source.playbackRate.value = decoded.duration / (frames / sampleRate);
      source.connect(mix.destination);
      source.start();
      const adjusted = await mix.startRendering();

      if (scene.photo && !images.has(scene.photo)) {
        const file = photos.find(photo => photo.name === scene.photo);
        if (!file) throw new Error("Reattach the photo selected for scene " + (index + 1) + ".");
        images.set(scene.photo, await createImageBitmap(file));
      }
      const cues = captionCues(scene);
      const scale = adjusted.duration / decoded.duration;
      const starts = cues.map(cue => Math.min(adjusted.duration, Math.max(0, (payload.starts[cue.offset] ?? 0) * scale)));
      starts[0] = 0;
      for (const [cueIndex, cue] of cues.entries()) {
        const start = starts[cueIndex];
        const end = starts[cueIndex + 1] ?? adjusted.duration;
        if (end <= start) continue;
        drawSlide(ctx, scene, index, cue, images.get(scene.photo));
        await video.add(elapsed + start, end - start, {keyFrame: true});
      }
      await audio.add(adjusted);
      elapsed += adjusted.duration;
    }
    reportProgress("Finishing the MP4…");
    await output.finalize();
    if (!target.buffer?.byteLength) throw new Error("The browser did not produce an MP4.");
    return new Blob([target.buffer], {type: "video/mp4"});
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => {});
    throw error;
  } finally {
    for (const image of images.values()) image.close();
  }
}
