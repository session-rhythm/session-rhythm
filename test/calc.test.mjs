// Tests for the calculation core. Run with: node --test test/
// All fixtures are invented; none of this touches the network.

import test from "node:test";
import assert from "node:assert/strict";
import {
  workingSets,
  volumeKg,
  durationMinutes,
  median,
  matchingSessions,
  summarize,
  reading,
} from "../public/calc.js";

const w = (id, title, start, minutes, exercises) => ({
  id,
  title,
  start_time: new Date(Date.parse(start)).toISOString(),
  end_time: new Date(Date.parse(start) + minutes * 60000).toISOString(),
  exercises,
});

const ex = (id, sets) => ({ exercise_template_id: id, sets });

test("warmups are not counted as working sets", () => {
  const workout = w("a", "Push", "2026-12-01T10:00:00Z", 50, [
    ex("bench", [
      { type: "warmup", weight_kg: 40, reps: 10 },
      { type: "normal", weight_kg: 60, reps: 8 },
      { type: "normal", weight_kg: 60, reps: 8 },
      { type: "failure", weight_kg: 60, reps: 6 },
    ]),
  ]);
  assert.equal(workingSets(workout), 3);
});

test("sets without a type count as normal", () => {
  const workout = w("a", "Push", "2026-12-01T10:00:00Z", 50, [ex("bench", [{ weight_kg: 60, reps: 5 }])]);
  assert.equal(workingSets(workout), 1);
});

test("volume ignores sets missing weight or reps", () => {
  const workout = w("a", "Push", "2026-12-01T10:00:00Z", 50, [
    ex("bench", [
      { type: "normal", weight_kg: 60, reps: 8 },
      { type: "normal", weight_kg: null, reps: 8 },
      { type: "normal", weight_kg: 50, reps: null },
      { type: "normal", weight_kg: 50, reps: 10 },
    ]),
  ]);
  assert.equal(volumeKg(workout), 60 * 8 + 50 * 10);
});

test("duration is null when end time is missing or backwards", () => {
  assert.equal(durationMinutes({ start_time: "2026-12-01T10:00:00Z" }), null);
  assert.equal(durationMinutes({ start_time: "2026-12-01T10:00:00Z", end_time: "2026-12-01T09:00:00Z" }), null);
  assert.equal(durationMinutes({ start_time: "2026-12-01T10:00:00Z", end_time: "2026-12-01T11:02:00Z" }), 62);
});

test("median handles odd, even and empty input", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([null, undefined, 5]), 5);
});

test("sessions match on title when there are enough of them", () => {
  const all = [
    w("1", "Push Day", "2026-12-01T10:00:00Z", 50, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]),
    w("2", "Push Day", "2026-12-05T10:00:00Z", 55, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]),
    w("3", "Push Day", "2026-12-09T10:00:00Z", 60, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]),
    w("4", "Leg Day", "2026-12-10T10:00:00Z", 70, [ex("squat", [{ type: "normal", weight_kg: 100, reps: 5 }])]),
    w("5", "Push Day", "2026-12-12T10:00:00Z", 58, [ex("bench", [{ type: "normal", weight_kg: 62.5, reps: 8 }])]),
  ];
  const { sessions, rule } = matchingSessions(all[4], all);
  assert.equal(rule, "same title");
  assert.equal(sessions.length, 3);
  assert.ok(sessions.every((s) => s.title === "Push Day"));
  assert.ok(!sessions.some((s) => s.id === "5"), "the latest workout never counts as its own history");
});

test("later workouts are not used as history", () => {
  const all = [
    w("old", "Push Day", "2026-12-01T10:00:00Z", 50, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]),
    w("now", "Push Day", "2026-12-05T10:00:00Z", 60, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]),
    w("future", "Push Day", "2026-12-09T10:00:00Z", 90, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]),
  ];
  const { sessions } = matchingSessions(all[1], all);
  assert.deepEqual(sessions.map((s) => s.id), ["old"]);
});

test("sparse history falls back to similar exercises", () => {
  const bench = ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }]);
  const ohp = ex("ohp", [{ type: "normal", weight_kg: 40, reps: 8 }]);
  const all = [
    w("1", "Upper A", "2026-12-01T10:00:00Z", 50, [bench, ohp]),
    w("2", "Upper B", "2026-12-04T10:00:00Z", 55, [bench, ohp]),
    w("3", "Push Day", "2026-12-08T10:00:00Z", 60, [bench, ohp]),
  ];
  const { sessions, rule } = matchingSessions(all[2], all);
  assert.equal(rule, "similar exercises");
  assert.equal(sessions.length, 2);
});

test("a first-ever session reports no baseline instead of inventing one", () => {
  const only = w("1", "Push Day", "2026-12-01T10:00:00Z", 50, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]);
  const s = summarize(only, [only]);
  assert.equal(s.hasHistory, false);
  assert.equal(s.baseline.count, 0);
  assert.equal(s.baseline.minutes, null);
  assert.equal(s.delta.minutes, null);
  assert.match(reading(s), /No earlier session/);
});

test("summary compares against the median of matching sessions", () => {
  const sets = (reps) => [ex("bench", [{ type: "normal", weight_kg: 60, reps }])];
  const all = [
    w("1", "Push Day", "2026-12-01T10:00:00Z", 40, sets(8)),
    w("2", "Push Day", "2026-12-03T10:00:00Z", 60, sets(8)),
    w("3", "Push Day", "2026-12-05T10:00:00Z", 200, sets(8)), // one odd session must not move the line
    w("4", "Push Day", "2026-12-07T10:00:00Z", 62, sets(8)),
  ];
  const s = summarize(all[3], all);
  assert.equal(s.baseline.count, 3);
  assert.equal(s.baseline.minutes, 60);
  assert.equal(s.delta.minutes, 2);
  assert.equal(s.percent.minutes, 3.3);
  assert.match(reading(s), /longer/);
});

test("series is capped and ends with the latest session", () => {
  const all = [];
  for (let i = 0; i < 14; i++) {
    all.push(w(`x${i}`, "Push Day", `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00Z`, 50 + i, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]));
  }
  const s = summarize(all[13], all);
  assert.ok(s.series.length <= 9);
  assert.equal(s.series[s.series.length - 1].isLatest, true);
});

test("a workout with no end time still summarises without a time delta", () => {
  const broken = { id: "z", title: "Push Day", start_time: "2026-12-09T10:00:00Z", exercises: [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])] };
  const prior = w("y", "Push Day", "2026-12-02T10:00:00Z", 55, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]);
  const s = summarize(broken, [broken, prior]);
  assert.equal(s.latest.minutes, null);
  assert.equal(s.delta.minutes, null);
  assert.equal(s.latest.sets, 1);
  assert.equal(s.baseline.sets, 1);
});

test("titles are matched case-insensitively and trimmed", () => {
  const a = w("1", "push day ", "2026-12-01T10:00:00Z", 50, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]);
  const b = w("2", "Push Day", "2026-12-03T10:00:00Z", 55, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]);
  const c = w("3", "PUSH DAY", "2026-12-05T10:00:00Z", 60, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]);
  const latest = w("4", "Push Day", "2026-12-07T10:00:00Z", 58, [ex("bench", [{ type: "normal", weight_kg: 60, reps: 8 }])]);
  const { sessions } = matchingSessions(latest, [a, b, c, latest]);
  assert.equal(sessions.length, 3);
});
