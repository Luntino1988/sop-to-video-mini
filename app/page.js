"use client";

import {useEffect, useRef, useState} from "react";
import {
  ArrowDownToLine, ArrowRight, Check, ChevronLeft, ChevronRight, CircleHelp,
  ClipboardList, Clapperboard, FileText, Film, ImagePlus, LoaderCircle,
  LockKeyhole, NotebookPen, Play, ShieldCheck, Upload, X
} from "lucide-react";
import {fields, narrationWords, minNarrationWords, maxNarrationWords} from "../lib/draft";

const steps = [
  {title: "Add your SOP", description: "Procedure & photos", icon: ClipboardList},
  {title: "Review script", description: "Edit & approve", icon: NotebookPen},
  {title: "Get your video", description: "Preview & download", icon: Film}
];
const fieldLabels = {
  title: "Step title", action: "Show the step", reason: "Explain why it matters", mistake: "Show the common mistake"
};
const worksheetReasons = {
  invalid_draft: "The model returned an incomplete draft.",
  rate_limit: "The model provider is limiting requests.",
  provider_access: "The model provider denied access.",
  configuration: "The model provider rejected the configuration.",
  timeout: "The model provider timed out.",
  provider_unavailable: "The model provider is temporarily unavailable."
};
const fieldId = (index, field) => "scene-" + (index + 1) + "-" + field;

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const heicTypes = ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"];
const isHeic = file => heicTypes.includes(file.type) ||
  (!imageTypes.includes(file.type) && /\.hei[cf]$/i.test(file.name));

function PhotoPreview({file}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url && <img className="photo-preview" src={url} alt={file.name}/>;
}

export default function Page() {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState("paste");
  const [sop, setSop] = useState("");
  const [fileName, setFileName] = useState("");
  const [outcome, setOutcome] = useState("");
  const [photos, setPhotos] = useState([]);
  const [script, setScript] = useState(null);
  const [voice, setVoice] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [video, setVideo] = useState("");
  const [token, setToken] = useState("");
  const [renderProgress, setRenderProgress] = useState("");
  const [correction, setCorrection] = useState(false);
  const [used, setUsed] = useState(false);
  const [note, setNote] = useState("");
  const [approved, setApproved] = useState(false);
  const [confirmedChecklist, setConfirmedChecklist] = useState(false);
  const [help, setHelp] = useState(false);
  const photoInput = useRef(null);
  const sopInput = useRef(null);
  const draftBaseline = useRef("");
  const scenes = script?.scenes ?? [];
  const count = narrationWords(scenes);
  const missing = scenes.flatMap((scene, index) =>
    Object.keys(fieldLabels).filter(field => !scene[field].trim()).map(field => ({
      id: fieldId(index, field), message: "Step " + (index + 1) + " · “" + fieldLabels[field] + "” is empty."
    })));
  const blockers = missing.map(field => field.message);
  if (count < minNarrationWords || count > maxNarrationWords) {
    const adjustment = count < minNarrationWords
      ? "add " + (minNarrationWords - count) + " words"
      : "remove " + (count - maxNarrationWords) + " words";
    blockers.push("Narration is " + count + " words. Use 300–435 words (" + adjustment + ").");
  }
  if (!approved) blockers.push("Tick the approval checkbox.");
  if (correction && !note.trim()) blockers.push("Describe the factual error you’re correcting.");
  if (correction && draftBaseline.current === JSON.stringify(scenes)) blockers.push("Edit the affected scene.");
  const estimate = Math.round(count / 2.5);

  useEffect(() => {
    fetch("/api/voice").then(response => response.json()).then(result => setVoice(result.mode)).catch(() => setVoice("unknown"));
  }, []);
  useEffect(() => () => { if (video) URL.revokeObjectURL(video); }, [video]);

  async function importSop(file) {
    if (!file) return;
    setError("");
    setBusy("import");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/sop", {method: "POST", body});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setFileName(file.name);
      setSop(data.value);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(""); }
  }

  async function addPhotos(files) {
    if (busy) return;
    setError("");
    const incoming = [...files];
    if (incoming.length === 0) return;
    const jpegName = file => isHeic(file) ? file.name + ".jpg" : file.name;
    if (incoming.some(file => file.size > 3_000_000 || (!imageTypes.includes(file.type) && !isHeic(file)))) {
      setError("Choose JPG, PNG, WebP or HEIC (including HEIF) photos under 3 MB each.");
      return;
    }
    if (new Set([...photos.map(file => file.name), ...incoming.map(jpegName)]).size > 8) {
      setError("Add up to eight equipment photos.");
      return;
    }
    setBusy("photos");
    try {
      const converted = [];
      for (const file of incoming) {
        if (!isHeic(file)) {
          converted.push(file);
          continue;
        }
        const {heicTo} = await import("heic-to");
        const jpeg = await heicTo({blob: file, type: "image/jpeg", quality: 0.8});
        if (jpeg.size > 3_000_000) {
          setError("The converted photo exceeds 3 MB. Choose a smaller JPG, PNG, WebP or HEIC photo.");
          return;
        }
        converted.push(new File([jpeg], jpegName(file), {type: "image/jpeg"}));
      }
      setPhotos([...new Map([...photos, ...converted].map(file => [file.name, file])).values()]);
    } catch {
      setError("Could not convert the HEIC photo. Choose a valid JPG, PNG, WebP or HEIC (including HEIF) photo.");
    } finally {
      setBusy("");
    }
  }

  async function createDraft(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy("draft");
    try {
      const response = await fetch("/api/draft", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({sop, outcome, photos: photos.map(file => file.name)})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setScript(data);
      setApproved(false);
      setCorrection(false);
      setStep(1);
      window.scrollTo(0, 0);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(""); }
  }

  function edit(index, field, value) {
    setApproved(false);
    setScript(current => ({...current, scenes: current.scenes.map((scene, position) =>
      position === index ? {...scene, [field]: value} : scene)}));
  }

  async function render(event) {
    event.preventDefault();
    if (busy || blockers.length) return;
    setError("");
    setBusy("render");
    try {
      setRenderProgress("Preparing the video…");
      const approvedScript = {...script, scenes: script.scenes.map(scene => ({
        ...scene, ...Object.fromEntries(fields.map(field => [field, scene[field].trim().replace(/\s+/g, " ")]))
      }))};
      const currentVoice = voice === "placeholder" || voice === "elevenlabs"
        ? voice : (await (await fetch("/api/voice")).json()).mode;
      let blob;
      if (currentVoice === "placeholder") {
        setRenderProgress("Rendering the local test video…");
        const body = new FormData();
        body.append("approved", "yes");
        body.append("script", JSON.stringify(approvedScript));
        photos.forEach(photo => body.append("photos", photo));
        if (correction) {
          body.append("previous", token);
          body.append("note", note);
        }
        const response = await fetch("/api/render", {method: "POST", body});
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error || "Could not render this video. Try again.");
        }
        blob = await response.blob();
        setToken(response.headers.get("X-Video-Token"));
      } else if (currentVoice === "elevenlabs") {
        const {renderInBrowser} = await import("../lib/browser-video");
        blob = await renderInBrowser(approvedScript, photos, setRenderProgress);
      } else {
        throw new Error("ElevenLabs voiceover is unavailable on this host.");
      }
      setVoice(currentVoice);
      setVideo(URL.createObjectURL(blob));
      setUsed(correction);
      setCorrection(false);
      setStep(2);
      window.scrollTo(0, 0);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(""); }
  }

  function startCorrection() {
    draftBaseline.current = JSON.stringify(script.scenes);
    setApproved(false);
    setCorrection(true);
    setStep(1);
    window.scrollTo(0, 0);
  }

  return <>
    <header className="topbar"><div className="top-inner">
      <div className="brand"><span className="brand-icon"><Clapperboard size={20}/></span><span>SOP<span className="brand-accent">to</span>Video</span><span className="version">MINI</span></div>
      <button type="button" className="help" aria-expanded={help} onClick={() => setHelp(!help)}><CircleHelp size={17}/> <span>How it works</span></button>
    </div></header>
    <main className="layout">
      <aside className="sidebar">
        <div className="rail-heading">Your workflow</div>
        <ol className="steps">{steps.map(({title, description, icon: Icon}, index) => <li key={title} className={step === index ? "current" : ""} aria-current={step === index ? "step" : undefined}>
          <span className="step-icon">{index < step ? <Check size={18}/> : <Icon size={18}/>}</span><span><strong>{title}</strong><small>{description}</small></span>{step === index && <ChevronRight className="step-arrow" size={16}/>}
        </li>)}</ol>
        <section className="notice">
          <ShieldCheck size={19}/>
          <div><strong>Training aid only</strong><p>This video does not replace mandatory WSQ training, accredited certification, required supervision, or practical competency assessment.</p></div>
        </section>
      </aside>
      <div className="main">
        {help && <section className="help-panel"><strong>From SOP to staff training video</strong><p>Add an English operational checklist and real equipment photos. Review the three parts of each scene, approve the script, then download the MP4. You can edit factual errors and render once more.</p></section>}
        <div className="intro"><div className="eyebrow"><span/> STEP 0{step + 1} <span className="divider"/> 0{steps.length}</div>
          <h1>{step === 0 ? "Add your SOP" : step === 1 ? (correction ? "Correct the script" : "Review your script") : "Your video is ready"}</h1>
          <p>{step === 0 ? "Turn a written procedure into a 2–3 minute staff training video." : step === 1 ? "Check the facts and approve the narration before creating the video." : "Preview the training video and download it to share with your team."}</p>
        </div>
        {step === 0 && <form className="card" onSubmit={createDraft}>
          <section className="form-section">
            <h2><FileText size={19}/> Written SOP <span className="required">*</span></h2>
            <p>Paste the procedure or upload a document.</p>
            <div className="tabs" aria-label="SOP input method">
              <button type="button" className={mode === "paste" ? "selected" : ""} aria-pressed={mode === "paste"} onClick={() => setMode("paste")}>Paste text</button>
              <button type="button" className={mode === "upload" ? "selected" : ""} aria-pressed={mode === "upload"} onClick={() => setMode("upload")}>Upload file</button>
            </div>
            <input ref={sopInput} type="file" accept=".txt,.md,.docx,.pdf" hidden onChange={event => {importSop(event.target.files[0]); event.target.value = "";}}/>
            {mode === "upload" && <button className="drop sop-drop" type="button" disabled={Boolean(busy)} onClick={() => sopInput.current.click()} onDragOver={event => event.preventDefault()} onDrop={event => {event.preventDefault(); if (!busy) importSop(event.dataTransfer.files[0]);}}>
              <Upload size={21}/><strong>{busy === "import" ? "Reading document…" : fileName || "Choose or drop your SOP file"}</strong><small>TXT, MD, DOCX or text PDF · up to 4 MB</small>
            </button>}
            {(mode === "paste" || sop) && <>
              <textarea aria-label="Written SOP" required minLength={20} maxLength={16000} value={sop} onChange={event => setSop(event.target.value)} placeholder={"Example: Prepare the cleaning kit\n1. Check that the caddy is clean and dry.\n2. Put the labelled supplies in the caddy.\n3. Check the kit against the equipment list."}/>
              <div className="under-field"><span>Use a safe, routine operational checklist.</span><span>{sop.length.toLocaleString()} / 16,000</span></div>
            </>}
          </section>
          <section className="form-section">
            <h2><ImagePlus size={19}/> Equipment photos <span className="optional">Optional</span></h2>
            <p>Upload real photos of the equipment staff need to recognise.</p>
            <input ref={photoInput} type="file" accept={[...imageTypes, ...heicTypes, ".heic", ".heif"].join(",")} multiple hidden disabled={Boolean(busy)} onChange={event => {addPhotos(event.target.files); event.target.value = "";}}/>
            <button className="drop" type="button" disabled={Boolean(busy)} onClick={() => photoInput.current.click()} onDragOver={event => event.preventDefault()} onDrop={event => {event.preventDefault(); addPhotos(event.dataTransfer.files);}}>
              <span className="upload-icon"><Upload size={19}/></span><strong>{busy === "photos" ? "Preparing photos…" : <>Click to upload <span>or drag and drop</span></>}</strong><small>JPG, PNG, WebP, HEIC or HEIF · up to 8 photos</small>
            </button>
            {photos.length > 0 && <ul className="files">{photos.map(file => <li key={file.name}><span>{file.name}</span><button type="button" disabled={Boolean(busy)} aria-label={"Remove " + file.name} onClick={() => setPhotos(photos.filter(photo => photo !== file))}><X size={15}/></button></li>)}</ul>}
          </section>
          <section className="form-section objective">
            <h2><span className="target">◎</span> Learning objective <span className="required">*</span></h2>
            <p>What should staff be able to do after watching?</p>
            <input aria-label="Learning objective" value={outcome} maxLength={240} onChange={event => setOutcome(event.target.value)} placeholder="e.g. Prepare a complete cleaning kit before the shift." required/>
            <label className="confirm"><input type="checkbox" checked={confirmedChecklist} onChange={event => setConfirmedChecklist(event.target.checked)} required/> This SOP covers a safe, routine operational checklist.</label>
          </section>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions"><span><LockKeyhole size={15}/> Script approval required before rendering</span>
            <button className="primary" disabled={Boolean(busy) || sop.trim().length < 20 || !outcome.trim() || !confirmedChecklist}>{busy === "draft" ? <><LoaderCircle className="spin" size={17}/> Drafting…</> : <>Draft script <ArrowRight size={17}/></>}</button>
          </div>
        </form>}
        {step === 1 && <form className="card" onSubmit={render}>
          {script.mode === "worksheet" && <div className="banner">{worksheetReasons[script.reason] && <>{worksheetReasons[script.reason]} </>}Draft worksheet · Fill in why each step matters and the common mistake to avoid. Edit the narration to reach 300–435 words, then review and approve the script.</div>}
          <section className="form-section">
            <h2><NotebookPen size={19}/> {script.title}</h2>
            <p>{count} narration words · about {Math.floor(estimate / 60)}:{String(estimate % 60).padStart(2, "0")} at 150 words per minute. Aim for 300–435 words.</p>
            <p>{voice === "elevenlabs" ? "Voiceover: ElevenLabs English narration." : voice === "placeholder" ? "Voiceover: placeholder synthetic English voice for testing. ElevenLabs activates when configured." : voice === "unavailable" ? "Voiceover is unavailable on this host." : "Checking voiceover configuration…"}</p>
            {correction && <label className="field">What factual error are you correcting?<textarea required maxLength={2000} value={note} onChange={event => setNote(event.target.value)} placeholder="Describe the factual error, then edit the affected scene below."/></label>}
          </section>
          <fieldset disabled={Boolean(busy)}>
            {script.scenes.map((scene, index) => <section className="form-section scene" key={index}>
              <label className="field">Step {index + 1} title <input id={fieldId(index, "title")} required maxLength={100} value={scene.title} onChange={event => edit(index, "title", event.target.value)}/></label>
              {fields.map(field => <label className="field" key={field}>{fieldLabels[field]}<textarea id={fieldId(index, field)} required maxLength={3000} value={scene[field]} onChange={event => edit(index, field, event.target.value)}/></label>)}
              <label className="field">Equipment photo<select value={scene.photo} onChange={event => edit(index, "photo", event.target.value)}>
                <option value="">Simple step diagram (when a photo cannot show the step)</option>
                {photos.map(file => <option key={file.name}>{file.name}</option>)}
              </select></label>
              {scene.photo && <PhotoPreview key={scene.photo} file={photos.find(file => file.name === scene.photo)}/>}
            </section>)}
          </fieldset>
          <section className="form-section">
            <label className="confirm"><input type="checkbox" required checked={approved} disabled={Boolean(busy)} onChange={event => setApproved(event.target.checked)}/> I checked the facts, reviewed the visuals, and approve this script for rendering.</label>
          </section>
          {error && <p className="error" role="alert">{error}</p>}
          {busy === "render" && <p className="banner" role="status">{renderProgress} Keep this page open.</p>}
          <div aria-live="polite">
            {blockers.length > 0 && <section className="banner">
              <strong>Before you can render</strong>
              <ul id="approval-blockers">{blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>
              {missing.length > 0 && <button type="button" className="link-button" disabled={Boolean(busy)}
                onClick={() => {
                  const field = document.getElementById(missing[0].id);
                  field?.focus({preventScroll: true});
                  field?.scrollIntoView({block: "center"});
                }}>Go to first missing field</button>}
            </section>}
          </div>
          <div className="actions">
            <button type="button" className="link-button" disabled={Boolean(busy)} onClick={() => {setStep(correction ? 2 : 0); setError(""); window.scrollTo(0, 0);}}><ChevronLeft size={17}/> Back</button>
            <button className="primary" disabled={Boolean(busy) || blockers.length > 0} aria-describedby={blockers.length ? "approval-blockers" : undefined}>{busy === "render" ? <><LoaderCircle className="spin" size={17}/> Rendering…</> : <><Play size={16}/> {correction ? "Approve and re-render" : "Approve and render"}</>}</button>
          </div>
        </form>}
        {step === 2 && <div className="card">
          <section className="form-section"><h2><Clapperboard size={19}/> {script.title}</h2>
            <p>{voice === "placeholder" ? "Test export · Placeholder voice" : "MP4 · English narration and burned-in subtitles"}</p>
            <video className="preview" controls playsInline src={video}/>
            <p>{used ? "Your factual correction has been rendered." : "One factual correction round is available."}</p>
          </section>
          <div className="actions">
            {!used ? <button className="link-button" onClick={startCorrection}><NotebookPen size={17}/> Flag a factual error</button> : <span><Check size={16}/> Correction complete</span>}
            <a className="primary" href={video} download="staff-training.mp4"><ArrowDownToLine size={17}/> Download MP4</a>
          </div>
        </div>}
        <footer>Staff training studio <span>·</span> English SOPs</footer>
      </div>
    </main>
  </>;
}
