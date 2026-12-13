// Giornex - invio promemoria push (Supabase Edge Function, Deno)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const WINDOW_MS = 2 * 60 * 60 * 1000; // un promemoria si invia solo entro 2 ore dall'orario previsto

function tzOffsetMs(utcMs, tz) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = {};
  for (const x of f.formatToParts(new Date(utcMs))) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}
// istante UTC (ms) di una data/ora locale nel fuso tz
function zonedToUtc(y, m, d, h, mi, tz) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - tzOffsetMs(guess, tz);
  t = guess - tzOffsetMs(t, tz);
  return t;
}
function parseKey(k) { const p = k.split("-").map(Number); return p; }
function addDays(k, n) { const [y, m, d] = parseKey(k); const dt = new Date(Date.UTC(y, m - 1, d + n)); return dt.getUTCFullYear() + "-" + String(dt.getUTCMonth() + 1).padStart(2, "0") + "-" + String(dt.getUTCDate()).padStart(2, "0"); }

// elenco dei promemoria di un utente: {id, kind, at, title, body, url}
function buildReminders(state, tz, hb, hd) {
  const out = [];
  const tasks = Array.isArray(state?.t) ? state.t : [];
  for (const x of tasks) {
    if (!x || x.s !== "t" || !x.rm || !/^\d{4}-\d\d-\d\d$/.test(x.d || "")) continue;
    const [y, m, d] = parseKey(x.d);
    const [by, bm, bd] = parseKey(addDays(x.d, -1));
    const hh = /^\d\d:\d\d$/.test(x.t || "") ? +x.t.slice(0, 2) : hd;
    const mm = /^\d\d:\d\d$/.test(x.t || "") ? +x.t.slice(3) : 0;
    out.push({ id: "t" + x.id, kind: "b", at: zonedToUtc(by, bm, bd, hb, 0, tz), title: "Domani: " + x.n, body: x.t ? "Alle " + x.t : "Da fare domani", url: "./?t=" + encodeURIComponent(x.id) + "&k=b" });
    out.push({ id: "t" + x.id, kind: "d", at: zonedToUtc(y, m, d, hh, mm, tz), title: "Hai eseguito: " + x.n + "?", body: "Apri Giornex e rispondi: eseguito o non eseguito", url: "./?t=" + encodeURIComponent(x.id) + "&k=d" });
  }
  const evs = Array.isArray(state?.e) ? state.e : [];
  for (const x of evs) {
    if (!x || !/^\d{4}-\d\d-\d\d$/.test(x.d || "")) continue;
    const [y, m, d] = parseKey(x.d);
    const [by, bm, bd] = parseKey(addDays(x.d, -1));
    out.push({ id: "e" + x.id, kind: "b", at: zonedToUtc(by, bm, bd, hb, 0, tz), title: "Domani: " + x.n, body: x.t ? "Alle " + x.t : "Appuntamento di domani", url: "./?v=c" });
    if (/^\d\d:\d\d$/.test(x.t || "")) out.push({ id: "e" + x.id, kind: "0", at: zonedToUtc(y, m, d, +x.t.slice(0, 2), +x.t.slice(3), tz) - 15 * 60000, title: "Tra 15 minuti: " + x.n, body: "Alle " + x.t, url: "./?v=c" });
    else out.push({ id: "e" + x.id, kind: "0", at: zonedToUtc(y, m, d, hd, 0, tz), title: "Oggi: " + x.n, body: "Appuntamento di oggi", url: "./?v=c" });
  }
  for (const r of scadReminders(state, tz, hb)) out.push(r);
  return out;
}

// ---- scadenze dei mezzi: avviso 30 giorni prima, 7 giorni prima e il giorno stesso
const SCK = { as: "Assicurazione", rv: "Revisione", bo: "Bollo", ta: "Tachigrafo", tg: "Tagliando", pa: "Patente", cq: "CQC", ad: "ADR", al: "Altro" };
function scadList(state) {
  const m = state && state.m && typeof state.m === "object" ? state.m : {};
  const tg = new Map((Array.isArray(m.v) ? m.v : []).filter((v) => v && v.id).map((v) => [v.id, String(v.tg || "")]));
  return (Array.isArray(m.s) ? m.s : []).filter((x) => x && x.id && /^\d{4}-\d\d-\d\d$/.test(x.d || "")).map((x) => {
    const base = x.k === "al" || !SCK[x.k] ? (x.n || "Scadenza") : SCK[x.k] + (x.n ? " - " + x.n : "");
    return { id: String(x.id), d: x.d, name: base + (tg.get(x.mz) ? " - " + tg.get(x.mz) : ""), nt: String(x.nt || "") };
  });
}
function scadReminders(state, tz, hb) {
  const out = [];
  for (const x of scadList(state)) {
    const it = x.d.split("-").reverse().join("/");
    for (const [kind, days, title] of [["m30", 30, "Tra 30 giorni scade: "], ["m7", 7, "Tra 7 giorni scade: "], ["m0", 0, "Scade oggi: "]]) {
      const [y, mo, d] = parseKey(addDays(x.d, -days));
      out.push({ id: "s" + x.id, kind, at: zonedToUtc(y, mo, d, hb, 0, tz), title: title + x.name, body: "Scadenza del " + it + ". Apri Giornex per segnarla come rinnovata.", url: "./?v=m", win: 12 * 3600 * 1000 });
    }
  }
  return out;
}

async function handle(req) {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return new Response("forbidden", { status: 403 });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const pub = Deno.env.get("VAPID_PUBLIC");
  const prv = Deno.env.get("VAPID_PRIVATE");
  if (!url || !key || !pub || !prv) { console.error("Config mancante: SUPABASE_URL=" + !!url + " SERVICE_ROLE=" + !!key + " VAPID_PUBLIC=" + !!pub + " VAPID_PRIVATE=" + !!prv); return new Response("config mancante", { status: 500 }); }
  let subj = (Deno.env.get("VAPID_SUBJECT") || "").trim();
  if (!/^(mailto:|https?:\/\/)/.test(subj)) subj = "mailto:" + (subj || "admin@example.com");
  webpush.setVapidDetails(subj, pub.trim(), prv.trim());
  const db = createClient(url, key, { auth: { persistSession: false } });
  const now = Date.now();

  const { data: subs, error } = await db.from("push_subs").select("*");
  if (error) return new Response("errore: " + error.message, { status: 500 });
  const byUser = new Map();
  for (const s of subs || []) { if (!byUser.has(s.user_id)) byUser.set(s.user_id, []); byUser.get(s.user_id).push(s); }

  let sent = 0, skipped = 0, removed = 0;
  for (const [uid, list] of byUser) {
    const { data: row } = await db.from("fogli_state").select("data").eq("user_id", uid).maybeSingle();
    if (!row) continue;
    const tz = list[0].tz || "Europe/Rome", hb = list[0].hb ?? 9, hd = list[0].hd ?? 8;
    const due = buildReminders(row.data, tz, hb, hd).filter((r) => now >= r.at && now < r.at + (r.win || WINDOW_MS));
    for (const r of due) {
      const { data: ex } = await db.from("reminders_sent").select("item_id").eq("user_id", uid).eq("item_id", r.id).eq("kind", r.kind).eq("at", r.at).maybeSingle();
      if (ex) { skipped++; continue; }
      // si registra prima di inviare: meglio un promemoria perso che duplicato
      const ins = await db.from("reminders_sent").insert({ user_id: uid, item_id: r.id, kind: r.kind, at: r.at });
      if (ins.error) { skipped++; continue; }
      const payload = JSON.stringify({ title: r.title, body: r.body, tag: r.id + r.kind, url: r.url });
      for (const s of list) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
          sent++;
        } catch (e) {
          if (e && (e.statusCode === 404 || e.statusCode === 410)) { await db.from("push_subs").delete().eq("endpoint", s.endpoint); removed++; }
        }
      }
    }
  }
  await db.from("reminders_sent").delete().lt("sent_at", new Date(now - 7 * 864e5).toISOString());
  return new Response(JSON.stringify({ sent, skipped, removed }), { headers: { "Content-Type": "application/json" } });
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// ---- calendario sottoscritto (webcal): token firmato, niente tabelle in piu
function b64u(buf) { let s = ""; for (const x of new Uint8Array(buf)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
async function calSig(uid) {
  const secret = Deno.env.get("CRON_SECRET") || "";
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("cal:" + uid))).slice(0, 32);
}
function icsEsc(t) { return String(t || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
function icsFold(l) { const o = []; while (l.length > 73) { o.push(l.slice(0, 73)); l = " " + l.slice(73); } o.push(l); return o.join("\r\n"); }
function icsDate(k) { return k.replace(/-/g, ""); }
function icsBuild(state) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Giornex//Calendario//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Giornex", "X-WR-TIMEZONE:Europe/Rome", "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M"];
  const now = new Date(), stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const from = new Date(now.getTime() - 60 * 864e5).toISOString().slice(0, 10);
  const add = (id, k, t, mins, title, desc, alarms) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(k || "") || k < from) return;
    L.push("BEGIN:VEVENT", "UID:" + id + "@plaka", "DTSTAMP:" + stamp);
    if (/^\d\d:\d\d$/.test(t || "")) {
      const [y, m, d] = k.split("-").map(Number), h = +t.slice(0, 2), mi = +t.slice(3);
      const st = new Date(Date.UTC(y, m - 1, d, h, mi)), en = new Date(st.getTime() + mins * 60000);
      const f = (x) => x.toISOString().replace(/[-:]/g, "").slice(0, 15);
      L.push("DTSTART;TZID=Europe/Rome:" + f(st), "DTEND;TZID=Europe/Rome:" + f(en));
    } else {
      const [y, m, d] = k.split("-").map(Number), nx = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
      L.push("DTSTART;VALUE=DATE:" + icsDate(k), "DTEND;VALUE=DATE:" + icsDate(nx));
    }
    L.push(icsFold("SUMMARY:" + icsEsc(title)));
    if (desc) L.push(icsFold("DESCRIPTION:" + icsEsc(desc)));
    for (const a of alarms || []) L.push("BEGIN:VALARM", "ACTION:DISPLAY", icsFold("DESCRIPTION:" + icsEsc(a[1])), "TRIGGER:" + a[0], "END:VALARM");
    L.push("END:VEVENT");
  };
  for (const x of (Array.isArray(state?.t) ? state.t : [])) {
    if (!x || !x.n) continue;
    const mark = x.s === "d" ? "\u2713 " : x.s === "x" ? "\u2717 " : "\u2610 ";
    const timed = /^\d\d:\d\d$/.test(x.t || "");
    const al = x.s === "t" && x.rm ? (timed ? [["-P1D", "Domani: " + x.n], ["PT0S", "Hai eseguito: " + x.n + "?"]] : [["-PT15H", "Domani: " + x.n], ["PT8H", "Hai eseguito: " + x.n + "?"]]) : [];
    add("t" + x.id, x.d, x.t, 30, mark + x.n, (x.nt || "") + (x.nt ? "\n" : "") + "To-do Giornex", al);
  }
  for (const x of (Array.isArray(state?.e) ? state.e : [])) {
    if (!x || !x.n) continue;
    const timed = /^\d\d:\d\d$/.test(x.t || "");
    add("e" + x.id, x.d, x.t, 60, x.n, "Calendario Giornex", timed ? [["-P1D", "Domani: " + x.n], ["-PT15M", "Tra 15 minuti: " + x.n]] : [["-PT15H", "Domani: " + x.n], ["PT8H", "Oggi: " + x.n]]);
  }
  for (const x of scadList(state)) add("s" + x.id, x.d, "", 0, "\u26a0 Scadenza: " + x.name, (x.nt ? x.nt + "\n" : "") + "Mezzi e scadenze Giornex", [["-P29DT15H", "Tra 30 giorni scade: " + x.name], ["-P6DT15H", "Tra 7 giorni scade: " + x.name], ["PT9H", "Scade oggi: " + x.name]]);
  L.push("END:VCALENDAR");
  return L.join("\r\n") + "\r\n";
}
async function handleCalFeed(tok) {
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const i = tok.lastIndexOf(".");
  const uid = i > 0 ? tok.slice(0, i) : "", sig = i > 0 ? tok.slice(i + 1) : "";
  if (!/^[0-9a-f-]{36}$/.test(uid) || !url || !key) return new Response("not found", { status: 404 });
  const good = await calSig(uid);
  let diff = good.length ^ sig.length;
  for (let k = 0; k < good.length; k++) diff |= good.charCodeAt(k) ^ (sig.charCodeAt(k) || 0);
  if (diff) return new Response("not found", { status: 404 });
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: row, error } = await db.from("fogli_state").select("data").eq("user_id", uid).maybeSingle();
  if (error) { console.error("CAL errore DB: " + error.message); return new Response("errore", { status: 500 }); }
  return new Response(icsBuild(row ? row.data : {}), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-cache" } });
}

async function handleAi(req) {
  const j = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, "Content-Type": "application/json" } });
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!token || !url || !key) return j({ error: "login" }, 401);
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: u, error: ue } = await db.auth.getUser(token);
  if (ue || !u || !u.user) return j({ error: "login" }, 401);
  let body;
  try { body = await req.json(); } catch (_e) { return j({ error: "bad" }, 400); }
  if (body && body.deleteAccount) {
    const uid = u.user.id;
    for (const tb of ["push_subs", "reminders_sent", "fogli_state"]) {
      const { error: te } = await db.from(tb).delete().eq("user_id", uid);
      if (te) { console.error("ELIMINA " + tb + ": " + te.message); return j({ error: "db" }, 500); }
    }
    const { error: de } = await db.auth.admin.deleteUser(uid);
    if (de) { console.error("ELIMINA utente: " + de.message); return j({ error: "auth" }, 500); }
    return j({ deleted: true });
  }
  if (body && body.cal) {
    const feed = url.replace(/^https?:\/\//, "") + "/functions/v1/smooth-responder?cal=" + u.user.id + "." + (await calSig(u.user.id));
    return j({ webcal: "webcal://" + feed, https: "https://" + feed });
  }
  const gk = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  if (!gk) return j({ error: "not_configured" }, 503);
  const prompt = String((body && body.ai && body.ai.prompt) || "");
  if (!prompt) return j({ error: "bad" }, 400);
  if (prompt.length > 150000) return j({ error: "too_large" }, 413);
  const first = (Deno.env.get("GEMINI_MODEL") || "").trim();
  const models = [...new Set([first, "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"].filter(Boolean))];
  for (const m of models) {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + m + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": gk },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 8192, responseMimeType: "application/json" },
      }),
    });
    if (r.status === 429) return j({ error: "rate_limited" }, 429);
    if (r.status === 404 || r.status === 400) { console.error("AI modello " + m + " -> " + r.status + " " + (await r.text()).slice(0, 300)); continue; }
    if (!r.ok) { console.error("AI errore " + r.status + " " + (await r.text()).slice(0, 300)); return j({ error: "upstream" }, 502); }
    const o = await r.json();
    const cand = o && o.candidates && o.candidates[0];
    const text = ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || "").join("");
    if (!text) { console.error("AI risposta vuota: " + JSON.stringify(o).slice(0, 300)); return j({ error: "empty" }, 502); }
    return j({ text, truncated: !!(cand && cand.finishReason === "MAX_TOKENS") });
  }
  return j({ error: "upstream" }, 502);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (req.method === "GET") { const c = new URL(req.url).searchParams.get("cal"); if (c) return await handleCalFeed(c); return new Response("ok"); }
    if (req.headers.get("x-cron-secret")) return await handle(req);
    return await handleAi(req);
  } catch (e) {
    console.error("ERRORE send-reminders: " + (e && e.message ? e.message : String(e)));
    return new Response("errore: " + (e && e.message ? e.message : String(e)), { status: 500, headers: CORS });
  }
});
