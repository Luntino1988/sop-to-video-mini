import { draft, InvalidDraftError } from "../../../lib/draft.js";

export const maxDuration = 60;

export async function POST(request) {
  try {
    const {sop, outcome, photos = []} = await request.json();
    if (typeof sop !== "string" || sop.trim().length < 20 || sop.length > 16000 ||
      typeof outcome !== "string" || !outcome.trim() || outcome.length > 240 ||
      !Array.isArray(photos) || photos.length > 8 || !photos.every(name => typeof name === "string")) {
      return Response.json({error: "Enter an SOP of 20–16,000 characters and a brief learning objective."}, {status: 400});
    }
    const result = await draft({sop, outcome, photos});
    if (!result.scenes.length) return Response.json({error: "Add the written procedure steps."}, {status: 400});
    return Response.json(result);
  } catch (error) {
    if (error instanceof InvalidDraftError) {
      console.warn("Draft failed validation after retry", {reason: error.message});
      return Response.json({error: "The model could not produce a complete 300–435-word draft. Try drafting again."}, {status: 502});
    }
    console.error("Script drafting failed", {
      type: error instanceof SyntaxError ? "invalid JSON" :
        error?.name === "TimeoutError" ? "provider timeout" :
        error instanceof TypeError ? "network or invalid configuration" :
        error?.message === "Missing Gemini API key." ? "missing Gemini API key" : "draft failed"
    });
    return Response.json({error: "Could not draft the script. Check the script model configuration and try again."}, {status: 502});
  }
}
