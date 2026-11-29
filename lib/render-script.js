import {fields, narrationWords, minNarrationWords, maxNarrationWords} from "./draft.js";

export function approvedScriptError(script, approved) {
  if (!approved || typeof script?.title !== "string" || !Array.isArray(script.scenes) ||
      !script.scenes.length || script.scenes.length > 14 ||
      !script.scenes.every(scene => scene && ["title", ...fields].every(field =>
        typeof scene[field] === "string" && scene[field].trim() && scene[field].length <= 3000) &&
        typeof scene.photo === "string")) {
    return "Approve a complete script before rendering.";
  }
  const count = narrationWords(script.scenes);
  return count < minNarrationWords || count > maxNarrationWords
    ? "Use 300–435 narration words for a 2–3 minute video."
    : null;
}
