// Session Rhythm — Cloudflare Worker.
//
// Two modes:
//   demo  (default) the static app with fictional data, no network, no secrets
//   live  OAuth against Hevy, read-only, one user at a time, nothing stored
//
// Live mode stays shut until LIVE_ENABLED is "true" and the privacy notice URL
// is set. There is no database, no logging of tokens or workout records, and no
// background work: every request reads, summarises and discards.

import { summarize, durationMinutes, workingSets, volumeKg } from "../public/calc.js";

const HEVY_AUTHORIZE = "https://hevy.com/oauth/authorize";
const HEVY_TOKEN = "https://hevy.com/api/token";
const HEVY_API = "https://api.hevyapp.com/v1";
const SCOPE = "read-workout";
const SESSION_COOKIE = "sr_session";
const STATE_COOKIE = "sr_state";
const PAGE_SIZE = 10;

const enc = new TextEncoder();

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function key(secret) {
  // Any-length secret, hashed to the 256-bit key AES-GCM wants.
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function seal(secret, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = enc.encode(JSON.stringify(obj));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(secret), data);
  return `${b64url(iv)}.${b64url(ct)}`;
}

async function open_(secret, sealed) {
  const [ivPart, ctPart] = (sealed || "").split(".");
  if (!ivPart || !ctPart) return null;
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64url(ivPart) },
      await key(secret),
      unb64url(ctPart),
    );
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    return null;
  }
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function readCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return null;
}

function liveReady(env) {
  return env.LIVE_ENABLED === "true" && Boolean(env.CLIENT_ID) && Boolean(env.CLIENT_SECRET) && Boolean(env.SESSION_SECRET) && Boolean(env.PRIVACY_NOTICE_URL);
}

async function startOAuth(request, env) {
  if (!liveReady(env)) {
    return new Response(
      "Live mode is not enabled on this deployment. Open the demo instead: /?mode=demo",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }
  const url = new URL(request.url);
  const state = b64url(crypto.getRandomValues(new Uint8Array(18)));
  const sealed = await seal(env.SESSION_SECRET, { state, at: Date.now() });
  const authorize = new URL(HEVY_AUTHORIZE);
  authorize.searchParams.set("client_id", env.CLIENT_ID);
  authorize.searchParams.set("redirect_uri", `${url.origin}/oauth/callback`);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("scope", SCOPE);
  return new Response(null, {
    status: 302,
    headers: { location: authorize.toString(), "set-cookie": cookie(STATE_COOKIE, sealed, 600) },
  });
}

async function finishOAuth(request, env) {
  if (!liveReady(env)) return new Response("Live mode is not enabled.", { status: 503 });
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) {
    return Response.redirect(`${url.origin}/?error=denied`, 302);
  }
  const saved = await open_(env.SESSION_SECRET, readCookie(request, STATE_COOKIE));
  if (!code || !saved || saved.state !== state) {
    return Response.redirect(`${url.origin}/?error=state`, 302);
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: env.CLIENT_ID,
    client_secret: env.CLIENT_SECRET,
  });
  const res = await fetch(HEVY_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) return Response.redirect(`${url.origin}/?error=token`, 302);
  const tok = await res.json();
  // Only what the next request needs, sealed and kept in the browser's cookie.
  const session = await seal(env.SESSION_SECRET, {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token,
    user_id: tok.user_id,
    expires_at: Date.now() + (Number(tok.expires_in) || 3600) * 1000,
  });
  return new Response(null, {
    status: 302,
    headers: {
      location: `${url.origin}/`,
      "set-cookie": cookie(SESSION_COOKIE, session, 3600),
    },
  });
}

async function refresh(env, session) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: session.refresh_token,
    client_id: env.CLIENT_ID,
    client_secret: env.CLIENT_SECRET,
  });
  const res = await fetch(HEVY_TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
  if (!res.ok) return null;
  const tok = await res.json();
  return {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token,
    user_id: session.user_id,
    expires_at: Date.now() + (Number(tok.expires_in) || 3600) * 1000,
  };
}

async function rhythm(request, env) {
  if (!liveReady(env)) return json({ error: "live_disabled" }, 503);
  let session = await open_(env.SESSION_SECRET, readCookie(request, SESSION_COOKIE));
  if (!session) return json({ error: "not_connected" }, 401);

  let setCookie = null;
  if (Date.now() > session.expires_at - 60000) {
    const next = await refresh(env, session);
    if (!next) return json({ error: "expired" }, 401);
    session = next;
    setCookie = cookie(SESSION_COOKIE, await seal(env.SESSION_SECRET, session), 3600);
  }

  const reqHeaders = { Authorization: `Bearer ${session.access_token}`, accept: "application/json" };
  let res = await fetch(`${HEVY_API}/workouts?page=1&pageSize=${PAGE_SIZE}`, { headers: reqHeaders });
  if (res.status === 400) res = await fetch(`${HEVY_API}/workouts?page=0&pageSize=${PAGE_SIZE}`, { headers: reqHeaders });
  if (res.status === 401) return json({ error: "expired" }, 401);
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    return json({ error: "upstream", status: res.status, detail }, 502);
  }

  const data = await res.json();
  const workouts = (data.workouts || []).filter((w) => w && w.start_time);
  if (!workouts.length) return json({ error: "no_workouts" }, 200);

  const sorted = workouts.slice().sort((a, b) => Date.parse(b.start_time) - Date.parse(a.start_time));
  const latest = sorted[0];
  const summary = summarize(latest, workouts);
  // Aggregates only: no exercise names, sets, notes or ids leave the server.
  const sessions = workouts
    .filter((w) => w.id !== latest.id && w.title === latest.title && Date.parse(w.start_time) < Date.parse(latest.start_time))
    .sort((a, b) => Date.parse(b.start_time) - Date.parse(a.start_time))
    .slice(0, 12)
    .map((w) => ({
      title: w.title,
      start_time: w.start_time,
      minutes: durationMinutes(w),
      sets: workingSets(w),
      volume: volumeKg(w),
    }));

  const headers = setCookie ? { "set-cookie": setCookie } : {};
  return json(
    {
      summary,
      sessions,
      notice: `Read-only access. Summarised from your last ${workouts.length} workouts and not stored.`,
    },
    200,
    headers,
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/oauth/start") return startOAuth(request, env);
    if (url.pathname === "/oauth/callback") return finishOAuth(request, env);
    if (url.pathname === "/api/rhythm") return rhythm(request, env);
    if (url.pathname === "/api/disconnect" && request.method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": cookie(SESSION_COOKIE, "", 0) });
    }
    if (url.pathname === "/api/health") {
      return json({ ok: true, live: liveReady(env) });
    }
    return env.ASSETS.fetch(request);
  },
};
