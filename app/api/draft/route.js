import { draft } from "../../../lib/draft.js";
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
  } catch {
    return Response.json({error: "Could not draft the script. Check the script model configuration and try again."}, {status: 502});
  }
}
