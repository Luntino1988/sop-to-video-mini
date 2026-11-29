import { draft, fallback, InvalidDraftError } from "../../../lib/draft.js";

export const maxDuration = 60;

function failureReason(error) {
  if (error instanceof InvalidDraftError || error instanceof SyntaxError) return "invalid_draft";
  if (error?.status === 429) return "rate_limit";
  if (error?.status === 401 || error?.status === 403) return "provider_access";
  if ([400, 404].includes(error?.status) || error?.code === "draft_configuration") return "configuration";
  if (error?.name === "TimeoutError" || error?.status === 504) return "timeout";
  return "provider_unavailable";
}

export async function POST(request) {
  const {sop, outcome, photos = []} = await request.json().catch(() => null) ?? {};
  if (typeof sop !== "string" || sop.trim().length < 20 || sop.length > 16000 ||
      typeof outcome !== "string" || !outcome.trim() || outcome.length > 240 ||
      !Array.isArray(photos) || photos.length > 8 || !photos.every(name => typeof name === "string")) {
    return Response.json({error: "Enter an SOP of 20–16,000 characters and a brief learning objective."}, {status: 400});
  }
  let result;
  try {
    result = await draft({sop, outcome, photos});
  } catch (error) {
    const reason = failureReason(error);
    console.warn("Using script worksheet after automatic drafting failed", {
      reason, upstreamStatus: Number.isInteger(error?.status) ? error.status : undefined
    });
    result = {...fallback(sop, outcome), mode: "worksheet", reason};
  }
  if (!result.scenes.length) return Response.json({error: "Add the written procedure steps."}, {status: 400});
  return Response.json(result, {headers: {"Cache-Control": "no-store"}});
}
