// Session Rhythm — calculation core.
// Deterministic. No network, no AI service, no storage.
// Input: Hevy workout objects (only the fields used here are read).

export const SET_TYPES = ["warmup", "normal", "failure", "dropset"];

/** Sets that count as work (everything except warmups). */
export function workingSets(workout) {
  let n = 0;
  for (const ex of workout.exercises || []) {
    for (const s of ex.sets || []) {
      const t = (s.type || "normal").toLowerCase();
      if (t !== "warmup") n += 1;
    }
  }
  return n;
}

/** Volume in kg: weight x reps over every set that has both. */
export function volumeKg(workout) {
  let v = 0;
  for (const ex of workout.exercises || []) {
    for (const s of ex.sets || []) {
      const w = typeof s.weight_kg === "number" ? s.weight_kg : null;
      const r = typeof s.reps === "number" ? s.reps : null;
      if (w !== null && r !== null) v += w * r;
    }
  }
  return Math.round(v * 10) / 10;
}

/** Logged time in minutes, or null when the workout has no usable end time. */
export function durationMinutes(workout) {
  if (!workout.start_time || !workout.end_time) return null;
  const a = Date.parse(workout.start_time);
  const b = Date.parse(workout.end_time);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return Math.round((b - a) / 6000) / 10;
}

export function median(values) {
  const xs = values.filter((v) => typeof v === "number" && Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : Math.round(((xs[mid - 1] + xs[mid]) / 2) * 10) / 10;
}

const norm = (s) => (s || "").trim().toLowerCase();

/** Exercise identity, used to match sessions when titles differ. */
export function signature(workout) {
  const ids = (workout.exercises || []).map((e) => e.exercise_template_id).filter(Boolean);
  return Array.from(new Set(ids)).sort();
}

function overlap(a, b) {
  if (!a.length || !b.length) return 0;
  const set = new Set(a);
  const shared = b.filter((id) => set.has(id)).length;
  return shared / Math.max(a.length, b.length);
}

/**
 * Earlier sessions that are comparable with the latest one.
 * Same title first; if that yields fewer than three, sessions sharing most
 * of the same exercises. Never includes the latest workout itself.
 */
export function matchingSessions(latest, all) {
  const others = (all || []).filter((w) => w.id !== latest.id && Date.parse(w.start_time) < Date.parse(latest.start_time));
  const byTitle = others.filter((w) => norm(w.title) === norm(latest.title));
  if (byTitle.length >= 3) return { sessions: byTitle, rule: "same title" };
  const sig = signature(latest);
  const byShape = others.filter((w) => overlap(sig, signature(w)) >= 0.6);
  if (byShape.length > byTitle.length) return { sessions: byShape, rule: "similar exercises" };
  return { sessions: byTitle, rule: "same title" };
}

const pct = (now, base) => (base ? Math.round(((now - base) / base) * 1000) / 10 : null);

/**
 * The whole comparison for one workout against its own history.
 * Returns nulls rather than guesses when there is not enough history.
 */
export function summarize(latest, all) {
  const { sessions, rule } = matchingSessions(latest, all);
  const now = {
    id: latest.id,
    title: latest.title || "Untitled session",
    date: latest.start_time,
    minutes: durationMinutes(latest),
    sets: workingSets(latest),
    volume: volumeKg(latest),
  };
  const base = {
    count: sessions.length,
    rule,
    minutes: median(sessions.map(durationMinutes)),
    sets: median(sessions.map(workingSets)),
    volume: median(sessions.map(volumeKg)),
  };
  const series = sessions
    .slice()
    .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time))
    .slice(-8)
    .map((w) => ({
      date: w.start_time,
      minutes: durationMinutes(w),
      sets: workingSets(w),
      isLatest: false,
    }));
  if (now.minutes !== null) series.push({ date: now.date, minutes: now.minutes, sets: now.sets, isLatest: true });

  return {
    latest: now,
    baseline: base,
    delta: {
      minutes: base.minutes === null || now.minutes === null ? null : Math.round((now.minutes - base.minutes) * 10) / 10,
      sets: base.sets === null ? null : now.sets - base.sets,
      volume: base.volume === null ? null : Math.round((now.volume - base.volume) * 10) / 10,
    },
    percent: {
      minutes: base.minutes === null || now.minutes === null ? null : pct(now.minutes, base.minutes),
      sets: base.sets === null ? null : pct(now.sets, base.sets),
      volume: base.volume === null ? null : pct(now.volume, base.volume),
    },
    series,
    hasHistory: sessions.length > 0,
  };
}

/** Plain-language reading of the numbers. No interpretation beyond the data. */
export function reading(summary) {
  if (!summary || !summary.hasHistory) {
    return "No earlier session like this one, so there is nothing to compare yet. The next one gives you a baseline.";
  }
  const { delta, baseline } = summary;
  const bits = [];
  if (delta.minutes !== null && Math.abs(delta.minutes) >= 2) {
    bits.push(`${Math.abs(delta.minutes)} min ${delta.minutes > 0 ? "longer" : "shorter"} than your usual ${baseline.minutes} min`);
  }
  if (delta.sets !== 0) {
    bits.push(`${Math.abs(delta.sets)} ${delta.sets > 0 ? "more" : "fewer"} working sets than your usual ${baseline.sets}`);
  }
  if (!bits.length) return `In line with your last ${baseline.count} sessions like this one.`;
  return `This session ran ${bits.join(", and ")}.`;
}
