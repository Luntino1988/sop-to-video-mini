import {ElevenLabsClient} from "@elevenlabs/elevenlabs-js";
import {fields} from "../../../lib/draft.js";
import {approvedScriptError} from "../../../lib/render-script.js";

export const maxDuration = 25;

export function GET() {
  return Response.json({mode: process.env.ELEVENLABS_API_KEY ? "elevenlabs" : process.env.VERCEL ? "unavailable" : "placeholder"});
}

export async function POST(request) {
  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({error: "Send an approved script."}, {status: 400});
  }
  const {script, index, approved} = input ?? {};
  const error = approvedScriptError(script, approved === true);
  if (error || !Number.isInteger(index) || !script.scenes[index]) {
    return Response.json({error: error || "Select a scene in the approved script."}, {status: 400});
  }

  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return Response.json({error: "ElevenLabs voiceover is unavailable on this host."}, {status: 503});

  const text = fields.map(field => script.scenes[index][field]).join(" ");
  try {
    const client = new ElevenLabsClient({apiKey: key});
    const result = await client.textToSpeech.convertWithTimestamps(
      process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb",
      {text, modelId: "eleven_flash_v2", languageCode: "en", outputFormat: "mp3_44100_64"},
      {timeoutInSeconds: 18, maxRetries: 0, abortSignal: request.signal}
    );
    const timing = result.alignment;
    if (!result.audioBase64 || timing?.characters?.join("") !== text ||
        timing.characterStartTimesSeconds?.length !== timing.characters.length ||
        !timing.characterStartTimesSeconds.every(time => Number.isFinite(time) && time >= 0)) {
      return Response.json({error: "ElevenLabs returned incomplete audio or subtitle timing for this scene."}, {status: 502});
    }
    const starts = timing.characters.flatMap((character, index) =>
      Array(character.length).fill(timing.characterStartTimesSeconds[index]));
    return Response.json({audio: result.audioBase64, starts}, {
      headers: {"Cache-Control": "no-store"}
    });
  } catch (error) {
    console.error("Scene voiceover failed", {status: Number.isInteger(error?.statusCode) ? error.statusCode : undefined});
    return Response.json({error: "ElevenLabs could not generate this scene’s narration. Try rendering again."}, {status: 502});
  }
}
