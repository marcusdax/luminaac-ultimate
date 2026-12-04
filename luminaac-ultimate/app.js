// LuminAAC v0.19 — motion. Vanilla ES modules, no build step, works offline
// (except optional ARASAAC pictures). All data lives in localStorage.
import { CORE, FOLDERS, QUICK, SCALE, CALM_NEEDS, PLANS, SKIES } from "./vocab.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const WEEK = 7 * 24 * 3600 * 1000;

// ---------- Storage (fails soft: private windows still work) ----------
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem("luminaac:" + key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem("luminaac:" + key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  },
};

const DEFAULTS = {
  theme: "auto", cols: "6", pictos: true, labelsTop: false,
  voice: "", rate: 0.9, speakOnTap: true,
  motion: null,   // "still" | "calm" | "full"; null until the gate is answered
  train: false,   // word-train look for the sentence bar
  sky: "lantern", // ambient scene in Calm
};
const stored = store.get("settings", {});
const settings = { ...DEFAULTS, ...stored };
// v0.19: one motion level replaces the old "stillness" checkbox.
const LEVELS = ["still", "calm", "full"];
if (!LEVELS.includes(settings.motion)) settings.motion = stored.stillness ? "still" : null;
if (!SKIES.some((s) => s.id === settings.sky)) settings.sky = "lantern";
const motionChosen = () => store.get("motionChosen", false) === true;
const prefersStill = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const motionLevel = () => settings.motion || (prefersStill() ? "still" : "calm");
const data = {
  log: store.get("log", []),            // [{t, text, kind}]
  counts: store.get("counts", {}),      // word -> n
  pairs: store.get("pairs", {}),        // prev -> {next: n}
  moments: store.get("moments", []),
  custom: store.get("custom", []),      // [{w,e,c,f}]
  plans: store.get("plans", {}),        // planId -> stepsDone[]
  pictoIds: store.get("pictoIds", {}),  // word -> ARASAAC id | 0
};
const save = (k) => store.set(k, data[k]);

// ---------- State ----------
const state = { words: [], folder: "core", view: "talk", plan: PLANS[0].id, unlocked: false, breathing: null, breathingPaused: false };

const CLASS_NAMES = {
  people: "People", action: "Actions", describe: "Describing", thing: "Things & places",
  social: "Social", question: "Questions", negate: "Stop & no", little: "Little words",
};

function folderWords(id) {
  const base = id === "core" ? CORE : FOLDERS.find((f) => f.id === id)?.words ?? [];
  return base.concat(data.custom.filter((x) => x.f === id));
}
const lexicon = new Map();
function rebuildLexicon() {
  lexicon.clear();
  [...CORE, ...FOLDERS.flatMap((f) => f.words), ...data.custom].forEach((x) => {
    if (!lexicon.has(x.w.toLowerCase())) lexicon.set(x.w.toLowerCase(), x);
  });
}

// ---------- Speech ----------
let voices = [];
function loadVoices() {
  if (!("speechSynthesis" in window)) return;
  voices = speechSynthesis.getVoices().filter((v) => v.lang?.startsWith("en"));
  const sel = $("#voiceSelect");
  sel.length = 1;
  voices.forEach((v) => sel.add(new Option(`${v.name} (${v.lang})`, v.name)));
  sel.value = settings.voice;
}

function say(text, { onWord, onEnd } = {}) {
  if (!("speechSynthesis" in window)) { toast("This device can't speak aloud. The message is shown on screen."); onEnd?.(); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = voices.find((x) => x.name === settings.voice);
  if (v) u.voice = v;
  u.rate = Number(settings.rate);
  let gotBoundary = false;
  let timer;
  u.onboundary = (e) => {
    if (e.name && e.name !== "word") return;
    gotBoundary = true;
    clearInterval(timer);
    onWord?.(e.charIndex);
  };
  u.onstart = () => {
    onWord?.(0);
    // Some voices never send word boundaries; estimate pacing instead.
    let i = 0;
    const starts = [...text.matchAll(/\S+/g)].map((m) => m.index);
    timer = setInterval(() => {
      if (gotBoundary) return clearInterval(timer);
      i += 1;
      if (i < starts.length) onWord?.(starts[i]); else clearInterval(timer);
    }, 330 / u.rate);
  };
  u.onend = u.onerror = () => { clearInterval(timer); onEnd?.(); };
  speechSynthesis.speak(u);
}

function record(text, kind = "message") {
  data.log.push({ t: Date.now(), text, kind });
  if (data.log.length > 5000) data.log.splice(0, data.log.length - 5000);
  save("log");
}

// ---------- Strip ----------
function renderStrip(fresh = false) {
  const box = $("#stripWords");
  box.textContent = "";
  state.words.forEach((w, i) => {
    const s = document.createElement("span");
    s.className = "word" + (fresh && i === state.words.length - 1 ? " new" : "");
    s.textContent = w.w;
    box.append(s);
  });
  $("#strip").classList.toggle("has-words", state.words.length > 0);
  $("#strip").setAttribute("aria-label", state.words.length ? `Message: ${messageText()}. Tap to speak.` : "Message is empty");
}
const messageText = () => state.words.map((w) => w.w).join(" ");

function speakMessage() {
  if (!state.words.length) { toast("Add a word first"); return; }
  const text = messageText();
  const spans = $$("#stripWords .word");
  const starts = [];
  let pos = 0;
  state.words.forEach((w) => { starts.push(pos); pos += w.w.length + 1; });
  say(text, {
    onWord(ci) {
      let idx = starts.findLastIndex((s) => s <= ci);
      spans.forEach((s, j) => {
        s.classList.toggle("lit", j === idx);
        s.classList.toggle("done", j < idx);
      });
    },
    onEnd() { spans.forEach((s) => s.classList.remove("lit", "done")); },
  });
  record(text);
  state.words.forEach((w, i) => {
    const k = w.w.toLowerCase();
    data.counts[k] = (data.counts[k] || 0) + 1;
    if (i > 0) {
      const p = state.words[i - 1].w.toLowerCase();
      (data.pairs[p] ||= {})[k] = (data.pairs[p][k] || 0) + 1;
    }
  });
  save("counts"); save("pairs");
}

function addWord(item, sourceEl) {
  const level = motionLevel();
  const from = sourceEl?.getBoundingClientRect();
  const canTravel = !!from && from.width > 0 && level !== "still" &&
    typeof Element.prototype.animate === "function";
  state.words.push(item);
  // The ghost carries the word; without it the word settles in on its own.
  renderStrip(!canTravel);
  const target = $$("#stripWords .word").at(-1);
  if (canTravel && target) travelWord(item, from, sourceEl, target, level);
  if (settings.speakOnTap) say(item.w);
  renderNext();
}

// ---------- Travelling word: tile → sentence bar (v0.19) ----------
// One ghost chip flies from the tile to its place in the sentence. Nothing
// else animates, so the eye has a single thing to follow. In Still the word
// is simply there, which is also the fallback if Web Animations is missing.
let travel = null; // { ghost, target, timer }

function travelWord(item, from, sourceEl, target, level) {
  const to = target.getBoundingClientRect();
  if (!to.width || !to.height) return;

  if (travel) {
    travel.ghost.remove();
    clearTimeout(travel.timer);
    travel.target?.classList.remove("waiting");
    travel = null;
  }

  const fromFs = getComputedStyle(sourceEl).fontSize;
  const toFs = getComputedStyle(target).fontSize;
  const start = { left: from.left - 6, top: from.top - 4, width: from.width + 12, height: from.height + 8 };
  const end = { left: to.left - 4, top: to.top - 4, width: to.width + 8, height: to.height + 8 };
  const fromPx = parseFloat(fromFs) || 18;
  const toPx = parseFloat(toFs) || 32;
  const px = (n) => `${n.toFixed(1)}px`;

  const ghost = document.createElement("span");
  ghost.className = "travelling-word";
  ghost.dataset.c = item.c;
  ghost.textContent = item.w;
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.left = px(start.left);
  ghost.style.top = px(start.top);
  ghost.style.width = px(start.width);
  ghost.style.height = px(start.height);
  ghost.style.fontSize = fromFs;
  document.body.append(ghost);

  target.classList.add("waiting");

  const midT = 0.55;
  const midFs = fromPx + (toPx - fromPx) * midT;
  const anim = ghost.animate([
    {
      left: px(start.left), top: px(start.top), width: px(start.width), height: px(start.height),
      fontSize: fromFs, borderRadius: "12px", opacity: 1,
    },
    {
      offset: midT,
      left: px(start.left + (end.left - start.left) * midT),
      top: px(start.top + (end.top - start.top) * midT - 24),
      width: px(start.width + (end.width - start.width) * midT),
      height: px(Math.max(38, start.height + (end.height - start.height) * midT)),
      fontSize: `${midFs.toFixed(1)}px`, borderRadius: "14px", opacity: 1,
    },
    {
      left: px(end.left), top: px(end.top), width: px(end.width), height: px(end.height),
      fontSize: toFs, borderRadius: "6px", opacity: 0.96,
    },
  ], {
    duration: level === "full" ? 520 : 430,
    easing: "cubic-bezier(0.22, 0.85, 0.25, 1)",
  });

  const finish = () => {
    if (travel?.ghost === ghost) travel = null;
    ghost.remove();
    target.classList.remove("waiting");
    if (!target.isConnected) return;
    target.classList.add("landed");
    setTimeout(() => target.classList.remove("landed"), 460);
    if (settings.train && level === "full") coupleWord(target);
  };
  const timer = setTimeout(finish, 1400);
  const done = () => { clearTimeout(timer); finish(); };
  anim.addEventListener("finish", done);
  anim.addEventListener("cancel", done);
  travel = { ghost, target, timer };
}

function coupleWord(el) {
  if (!el?.isConnected) return;
  el.classList.add("couple");
  el.addEventListener("animationend", () => el.classList.remove("couple"), { once: true });
}

// ---------- Next-word ideas (learned locally from what's been said) ----------
const STARTERS = {
  people: ["want", "need", "like", "feel"],
  action: ["more", "help", "a break", "that"],
  negate: ["like", "want", "that", "go"],
  default: ["please", "more", "all done", "help"],
};
function renderNext() {
  const row = $("#nextRow");
  row.textContent = "";
  const last = state.words.at(-1);
  let ideas;
  if (!last) {
    ideas = ["I", "help", "what", "stop"];
    $("#nextLabel").textContent = "Start with";
  } else {
    const learned = Object.entries(data.pairs[last.w.toLowerCase()] || {})
      .sort((a, b) => b[1] - a[1]).map(([w]) => w);
    ideas = [...new Set([...learned, ...(STARTERS[last.c] || STARTERS.default)])]
      .filter((w) => w.toLowerCase() !== last.w.toLowerCase())
      .slice(0, 5);
    $("#nextLabel").textContent = "Next";
  }
  ideas.forEach((w) => {
    const item = lexicon.get(w.toLowerCase()) || { w, c: "little" };
    const b = document.createElement("button");
    b.type = "button";
    b.className = "next-chip";
    b.dataset.c = item.c;
    b.textContent = item.w;
    b.addEventListener("click", () => addWord(item, b));
    row.append(b);
  });
}

// ---------- Board ----------
function tile(item, onTap) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "tile";
  b.dataset.c = item.c;
  b.dataset.w = item.w;
  if (item.p) b.dataset.p = item.p; // pinned ARASAAC id when search picks the wrong sense
  b.setAttribute("aria-label", `${item.w}, ${CLASS_NAMES[item.c] || ""}`);
  const pic = document.createElement("span");
  pic.className = "pic";
  pic.setAttribute("aria-hidden", "true");
  pic.textContent = item.e || "";
  const label = document.createElement("span");
  label.className = "label";
  label.textContent = item.w;
  b.append(pic, label);
  b.addEventListener("click", () => onTap(item, label));
  return b;
}

function renderFolders() {
  const bar = $("#folders");
  bar.textContent = "";
  [{ id: "core", label: "Core words", e: "⭐" }, ...FOLDERS].forEach((f) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "folder";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(state.folder === f.id));
    b.innerHTML = `<span class="pic" aria-hidden="true">${f.e}</span>`;
    b.append(f.label);
    b.addEventListener("click", () => { state.folder = f.id; renderFolders(); renderGrid(); });
    bar.append(b);
  });
}

function renderGrid() {
  const grid = $("#grid");
  grid.setAttribute("role", "group");
  grid.style.setProperty("--cols", settings.cols);
  grid.textContent = "";
  const words = folderWords(state.folder);
  words.forEach((w) => grid.append(tile(w, addWord)));
  const used = [...new Set(words.map((w) => w.c))];
  $("#legend").innerHTML = used.map((c) => `<span data-c="${c}"><i></i>${CLASS_NAMES[c]}</span>`).join("");
  loadPictos(grid);
}

function renderQuick() {
  const q = $("#quick");
  q.textContent = "";
  QUICK.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "phrase";
    b.dataset.c = p.c;
    b.innerHTML = `<span class="pic" aria-hidden="true">${p.e}</span>`;
    b.append(p.w);
    b.addEventListener("click", () => { say(p.w); record(p.w, "quick"); });
    q.append(b);
  });
}

// ---------- ARASAAC pictograms (optional, cached ids, emoji fallback) ----------
const pictoQueue = [];
let pictoActive = 0;
function loadPictos(root) {
  if (!settings.pictos) return;
  $$(".tile", root).forEach((t) => {
    const w = t.dataset.w.toLowerCase();
    if (t.dataset.p) return setPicto(t, t.dataset.p);
    if (data.pictoIds[w] === 0) return;
    if (data.pictoIds[w]) return setPicto(t, data.pictoIds[w]);
    pictoQueue.push(t);
  });
  pumpPictos();
}
function setPicto(t, id) {
  const pic = $(".pic", t);
  const img = new Image();
  img.alt = "";
  img.decoding = "async";
  img.src = `https://static.arasaac.org/pictograms/${id}/${id}_300.png`;
  img.onload = () => { pic.textContent = ""; pic.append(img); };
}
function pumpPictos() {
  while (pictoActive < 4 && pictoQueue.length) {
    const t = pictoQueue.shift();
    const w = t.dataset.w.toLowerCase();
    if (data.pictoIds[w] !== undefined) { if (data.pictoIds[w]) setPicto(t, data.pictoIds[w]); continue; }
    pictoActive++;
    fetch(`https://api.arasaac.org/v1/pictograms/en/bestsearch/${encodeURIComponent(w)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        const id = list?.[0]?._id || 0;
        data.pictoIds[w] = id;
        save("pictoIds");
        if (id && t.isConnected) setPicto(t, id);
      })
      .catch(() => { /* offline: keep emoji, retry next session */ })
      .finally(() => { pictoActive--; pumpPictos(); });
  }
}

// ---------- Calm ----------
function renderCalm() {
  const box = $("#scale");
  box.textContent = "";
  SCALE.forEach((s) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "scale-btn";
    b.dataset.c = s.hue;
    b.setAttribute("aria-pressed", "false");
    b.innerHTML = `<b>${s.n}</b><span>${s.label}</span>`;
    b.addEventListener("click", () => pickScale(s, b));
    box.append(b);
  });
  const needs = $("#needs");
  needs.textContent = "";
  CALM_NEEDS.forEach((n) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "need";
    b.innerHTML = `<span class="pic" aria-hidden="true">${n.e}</span>`;
    b.append(n.w);
    b.addEventListener("click", () => { say(n.w); record(n.w, "calm"); });
    needs.append(b);
  });
  renderSkies();
  applySky();
}

// ---------- Ambient skies (v0.19) ----------
// One dark scene at a time, drifting slowly behind the breathing orb. In
// Still the scene holds as a still picture; in Calm it breathes with the orb.
function renderSkies() {
  const box = $("#skyPicker");
  box.textContent = "";
  SKIES.forEach((s) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sky-chip";
    b.dataset.sky = s.id;
    b.setAttribute("aria-pressed", String(settings.sky === s.id));
    b.title = s.note;
    const sw = document.createElement("i");
    sw.className = "sky-swatch";
    sw.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = s.label;
    b.append(sw, label);
    b.addEventListener("click", () => {
      settings.sky = s.id;
      store.set("settings", settings);
      applySky();
    });
    box.append(b);
  });
}

function applySky() {
  const scene = $("#scene");
  if (!scene) return;
  scene.dataset.sky = settings.sky;
  $$(".sky-chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sky === settings.sky)));
}

function pickScale(s, btn) {
  $$(".scale-btn").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
  say(s.say);
  record(s.say, "scale");
  const high = s.n >= 3;
  $("#calmRoom").hidden = !high;
  $("#partnerCard").hidden = !high;
  document.body.classList.toggle("low-arousal", s.n >= 4);
  if (high) startBreathing(); else stopBreathing();
  if (high) {
    // Phones show the scale on one screen; bring the sky into view once.
    const room = $("#calmRoom");
    requestAnimationFrame(() => {
      if (room.getBoundingClientRect().top > window.innerHeight - 140) {
        room.scrollIntoView({ behavior: motionLevel() === "still" ? "auto" : "smooth", block: "start" });
      }
    });
  }
}

function startBreathing() {
  stopBreathing();
  const scene = $("#scene");
  if (!scene) return;
  scene.classList.add("breathing");
  $("#breatheCue").textContent = "Breathe in";
  let inhale = true;
  state.breathing = setInterval(() => {
    inhale = !inhale;
    $("#breatheCue").textContent = inhale ? "Breathe in" : "Breathe out";
  }, 4000);
  $("#breatheToggle").textContent = "Pause breathing";
}

function pauseBreathing() {
  clearInterval(state.breathing);
  state.breathing = null;
  state.breathingPaused = true;
  $("#scene")?.classList.add("paused");
  $("#breatheToggle").textContent = "Resume breathing";
}

function stopBreathing() {
  clearInterval(state.breathing);
  state.breathing = null;
  state.breathingPaused = false;
  const scene = $("#scene");
  if (scene) scene.classList.remove("breathing", "paused");
  $("#breatheCue").textContent = "Breathe in";
  $("#breatheToggle").textContent = "Start breathing";
}

function toggleBreathing() {
  if (state.breathingPaused) startBreathing();
  else if (state.breathing) pauseBreathing();
  else startBreathing();
}

// ---------- Plans ----------
function renderPlans() {
  const picker = $("#planPicker");
  picker.textContent = "";
  PLANS.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "folder";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(state.plan === p.id));
    b.innerHTML = `<span class="pic" aria-hidden="true">${p.e}</span>`;
    b.append(p.title);
    b.addEventListener("click", () => { state.plan = p.id; renderPlans(); });
    picker.append(b);
  });

  const plan = PLANS.find((p) => p.id === state.plan);
  const done = new Set(data.plans[plan.id] || []);
  const current = plan.steps.findIndex((_, i) => !done.has(i));

  const ft = $("#firstThen");
  if (current === -1) {
    ft.innerHTML = `<div class="ft-card now"><small>Finished</small><strong>🎉 All done</strong></div>
      <div class="ft-card"><button class="ghost-btn" type="button" id="planReset">Start again</button></div>`;
    $("#planReset").addEventListener("click", () => { data.plans[plan.id] = []; save("plans"); renderPlans(); });
  } else {
    const now = plan.steps[current];
    const then = plan.steps[current + 1];
    ft.innerHTML = `<div class="ft-card now"><small>Now</small><strong><span aria-hidden="true">${now.e}</span>${now.t}</strong></div>
      <div class="ft-card"><small>Then</small><strong><span aria-hidden="true">${then ? then.e : "🏁"}</span>${then ? then.t : "All done"}</strong></div>`;
  }

  const list = $("#steps");
  list.textContent = "";
  plan.steps.forEach((s, i) => {
    const li = document.createElement("li");
    li.className = "step" + (done.has(i) ? " done" : "") + (i === current ? " current" : "");
    li.innerHTML = `<div class="step-pic" aria-hidden="true">${s.e}</div>
      <div><h3></h3><div class="step-says"></div></div>
      <button class="check-btn" type="button" aria-pressed="${done.has(i)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>`;
    $("h3", li).textContent = s.t;
    $(".check-btn", li).setAttribute("aria-label", `${s.t}: ${done.has(i) ? "done" : "mark done"}`);
    s.say.forEach((p) => {
      const c = document.createElement("button");
      c.type = "button";
      c.className = "say-chip";
      c.textContent = p;
      c.addEventListener("click", () => { say(p); record(p, "plan"); });
      $(".step-says", li).append(c);
    });
    $(".check-btn", li).addEventListener("click", () => {
      done.has(i) ? done.delete(i) : done.add(i);
      data.plans[plan.id] = [...done];
      save("plans");
      renderPlans();
    });
    list.append(li);
  });
}

// ---------- Caregiver ----------
function renderCare() {
  const since = Date.now() - WEEK;
  const week = data.log.filter((x) => x.t >= since);
  const msgs = week.filter((x) => x.kind === "message");
  const words = msgs.reduce((n, x) => n + x.text.split(/\s+/).length, 0);
  const calm = week.filter((x) => x.kind === "scale" || x.kind === "calm").length;
  $("#stats").innerHTML = `<div><dt>Messages</dt><dd>${week.filter((x) => x.kind !== "scale").length}</dd></div>
    <div><dt>Words built</dt><dd>${words}</dd></div><div><dt>Calm visits</dt><dd>${calm}</dd></div>`;

  const top = Object.entries(data.counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const bars = $("#bars");
  bars.textContent = "";
  if (!top.length) {
    bars.innerHTML = `<li class="empty">Words will appear here after the first spoken message.</li>`;
  } else {
    const max = top[0][1];
    top.forEach(([w, n]) => {
      const item = lexicon.get(w) || { c: "little" };
      const li = document.createElement("li");
      li.dataset.c = item.c;
      li.innerHTML = `<span></span><span class="bar"><i style="width:${(n / max) * 100}%"></i></span><span class="n">${n}</span>`;
      li.firstChild.textContent = w;
      bars.append(li);
    });
  }

  const ml = $("#moments");
  ml.textContent = "";
  data.moments.slice().reverse().forEach((m) => {
    const li = document.createElement("li");
    li.innerHTML = `<b></b><span></span><br /><small></small>`;
    li.children[0].textContent = m.sign;
    li.children[1].textContent = `Means: ${m.meaning}`;
    li.children[3].textContent = [m.context, new Date(m.t).toLocaleDateString()].filter(Boolean).join(", ");
    ml.append(li);
  });

  const fs = $("#folderSelect");
  if (!fs.length) {
    [{ id: "core", label: "Core words" }, ...FOLDERS].forEach((f) => fs.add(new Option(f.label, f.id)));
  }
  const cl = $("#customList");
  cl.textContent = "";
  data.custom.forEach((c, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span></span><button type="button">Remove</button>`;
    li.firstChild.textContent = `${c.e || ""} ${c.w}`;
    li.lastChild.setAttribute("aria-label", `Remove ${c.w}`);
    li.lastChild.addEventListener("click", () => {
      data.custom.splice(i, 1); save("custom"); rebuildLexicon(); renderCare(); renderGrid();
    });
    cl.append(li);
  });
}

function bindCareForms() {
  $("#momentForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    data.moments.push({ t: Date.now(), sign: f.get("sign").trim(), meaning: f.get("meaning").trim(), context: f.get("context").trim() });
    save("moments");
    e.target.reset();
    renderCare();
    toast("Moment saved");
  });
  $("#wordForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    data.custom.push({ w: f.get("w").trim(), e: f.get("e").trim(), c: f.get("c"), f: f.get("f") });
    save("custom");
    rebuildLexicon();
    e.target.reset();
    renderCare();
    renderGrid();
    toast("Word added");
  });

  const form = $("#settings");
  form.addEventListener("change", () => {
    const level = form.querySelector('input[name="motion"]:checked')?.value;
    if (level) {
      settings.motion = level;
      store.set("motionChosen", true);
    }
    Object.assign(settings, {
      theme: form.theme.value, cols: form.cols.value, pictos: form.pictos.checked,
      labelsTop: form.labelsTop.checked, voice: form.voice.value, rate: Number(form.rate.value),
      speakOnTap: form.speakOnTap.checked, train: form.train.checked,
    });
    store.set("settings", settings);
    applySettings();
    renderGrid();
  });
  $("#testVoice").addEventListener("click", () => say("Hello. This is my voice."));

  $("#exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), settings, ...data, pictoIds: undefined }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `luminaac-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $("#resetBtn").addEventListener("click", () => {
    if (!confirm("Erase message history, word counts and moments on this device? Custom words and settings stay.")) return;
    data.log = []; data.counts = {}; data.pairs = {}; data.moments = [];
    ["log", "counts", "pairs", "moments"].forEach(save);
    renderCare();
    renderNext();
    toast("History erased");
  });
}

// Press-and-hold keeps the caregiver area out of reach of accidental taps.
function bindCareLock() {
  const btn = $("#careBtn");
  let start = 0, raf = 0;
  const HOLD = 2000;
  const tick = () => {
    const p = Math.min(1, (performance.now() - start) / HOLD);
    btn.style.setProperty("--hold", p);
    if (p >= 1) { cancel(); state.unlocked = true; show("care"); return; }
    raf = requestAnimationFrame(tick);
  };
  const begin = () => {
    if (state.view === "care") return;
    start = performance.now();
    btn.classList.add("holding");
    raf = requestAnimationFrame(tick);
  };
  const cancel = () => { cancelAnimationFrame(raf); btn.classList.remove("holding"); btn.style.setProperty("--hold", 0); };
  btn.addEventListener("pointerdown", begin);
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, cancel));
  btn.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); begin(); } });
  btn.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") cancel(); });
  btn.addEventListener("click", () => { if (state.view !== "care") toast("Press and hold to open"); });
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
  $("#lockBtn").addEventListener("click", () => show("talk"));
}

// ---------- Motion gate (v0.19) ----------
// One question, asked once, on the first open. It sets the only motion switch
// in the app. Esc keeps the preselected level instead of asking again.
function commitMotion(level, { quiet = false } = {}) {
  settings.motion = level;
  if (level === "full") settings.train = true;
  store.set("settings", settings);
  store.set("motionChosen", true);
  applySettings();
  closeGate();
  if (!quiet) toast({ still: "Still screen on", calm: "Calm motion on", full: "More motion on" }[level] || "Motion set");
}

function openGate() {
  const dialog = $("#motionGate");
  if (!dialog) return;
  const level = motionLevel();
  const checked = dialog.querySelector(`input[name="motion"][value="${level}"]`) ||
    dialog.querySelector('input[name="motion"][value="calm"]');
  if (checked) checked.checked = true;
  const tag = dialog.querySelector(".gate-tag");
  if (tag) tag.hidden = level !== "calm";
  if (typeof dialog.showModal === "function") {
    try { dialog.showModal(); } catch { showGateFallback(dialog); }
  } else showGateFallback(dialog);
  requestAnimationFrame(() => checked?.focus({ preventScroll: true }));
}

function showGateFallback(dialog) {
  dialog.setAttribute("open", "");
  dialog.classList.add("fallback");
  document.body.classList.add("gate-open");
}

function closeGate() {
  const dialog = $("#motionGate");
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else {
    dialog.removeAttribute("open");
    dialog.classList.remove("fallback");
    document.body.classList.remove("gate-open");
  }
  $("#main").focus({ preventScroll: true });
}

function maybeShowGate() {
  if (!motionChosen()) openGate();
}

function bindMotionGate() {
  const dialog = $("#motionGate");
  if (!dialog) return;
  $("#motionForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const level = new FormData(e.target).get("motion");
    commitMotion(String(level || motionLevel()));
  });
  $("#gateSkip").addEventListener("click", () => commitMotion("calm"));
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    const level = dialog.querySelector('input[name="motion"]:checked')?.value || motionLevel();
    commitMotion(String(level), { quiet: true });
  });
}

// ---------- Views ----------
function show(view) {
  if (view === "care" && !state.unlocked) return;
  if (view !== "care") state.unlocked = false;
  state.view = view;
  $$(".view").forEach((v) => (v.hidden = v.id !== `view-${view}`));
  $$(".nav-btn").forEach((b) => {
    const v = b.dataset.view || "care";
    v === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
  if (view !== "calm") { stopBreathing(); document.body.classList.remove("low-arousal"); }
  if (view === "care") renderCare();
  if (view === "plans") renderPlans();
  const viewEl = $(`#view-${view}`);
  if (viewEl && motionLevel() !== "still") {
    viewEl.classList.remove("view-in");
    void viewEl.offsetWidth;
    viewEl.classList.add("view-in");
  }
  placeNavLit();
  $("#main").focus({ preventScroll: true });
}

function applySettings() {
  const root = document.documentElement;
  if (settings.theme === "auto") root.removeAttribute("data-theme");
  else root.dataset.theme = settings.theme === "day" ? "day" : settings.theme;
  const level = motionLevel();
  root.dataset.motion = level;
  document.body.classList.toggle("still", level === "still");
  document.body.classList.toggle("labels-top", settings.labelsTop);
  $("#strip")?.classList.toggle("train", !!settings.train);
  syncSettingsForm();
  placeNavLit();
}

function syncSettingsForm() {
  const form = $("#settings");
  if (!form) return;
  form.theme.value = settings.theme;
  form.cols.value = settings.cols;
  form.pictos.checked = !!settings.pictos;
  form.labelsTop.checked = !!settings.labelsTop;
  form.rate.value = settings.rate;
  form.speakOnTap.checked = !!settings.speakOnTap;
  form.train.checked = !!settings.train;
  const radio = form.querySelector(`input[name="motion"][value="${motionLevel()}"]`);
  if (radio) radio.checked = true;
}

// The lit rail under the active section slides between hubs; it is the only
// moving thing outside Calm. It reads the current aria-current, so keyboard
// and screen-reader state stay the source of truth.
function placeNavLit() {
  const nav = $(".nav");
  const lit = $("#navLit");
  const active = $('.nav-btn[aria-current="page"]');
  if (!nav || !lit) return;
  if (!active) { lit.style.opacity = "0"; return; }
  const n = nav.getBoundingClientRect();
  const b = active.getBoundingClientRect();
  const w = Math.max(18, Math.min(40, b.width * 0.34));
  lit.style.opacity = "1";
  lit.style.width = `${w}px`;
  lit.style.transform = `translate(${b.left - n.left + (b.width - w) / 2}px, ${b.top - n.top + b.height - 10}px)`;
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2400);
}

// ---------- Boot ----------
rebuildLexicon();
applySettings();
renderStrip();
renderQuick();
renderNext();
renderFolders();
renderGrid();
renderCalm();
bindCareForms();
bindCareLock();
loadVoices();
if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = loadVoices;

$("#btnSpeak").addEventListener("click", speakMessage);
$("#strip").addEventListener("click", speakMessage);
$("#btnBack").addEventListener("click", () => { state.words.pop(); renderStrip(); renderNext(); });
$("#btnClear").addEventListener("click", () => { state.words = []; renderStrip(); renderNext(); });
$("#breatheToggle").addEventListener("click", toggleBreathing);
$$(".nav-btn[data-view]").forEach((b) => b.addEventListener("click", () => show(b.dataset.view)));

bindMotionGate();
maybeShowGate();
addEventListener("resize", () => requestAnimationFrame(placeNavLit));
document.addEventListener("visibilitychange", () => {
  document.documentElement.classList.toggle("tab-paused", document.hidden);
});
document.fonts?.ready.then(placeNavLit);
