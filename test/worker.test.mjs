// End-to-end tests for the Worker, with Hevy mocked.
// No network: fetch is replaced for the duration of these tests.
// Run with: node --test test/worker.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { demoWorkouts } from "../public/demo-data.js";

const SECRET = "test-secret-that-is-long-enough-1234";

const env = (over = {}) => ({
  LIVE_ENABLED: "true",
  CLIENT_ID: "client-abc",
  CLIENT_SECRET: "shhh",
  SESSION_SECRET: SECRET,
  PRIVACY_NOTICE_URL: "https://example.workers.dev/privacy.html",
  ASSETS: { fetch: async () => new Response("static file", { status: 200 }) },
  ...over,
});

function mockHevy() {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u === "https://hevy.com/api/token") {
      const body = String(init.body);
      if (body.includes("grant_type=refresh_token")) {
        return new Response(JSON.stringify({ access_token: "fresh", refresh_token: "r2", expires_in: 3600 }), { status: 200 });
      }
      assert.ok(body.includes("client_secret=shhh"), "the secret is sent server-side");
      return new Response(
        JSON.stringify({ access_token: "at1", refresh_token: "rt1", expires_in: 3600, user_id: "u1", username: "x", profile_pic: null }),
        { status: 200 },
      );
    }
    if (u.startsWith("https://api.hevyapp.com/v1/workouts")) {
      assert.equal(init.headers.Authorization, "Bearer at1");
      return new Response(JSON.stringify({ page: 1, page_count: 1, workouts: demoWorkouts.slice(-5) }), { status: 200 });
    }
    throw new Error(`unexpected fetch: ${u}`);
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

const getCookie = (res, name) => {
  const raw = res.headers.get("set-cookie") || "";
  const m = raw.match(new RegExp(`${name}=([^;]*)`));
  return m ? `${name}=${m[1]}` : null;
};

test("live mode is shut when the deployment is not configured", async () => {
  const res = await worker.fetch(new Request("https://x.workers.dev/oauth/start"), env({ LIVE_ENABLED: "false" }));
  assert.equal(res.status, 503);
  const api = await worker.fetch(new Request("https://x.workers.dev/api/rhythm"), env({ LIVE_ENABLED: "false" }));
  assert.equal(api.status, 503);
  const health = await worker.fetch(new Request("https://x.workers.dev/api/health"), env({ LIVE_ENABLED: "false" }));
  assert.equal((await health.json()).live, false);
});

test("a live-enabled deployment without a session answers 401, not data", async () => {
  const res = await worker.fetch(new Request("https://x.workers.dev/api/rhythm"), env());
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, "not_connected");
});

test("static files are served through the assets binding", async () => {
  const res = await worker.fetch(new Request("https://x.workers.dev/"), env());
  assert.equal(await res.text(), "static file");
});

test("the full OAuth round trip ends with a summary built from the user's own workouts", async () => {
  const mock = mockHevy();
  try {
    // 1. Start: redirect to Hevy with the exact redirect_uri, state and read-only scope.
    const start = await worker.fetch(new Request("https://x.workers.dev/oauth/start"), env());
    assert.equal(start.status, 302);
    const loc = new URL(start.headers.get("location"));
    assert.equal(loc.origin + loc.pathname, "https://hevy.com/oauth/authorize");
    assert.equal(loc.searchParams.get("redirect_uri"), "https://x.workers.dev/oauth/callback");
    assert.equal(loc.searchParams.get("scope"), "read-workout");
    const state = loc.searchParams.get("state");
    assert.ok(state && state.length > 10);
    const stateCookie = getCookie(start, "sr_state");
    assert.ok(stateCookie);

    // 2. Callback: exchange the code, keep the tokens in an encrypted cookie.
    const cb = await worker.fetch(
      new Request(`https://x.workers.dev/oauth/callback?code=CODE1&state=${state}`, { headers: { cookie: stateCookie } }),
      env(),
    );
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get("location"), "https://x.workers.dev/");
    const session = getCookie(cb, "sr_session");
    assert.ok(session);
    assert.ok(!session.includes("at1"), "the token is sealed, not stored in clear");

    // 3. Rhythm: one read, aggregates only.
    const api = await worker.fetch(new Request("https://x.workers.dev/api/rhythm", { headers: { cookie: session } }), env());
    assert.equal(api.status, 200);
    const body = await api.json();
    assert.equal(body.summary.latest.title, "Push Day");
    assert.equal(typeof body.summary.baseline.minutes, "number");
    assert.ok(body.summary.hasHistory);
    assert.ok(Array.isArray(body.sessions));
    // No raw records leave the server.
    assert.ok(!JSON.stringify(body).includes("exercise_template_id"));
    assert.ok(!JSON.stringify(body).includes("weight_kg"));

    // 4. Disconnect clears the session cookie.
    const off = await worker.fetch(new Request("https://x.workers.dev/api/disconnect", { method: "POST", headers: { cookie: session } }), env());
    assert.equal(off.status, 200);
    assert.match(off.headers.get("set-cookie"), /sr_session=;.*Max-Age=0/);
  } finally {
    mock.restore();
  }
});

test("a callback with the wrong state is refused", async () => {
  const mock = mockHevy();
  try {
    const start = await worker.fetch(new Request("https://x.workers.dev/oauth/start"), env());
    const stateCookie = getCookie(start, "sr_state");
    const cb = await worker.fetch(
      new Request("https://x.workers.dev/oauth/callback?code=CODE1&state=not-the-state", { headers: { cookie: stateCookie } }),
      env(),
    );
    assert.equal(cb.status, 302);
    assert.match(cb.headers.get("location"), /error=state/);
    assert.equal(mock.calls.filter((c) => c.url === "https://hevy.com/api/token").length, 0);
  } finally {
    mock.restore();
  }
});

test("a user who declines consent is sent back with an error and no token call", async () => {
  const mock = mockHevy();
  try {
    const cb = await worker.fetch(new Request("https://x.workers.dev/oauth/callback?error=access_denied"), env());
    assert.equal(cb.status, 302);
    assert.match(cb.headers.get("location"), /error=denied/);
    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});

test("an upstream 401 from Hevy ends the session instead of showing stale data", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  try {
    // Build a valid sealed cookie through the normal callback path.
    const mock = mockHevy();
    const start = await worker.fetch(new Request("https://x.workers.dev/oauth/start"), env());
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const cb = await worker.fetch(
      new Request(`https://x.workers.dev/oauth/callback?code=C&state=${state}`, { headers: { cookie: getCookie(start, "sr_state") } }),
      env(),
    );
    const session = getCookie(cb, "sr_session");
    mock.restore();
    globalThis.fetch = async () => new Response("{}", { status: 401 });
    const api = await worker.fetch(new Request("https://x.workers.dev/api/rhythm", { headers: { cookie: session } }), env());
    assert.equal(api.status, 401);
  } finally {
    globalThis.fetch = real;
  }
});

test("an account with no workouts gets a clear answer, not a crash", async () => {
  const real = globalThis.fetch;
  const mock = mockHevy();
  const start = await worker.fetch(new Request("https://x.workers.dev/oauth/start"), env());
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const cb = await worker.fetch(
    new Request(`https://x.workers.dev/oauth/callback?code=C&state=${state}`, { headers: { cookie: getCookie(start, "sr_state") } }),
    env(),
  );
  const session = getCookie(cb, "sr_session");
  mock.restore();
  globalThis.fetch = async () => new Response(JSON.stringify({ workouts: [] }), { status: 200 });
  try {
    const api = await worker.fetch(new Request("https://x.workers.dev/api/rhythm", { headers: { cookie: session } }), env());
    assert.equal(api.status, 200);
    assert.equal((await api.json()).error, "no_workouts");
  } finally {
    globalThis.fetch = real;
  }
});
