import {mkdtemp, mkdir, rm, writeFile, stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {approvedScriptError} from "../../../lib/render-script.js";
import {renderVideo} from "../../../lib/video.js";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request) {
  if (process.env.VERCEL) {
    return Response.json({error: "Assemble the MP4 in the browser on this host."}, {status: 404});
  }
  let dir, lock;
  try {
    const form = await request.formData();
    const script = JSON.parse(form.get("script"));
    const previous = form.get("previous");
    const note = form.get("note");
    const error = approvedScriptError(script, form.get("approved") === "yes");
    if (error) return Response.json({error}, {status: 400});
    const state = join(tmpdir(), "sop-mini-corrections");
    await mkdir(state, {recursive: true, mode: 0o700});
    if (previous) {
      if (!/^[0-9a-f-]{36}$/.test(previous) || typeof note !== "string" || !note.trim() || note.length > 2000) {
        return Response.json({error: "Describe the factual correction before rendering again."}, {status: 400});
      }
      const record = join(state, previous);
      try { await stat(record); } catch {
        return Response.json({error: "This video cannot be corrected from this session."}, {status: 409});
      }
      try {
        const target = record + ".used";
        await mkdir(target);
        lock = target;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        return Response.json({error: "The correction is already rendering or has been used."}, {status: 409});
      }
    }
    dir = await mkdtemp(join(tmpdir(), "sop-mini-render-"));
    const photoFiles = new Map();
    for (const [index, file] of form.getAll("photos").entries()) {
      if (index >= 8 || typeof file === "string" || file.size > 3_000_000 ||
          !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("Use up to eight JPG, PNG or WebP photos, at most 3 MB each.");
      }
      const name = "photo-" + index + "." + {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[file.type];
      await writeFile(join(dir, name), Buffer.from(await file.arrayBuffer()));
      photoFiles.set(file.name, name);
    }
    if (script.scenes.some(scene => scene.photo && !photoFiles.has(scene.photo))) {
      throw new Error("Reattach the photo selected for each scene before rendering.");
    }
    const video = await renderVideo(dir, script, photoFiles);
    const token = previous || randomUUID();
    if (!previous) await writeFile(join(state, token), "", {mode: 0o600});
    lock = undefined;
    return new Response(new Uint8Array(video), {headers: {
      "Content-Type": "video/mp4", "Cache-Control": "no-store", "X-Video-Token": token,
      "Content-Disposition": 'attachment; filename="staff-training.mp4"'
    }});
  } catch (error) {
    if (lock) await rm(lock, {recursive: true, force: true});
    console.error("Video render failed", error.message.slice(0, 1000));
    return Response.json({error: error.code ? "Could not render the video. Check that FFmpeg, FFprobe and the required filters are installed." : error.message}, {status: 500});
  } finally {
    if (dir) await rm(dir, {recursive: true, force: true});
  }
}
