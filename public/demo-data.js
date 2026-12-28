// Fictional training data for the demo mode.
// Every workout here is invented. Nothing in this file came from a Hevy account,
// and the demo never contacts Hevy.
//
// Set shorthand: "3x8@60" = three working sets of 8 reps at 60 kg.
//                  "W1x10@20" = one warmup set, which is not counted as work.

const EX = {
  bench: "D7F1C2A4-1111-4A11-9A11-BENCH0000001",
  ohp: "B2A9E3C1-2222-4B22-9B22-OHP000000002",
  incline: "C4E3A1B7-3333-4C33-9C33-INCL00000003",
  triceps: "A1B7D4C2-4444-4D44-9D44-TRICE0000004",
  squat: "E5C2B8D1-5555-4E55-9E55-SQUAT0000005",
  rdl: "F6D3C9E2-6666-4F66-9F66-RDL000000006",
  calf: "A7E4D1F3-7777-4A77-9A77-CALF00000007",
  row: "B8F5E2A4-8888-4B88-9B88-ROW000000008",
  pullup: "C9A6F3B5-9999-4C99-9C99-PULL00000009",
  curl: "D1B7A4C6-AAAA-4DAA-9DAA-CURL0000000A",
};

const EX_NAMES = {
  [EX.bench]: "Bench Press (Barbell)",
  [EX.ohp]: "Overhead Press (Barbell)",
  [EX.incline]: "Incline Bench Press (Dumbbell)",
  [EX.triceps]: "Triceps Extension (Cable)",
  [EX.squat]: "Squat (Barbell)",
  [EX.rdl]: "Romanian Deadlift (Barbell)",
  [EX.calf]: "Standing Calf Raise",
  [EX.row]: "Bent Over Row (Barbell)",
  [EX.pullup]: "Pull Up",
  [EX.curl]: "Bicep Curl (Dumbbell)",
};

function parseSet(spec) {
  const warm = spec.startsWith("W");
  const body = warm ? spec.slice(1) : spec;
  const [repsPart, weightPart] = body.split("@");
  const [count, reps] = repsPart.split("x").map(Number);
  const weight = weightPart ? Number(weightPart) : null;
  return { count, reps, weight, type: warm ? "warmup" : "normal" };
}

function workout(id, title, start, minutes, plan) {
  const startMs = Date.parse(start + ":00Z");
  const endMs = startMs + minutes * 60000;
  return {
    id,
    title,
    description: "",
    start_time: new Date(startMs).toISOString(),
    end_time: new Date(endMs).toISOString(),
    exercises: plan.map(([exId, ...specs], index) => ({
      index,
      title: EX_NAMES[exId],
      exercise_template_id: exId,
      supersets_id: null,
      sets: specs.flatMap((spec, i) => {
        const s = parseSet(spec);
        return Array.from({ length: s.count }, (_, k) => ({
          index: i + k,
          type: s.type,
          weight_kg: s.weight,
          reps: s.reps,
          rpe: null,
          distance_meters: null,
          duration_seconds: null,
        }));
      }),
    })),
  };
}

export const demoWorkouts = [
  workout("demo-01", "Push Day", "2026-11-09T17:05", 58, [
    [EX.bench, "W1x10@40", "3x8@60"],
    [EX.ohp, "W1x8@25", "3x8@40"],
    [EX.incline, "3x10@22"],
    [EX.triceps, "3x12@20"],
  ]),
  workout("demo-02", "Pull Day", "2026-11-11T18:10", 54, [
    [EX.row, "W1x10@40", "4x8@60"],
    [EX.pullup, "3x8"],
    [EX.curl, "3x12@12"],
  ]),
  workout("demo-03", "Leg Day", "2026-11-13T17:30", 71, [
    [EX.squat, "W2x5@60", "4x6@90"],
    [EX.rdl, "3x8@80"],
    [EX.calf, "4x15@40"],
  ]),
  workout("demo-04", "Push Day", "2026-11-16T17:20", 63, [
    [EX.bench, "W1x10@40", "4x8@62.5"],
    [EX.ohp, "W1x8@25", "3x8@40"],
    [EX.incline, "3x10@24"],
    [EX.triceps, "3x12@22.5"],
  ]),
  workout("demo-05", "Push Day", "2026-11-23T18:05", 55, [
    [EX.bench, "W1x10@40", "3x8@62.5"],
    [EX.ohp, "3x8@40"],
    [EX.incline, "3x10@24"],
    [EX.triceps, "3x12@22.5"],
  ]),
  workout("demo-06", "Leg Day", "2026-11-25T17:15", 68, [
    [EX.squat, "W2x5@60", "4x6@92.5"],
    [EX.rdl, "3x8@82.5"],
    [EX.calf, "4x15@40"],
  ]),
  workout("demo-07", "Push Day", "2026-11-30T17:40", 61, [
    [EX.bench, "W1x10@40", "4x6@65"],
    [EX.ohp, "W1x8@25", "3x8@42.5"],
    [EX.incline, "3x10@24"],
    [EX.triceps, "3x12@22.5"],
  ]),
  workout("demo-08", "Pull Day", "2026-12-02T18:00", 52, [
    [EX.row, "W1x10@40", "4x8@62.5"],
    [EX.pullup, "3x9"],
    [EX.curl, "3x12@12.5"],
  ]),
  workout("demo-09", "Push Day", "2026-12-07T17:10", 66, [
    [EX.bench, "W1x10@40", "4x6@65"],
    [EX.ohp, "W1x8@25", "4x6@45"],
    [EX.incline, "4x10@24"],
    [EX.triceps, "3x12@25"],
  ]),
  workout("demo-10", "Leg Day", "2026-12-09T17:25", 74, [
    [EX.squat, "W2x5@60", "4x6@95"],
    [EX.rdl, "3x8@85"],
    [EX.calf, "4x15@45"],
  ]),
  workout("demo-11", "Push Day", "2026-12-14T17:15", 58, [
    [EX.bench, "W1x10@40", "3x6@65"],
    [EX.ohp, "W1x8@25", "3x8@42.5"],
    [EX.incline, "3x10@24"],
    [EX.triceps, "3x12@22.5"],
  ]),
  workout("demo-12", "Pull Day", "2026-12-16T18:20", 56, [
    [EX.row, "W1x10@40", "4x8@65"],
    [EX.pullup, "3x10"],
    [EX.curl, "3x12@14"],
  ]),
  workout("demo-13", "Push Day", "2026-12-21T17:05", 60, [
    [EX.bench, "W1x10@40", "4x6@67.5"],
    [EX.ohp, "W1x8@25", "3x8@45"],
    [EX.incline, "3x10@26"],
    [EX.triceps, "3x12@25"],
  ]),
  workout("demo-14", "Push Day", "2026-12-27T11:20", 82, [
    [EX.bench, "W1x10@40", "5x5@70"],
    [EX.ohp, "W1x8@25", "4x8@45"],
    [EX.incline, "4x10@26"],
    [EX.triceps, "4x12@25"],
  ]),
];

export const demoUser = { username: "demo_lifter", source: "Fictional data" };
