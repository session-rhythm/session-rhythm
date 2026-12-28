import { summarize, reading, durationMinutes, workingSets, volumeKg } from "./calc.js";

const $ = (id) => document.getElementById(id);
const fmtNum = (n) => (n === null || n === undefined ? "—" : n.toLocaleString("en-GB"));

function show(el) { el.hidden = false; }
function hide(el) { el.hidden = true; }

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function deltaClass(v) {
  if (v === null || v === 0) return "flat";
  return v > 0 ? "up" : "down";
}

function deltaText(v, unit) {
  if (v === null) return "no earlier sessions to compare";
  if (v === 0) return `no change${unit ? " in " + unit : ""}`;
  return `${v > 0 ? "+" : ""}${v}${unit || ""} vs your usual`;
}

function render(summary, meta) {
  const latest = summary.latest;
  const base = summary.baseline;

  $("session-date").textContent = fmtDate(latest.date);
  $("session-title").textContent = latest.title;
  $("reading").textContent = reading(summary);

  $("m-minutes").textContent = latest.minutes === null ? "—" : `${latest.minutes} min`;
  $("d-minutes").textContent = deltaText(summary.delta.minutes, " min");
  $("d-minutes").className = "delta " + deltaClass(summary.delta.minutes);
  $("b-minutes").textContent = base.minutes === null ? "" : `usual ${base.minutes} min over ${base.count} sessions`;

  $("m-sets").textContent = fmtNum(latest.sets);
  $("d-sets").textContent = deltaText(summary.delta.sets, "");
  $("d-sets").className = "delta " + deltaClass(summary.delta.sets);
  $("b-sets").textContent = base.sets === null ? "" : `usual ${base.sets} sets`;

  $("m-volume").textContent = `${fmtNum(latest.volume)} kg`;
  $("d-volume").textContent = deltaText(summary.delta.volume, " kg");
  $("d-volume").className = "delta " + deltaClass(summary.delta.volume);
  $("b-volume").textContent = base.volume === null ? "" : `usual ${fmtNum(base.volume)} kg`;

  // Rhythm strip
  const bars = $("bars");
  bars.innerHTML = "";
  const series = summary.series.filter((s) => s.minutes !== null);
  const max = Math.max(...series.map((s) => s.minutes), 1);
  for (const point of series) {
    const col = document.createElement("div");
    col.className = "bar-col" + (point.isLatest ? " now" : "");
    const fill = document.createElement("div");
    fill.className = "bar-fill";
    fill.style.height = `${Math.max(6, Math.round((point.minutes / max) * 100))}%`;
    const val = document.createElement("div");
    val.className = "bar-val";
    val.textContent = `${point.minutes}`;
    col.append(fill, val);
    bars.append(col);
  }

  // Table
  const tbody = $("table").querySelector("tbody");
  tbody.innerHTML = "";
  const rows = (meta.sessions || []).map((w) => ({
    date: w.start_time,
    title: w.title,
    minutes: durationMinutes(w),
    sets: workingSets(w),
    volume: volumeKg(w),
    now: false,
  }));
  rows.push({ date: latest.date, title: latest.title, minutes: latest.minutes, sets: latest.sets, volume: latest.volume, now: true });
  rows.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  for (const r of rows) {
    const tr = document.createElement("tr");
    if (r.now) tr.className = "now";
    tr.innerHTML = `<td>${fmtDate(r.date)}</td><td>${r.title}</td><td class="num">${r.minutes === null ? "—" : r.minutes + " min"}</td><td class="num">${r.sets}</td><td class="num">${fmtNum(r.volume)} kg</td>`;
    tbody.append(tr);
  }

  $("baseline-note").textContent = base.count
    ? `Compared with ${base.count} earlier sessions, matched by ${base.rule}. Median used, so one odd session does not move the line.`
    : "No earlier session of this kind yet.";
}

async function loadDemo() {
  const { demoWorkouts } = await import("./demo-data.js");
  const sorted = demoWorkouts.slice().sort((a, b) => Date.parse(b.start_time) - Date.parse(a.start_time));
  const latest = sorted[0];
  const summary = summarize(latest, demoWorkouts);
  const meta = { sessions: summary.series.length ? demoWorkouts.filter((w) => w.id !== latest.id && Date.parse(w.start_time) < Date.parse(latest.start_time) && w.title === latest.title) : [] };
  render(summary, meta);

  $("mode-badge").textContent = "Demo";
  $("foot-source").textContent = "Fictional demo data. Nothing here came from a real training account.";
  $("notice").hidden = true;
  show($("app"));
  hide($("loading"));
}

async function loadLive() {
  const res = await fetch("/api/rhythm", { headers: { accept: "application/json" } });
  if (res.status === 401) {
    $("mode-badge").textContent = "Not connected";
    $("foot-source").textContent = "Read-only. Nothing is stored.";
    hide($("loading"));
    show($("consent"));
    return;
  }
  if (!res.ok) throw new Error(`The API answered ${res.status}.`);
  const data = await res.json();
  if (data.error === "expired" || data.error === "not_connected") {
    $("mode-badge").textContent = "Not connected";
    $("foot-source").textContent = "Read-only. Nothing is stored.";
    hide($("loading"));
    show($("consent"));
    return;
  }
  if (data.error === "no_workouts") {
    $("mode-badge").textContent = "Live";
    $("mode-badge").classList.add("live");
    $("disconnect").hidden = false;
    $("foot-source").textContent = "Read-only. Your workouts are summarised in this response and not stored.";
    const box = $("error");
    box.classList.add("empty");
    box.textContent =
      "Connected to Hevy. This account has no workouts yet, so there is nothing to compare. Log a workout in Hevy, then reload this page.";
    show(box);
    hide($("loading"));
    return;
  }
  if (data.error) throw new Error(data.error);
  render(data.summary, { sessions: data.sessions });
  $("mode-badge").textContent = "Live";
  $("mode-badge").classList.add("live");
  $("disconnect").hidden = false;
  $("foot-source").textContent = "Read-only. Your workouts are summarised in this response and not stored.";
  if (data.notice) {
    $("notice").textContent = data.notice;
    show($("notice"));
  }
  show($("app"));
  hide($("loading"));
}

async function main() {
  const mode = new URLSearchParams(location.search).get("mode");
  try {
    if (mode === "demo") {
      await loadDemo();
      return;
    }
    await loadLive();
  } catch (err) {
    hide($("loading"));
    const box = $("error");
    box.textContent = `Something went wrong: ${err.message}`;
    show(box);
  }
}

$("disconnect")?.addEventListener("click", async () => {
  await fetch("/api/disconnect", { method: "POST" });
  location.href = "/";
});

main();
