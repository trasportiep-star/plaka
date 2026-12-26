// Giornex - invio promemoria push (Supabase Edge Function, Deno)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const WINDOW_MS = 2 * 60 * 60 * 1000; // un promemoria si invia solo entro 2 ore dall'orario previsto

// ---- protezioni: limiti di richieste, dispositivi veri, fuso valido
const RL = new Map();
function rate(key, max, ms) { // limite per istanza: ferma le raffiche senza scrivere nel database
  const now = Date.now();
  if (RL.size > 5000) for (const [k, v] of RL) if (v.until < now) RL.delete(k);
  if (RL.size > 20000) RL.clear();
  const c = RL.get(key);
  if (!c || c.until < now) { RL.set(key, { n: 1, until: now + ms }); return true; }
  c.n++; return c.n <= max;
}
function ipOf(req) { return (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "?").split(",")[0].trim().slice(0, 60); }
const PUSH_HOST = /^(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
function pushOk(s) { try { const u = new URL(String(s && s.endpoint)); return u.protocol === "https:" && !u.port && !u.username && PUSH_HOST.test(u.hostname); } catch (_e) { return false; } }
function safeTz(tz) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz || "Europe/Rome"; } catch (_e) { return "Europe/Rome"; } }
function safeH(h, d) { h = Number(h); return Number.isInteger(h) && h >= 0 && h <= 23 ? h : d; }
const MAXD = 10; // dispositivi avvisati per persona
async function bodyJson(req, max) { const t = await req.text(); if (t.length > max) throw new Error("troppo grande"); return JSON.parse(t); }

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
const SCK = { as: "Assicurazione", rv: "Revisione", bo: "Bollo", tx: "Tasse e F24", ce: "Certificazione", co: "Contratto", ta: "Tachigrafo", tg: "Tagliando", pa: "Patente", cq: "CQC", ad: "ADR", al: "Altro" };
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
  if (!secret || !sameStr(req.headers.get("x-cron-secret") || "", secret)) return new Response("forbidden", { status: 403 });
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
  // le visite del sito si tengono 13 mesi, poi si cancellano
  try { if (new Date(now).getUTCMinutes() < 15) await db.from("site_visits").delete().lt("started_at", new Date(now - 395 * 864e5).toISOString()); } catch (_e) { /* niente */ }

  const subs = (await allRows(db, "push_subs", "*", (q) => q.order("endpoint"))).filter(pushOk);
  const byUser = new Map();
  for (const s of subs) { if (!byUser.has(s.user_id)) byUser.set(s.user_id, []); if (byUser.get(s.user_id).length < MAXD) byUser.get(s.user_id).push(s); }

  let sent = 0, skipped = 0, removed = 0;
  for (const [uid, list] of byUser) try { // i dati rovinati di una persona non fermano gli avvisi degli altri
    const { data: row } = await db.from("fogli_state").select("data").eq("user_id", uid).maybeSingle();
    if (!row) continue;
    const tz = safeTz(list[0].tz), hb = safeH(list[0].hb, 9), hd = safeH(list[0].hd, 8);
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
  } catch (e) { console.error("PROMEMORIA utente: " + (e && e.message)); }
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

// ---- preventivi online: il cliente apre il link, vede il preventivo e accetta o rifiuta
function randTok() { const a = new Uint8Array(18); crypto.getRandomValues(a); return b64u(a.buffer); }
function svc() { const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"); return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null; }
function cleanQuote(q) {
  const s = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  const az = q && q.az && typeof q.az === "object" ? q.az : {};
  const logo = typeof az.logo === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(az.logo) && az.logo.length < 200000 ? az.logo : "";
  return {
    num: s(q.num, 30), ti: s(q.ti, 160), d: s(q.d, 10), val: Math.max(0, Math.min(365, num(q.val))), no: s(q.no, 3000),
    cn: s(q.cn, 120), sct: Math.max(0, Math.min(100, num(q.sct))),
    az: { n: s(az.n, 120), pi: s(az.pi, 40), ind: s(az.ind, 200), tel: s(az.tel, 40), em: s(az.em, 120), logo },
    r: (Array.isArray(q.r) ? q.r : []).slice(0, 200).map((x) => ({ n: s(x && x.n, 300), u: s(x && x.u, 12), q: num(x && x.q), p: num(x && x.p), iv: num(x && x.iv), sc: Math.max(0, Math.min(100, num(x && x.sc))) })),
  };
}
async function pushToUser(db, uid, title, body, url) {
  const pub = Deno.env.get("VAPID_PUBLIC"), prv = Deno.env.get("VAPID_PRIVATE");
  if (!pub || !prv) return 0;
  let subj = (Deno.env.get("VAPID_SUBJECT") || "").trim();
  if (!/^(mailto:|https?:\/\/)/.test(subj)) subj = "mailto:" + (subj || "admin@example.com");
  webpush.setVapidDetails(subj, pub.trim(), prv.trim());
  const { data: subs } = await db.from("push_subs").select("*").eq("user_id", uid);
  let n = 0;
  for (const s of (subs || []).filter(pushOk).slice(0, MAXD)) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title, body, tag: "q" + Date.now(), url }), { TTL: 86400, urgency: "high" }); n++; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await db.from("push_subs").delete().eq("endpoint", s.endpoint); }
  }
  return n;
}
async function handleQuotePublic(req, tok) {
  const j = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(tok || "")) return j({ error: "not_found" }, 404);
  if (!rate("q" + ipOf(req), 60, 60000)) return j({ error: "rate_limited" }, 429);
  const db = svc(); if (!db) return j({ error: "config" }, 500);
  const { data: row, error } = await db.from("quotes_pub").select("data,status,acc_name,answered_at,user_id,qid").eq("token", tok).maybeSingle();
  if (error) { console.error("PREV get: " + error.message); return j({ error: "db" }, 500); }
  if (!row) return j({ error: "not_found" }, 404);
  if (req.method === "GET") {
    let pro = false;
    try { const { data: au } = await db.auth.admin.getUserById(row.user_id); if (au && au.user) pro = (await planFor(db, au.user, false)).plan === "pro"; } catch (_e) { pro = false; }
    const q = row.data && typeof row.data === "object" ? { ...row.data } : {};
    if (!pro && q.az && typeof q.az === "object") q.az = { ...q.az, logo: "" };
    return j({ q, status: row.status, acc_name: row.acc_name, answered_at: row.answered_at, pro });
  }
  let body; try { body = await bodyJson(req, 10000); } catch (_e) { return j({ error: "bad" }, 400); }
  const ok = body && body.answer === "a" ? "a" : body && body.answer === "r" ? "r" : "";
  const name = String((body && body.name) || "").trim().slice(0, 120), note = String((body && body.note) || "").trim().slice(0, 1000);
  if (!ok) return j({ error: "bad" }, 400);
  if (ok === "a" && name.length < 2) return j({ error: "name" }, 400);
  if (row.status !== "i") return j({ status: row.status, acc_name: row.acc_name, answered_at: row.answered_at, already: true });
  const now = new Date().toISOString();
  const { error: ue } = await db.from("quotes_pub").update({ status: ok, acc_name: name, acc_note: note, answered_at: now, updated_at: now }).eq("token", tok).eq("status", "i");
  if (ue) { console.error("PREV answer: " + ue.message); return j({ error: "db" }, 500); }
  const q = row.data || {};
  const who = name || "Il cliente";
  await pushToUser(db, row.user_id, ok === "a" ? "Preventivo accettato!" : "Preventivo rifiutato", who + (ok === "a" ? " ha accettato " : " ha rifiutato ") + "il preventivo " + (q.num || "") + (q.ti ? " - " + q.ti : "") + (note ? ". Nota: " + note.slice(0, 80) : ""), "./?v=p");
  return j({ status: ok, acc_name: name, answered_at: now });
}


// ---- abbonamenti: prova di 14 giorni, piano Gratis (3 preventivi online al mese) e Pro via Stripe
const AI_DAY = 150, TRIAL_DAYS = 14, FREE_QUOTES = 3, FOUNDER_SEATS = 100, FOUNDER_DAYS = 90;
async function founderSeat(db, uid, claim = true) {
  if (!claim) { try { const { data } = await db.from("billing_founders").select("seat,created_at").eq("user_id", uid).maybeSingle(); return data ? { seat: Number(data.seat), at: data.created_at } : null; } catch (_e) { return null; } }
  try { const { data, error } = await db.rpc("claim_founder", { p_uid: uid, p_max: FOUNDER_SEATS }); if (error) return null; return data ? { seat: Number(data.seat), at: data.at } : null; }
  catch (_e) { return null; }
}
async function foundersLeft(db) {
  try { const { count, error } = await db.from("billing_founders").select("user_id", { count: "exact", head: true }); if (error) return null; return Math.max(0, FOUNDER_SEATS - (count || 0)); }
  catch (_e) { return null; }
}
function monthStartIso() { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); }
async function planFor(db, user, claim = true) {
  const uid = user.id;
  const [{ data: comp }, { data: bc0 }] = await Promise.all([
    db.from("billing_comp").select("user_id").eq("user_id", uid).maybeSingle(),
    db.from("billing_customers").select("customer").eq("user_id", uid).maybeSingle(),
  ]);
  let bc = bc0;
  if (!bc && user.email && (user.email_confirmed_at || user.confirmed_at)) {
    const em = String(user.email).trim().toLowerCase();
    const { data: pend } = await db.from("billing_pending").select("customer").eq("email", em).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (pend && pend.customer) {
      const { error: pe } = await db.from("billing_customers").upsert({ user_id: uid, customer: String(pend.customer), email: em }, { onConflict: "user_id" });
      if (!pe) { await db.from("billing_pending").delete().eq("customer", String(pend.customer)); bc = { customer: String(pend.customer) }; }
      else console.error("ABBINA: " + pe.message);
    }
  }
  let sub = null;
  if (bc && bc.customer) { const r = await db.from("billing_subs").select("status,interval,period_end,cancel_at_period_end").eq("customer", bc.customer).maybeSingle(); sub = r.data || null; }
  const created = Date.parse(user.created_at || "") || Date.now();
  let trialEnd = new Date(created + TRIAL_DAYS * 864e5).toISOString();
  const subOk = !!(sub && ["active", "trialing", "past_due"].indexOf(sub.status) > -1 && (!sub.period_end || Date.parse(sub.period_end) + 3 * 864e5 > Date.now()));
  const fs = comp || subOk ? null : await founderSeat(db, uid, claim);
  if (fs) { const fe = (Date.parse(fs.at || "") || Date.now()) + FOUNDER_DAYS * 864e5; if (fe > Date.parse(trialEnd)) trialEnd = new Date(fe).toISOString(); }
  const inTrial = Date.now() < Date.parse(trialEnd);
  const source = comp ? "comp" : subOk ? "sub" : inTrial ? "trial" : "free";
  const { count } = await db.from("quotes_pub").select("qid", { count: "exact", head: true }).eq("user_id", uid).gte("created_at", monthStartIso());
  return { plan: source === "free" ? "free" : "pro", source, trial_end: trialEnd, used: count || 0, limit: FREE_QUOTES, customer: !!(bc && bc.customer), founder: fs ? fs.seat : null,
    sub: sub ? { status: sub.status, interval: sub.interval, period_end: sub.period_end, cancel: !!sub.cancel_at_period_end } : null };
}
function hexOf(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function sameStr(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function handleStripe(req) {
  const j = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { "Content-Type": "application/json" } });
  const secret = (Deno.env.get("STRIPE_WEBHOOK_SECRET") || "").trim();
  if (!secret) return j({ error: "not_configured" }, 503);
  const raw = await req.text();
  const sig = req.headers.get("stripe-signature") || "";
  let t = "", v1 = [];
  for (const kv of sig.split(",")) { const i = kv.indexOf("="); const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim(); if (k === "t") t = v; else if (k === "v1") v1.push(v); }
  if (!/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300 || !v1.length) return j({ error: "bad_signature" }, 400);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = hexOf(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + raw)));
  if (!v1.some((v) => sameStr(v, mac))) return j({ error: "bad_signature" }, 400);
  let ev; try { ev = JSON.parse(raw); } catch (_e) { return j({ error: "bad_json" }, 400); }
  const db = svc(); if (!db) return j({ error: "config" }, 500);
  const o = (ev && ev.data && ev.data.object) || {};
  const typ = String(ev.type || "");
  const evTs = Number(ev.created) || Math.floor(Date.now() / 1000);
  const now = new Date().toISOString();
  if (typ === "checkout.session.completed") {
    const uid = String(o.client_reference_id || "");
    let occupato = false;
    if (/^[0-9a-f-]{36}$/.test(uid) && o.customer) {
      const { data: gia } = await db.from("billing_customers").select("customer").eq("user_id", uid).maybeSingle();
      if (gia && gia.customer && gia.customer !== String(o.customer)) {
        const { data: sv } = await db.from("billing_subs").select("status").eq("customer", gia.customer).maybeSingle();
        occupato = !!(sv && ["active", "trialing", "past_due"].indexOf(sv.status) > -1);
      }
      if (occupato) console.error("STRIPE: account gia abbonato, nuovo cliente " + String(o.customer) + " non abbinato");
    }
    if (occupato) { /* resta il primo abbonamento */ }
    else if (/^[0-9a-f-]{36}$/.test(uid) && o.customer) {
      const { error } = await db.from("billing_customers").upsert({ user_id: uid, customer: String(o.customer), email: (o.customer_details && o.customer_details.email) || null }, { onConflict: "user_id" });
      if (error) { console.error("STRIPE cliente: " + error.message); return j({ error: "db" }, 500); }
    } else if (o.customer) {
      // pagato dal sito senza account: lo abbiniamo all'account con la stessa email (verificata) quando entra
      const em = String((o.customer_details && o.customer_details.email) || o.customer_email || "").trim().toLowerCase();
      if (em) {
        const { error } = await db.from("billing_pending").upsert({ customer: String(o.customer), email: em, created_at: now }, { onConflict: "customer" });
        if (error) { console.error("STRIPE in attesa: " + error.message); return j({ error: "db" }, 500); }
      }
    }
    if (o.customer && o.subscription && (o.payment_status === "paid" || o.payment_status === "no_payment_required")) {
      await db.from("billing_subs").upsert({ customer: String(o.customer), sub: String(o.subscription), status: "active", ev_ts: evTs, updated_at: now }, { onConflict: "customer", ignoreDuplicates: true });
    }
  } else if (typ.indexOf("customer.subscription.") === 0 && o.customer) {
    const it = o.items && o.items.data && o.items.data[0];
    const pe = o.current_period_end || (it && it.current_period_end);
    const iv = (it && it.price && it.price.recurring && it.price.recurring.interval) || (it && it.plan && it.plan.interval) || null;
    const { data: old } = await db.from("billing_subs").select("ev_ts,sub").eq("customer", String(o.customer)).maybeSingle();
    if (!old || !old.ev_ts || evTs >= Number(old.ev_ts) || old.sub !== String(o.id)) {
      const { error } = await db.from("billing_subs").upsert({ customer: String(o.customer), sub: String(o.id), status: typ === "customer.subscription.deleted" ? "canceled" : String(o.status || ""), interval: iv,
        period_end: pe ? new Date(Number(pe) * 1000).toISOString() : null, cancel_at_period_end: !!o.cancel_at_period_end, ev_ts: evTs, updated_at: now }, { onConflict: "customer" });
      if (error) { console.error("STRIPE abbonamento: " + error.message); return j({ error: "db" }, 500); }
    }
  }
  return j({ received: true });
}


// ---- PANNELLO DI CONTROLLO (solo per gli utenti in app_admins)
const NEWS_AUD = ["all", "guest", "free", "trial", "pro", "nopay"];
function dayIso(t) { return new Date(t).toISOString().slice(0, 10); }
async function allRows(db, table, cols, build) {
  const out = []; const step = 1000;
  for (let from = 0; from < 50000; from += step) {
    let q = db.from(table).select(cols); if (build) q = build(q);
    const { data, error } = await q.range(from, from + step - 1);
    if (error) return out; out.push(...(data || [])); if (!data || data.length < step) break;
  }
  return out;
}
async function isAdmin(db, uid) {
  try { const { data, error } = await db.from("app_admins").select("user_id").eq("user_id", uid).maybeSingle(); return !error && !!data; } catch (_e) { return false; }
}
async function adminStats(db) {
  const users = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data) break; const list = data.users || []; users.push(...list); if (list.length < 1000) break;
  }
  const since = dayIso(Date.now() - 90 * 864e5);
  const [comp, cust, subs, founders, quotes, days, push] = await Promise.all([
    allRows(db, "billing_comp", "user_id"),
    allRows(db, "billing_customers", "user_id,customer"),
    allRows(db, "billing_subs", "customer,status,interval,period_end,cancel_at_period_end"),
    allRows(db, "billing_founders", "user_id,seat,created_at"),
    allRows(db, "quotes_pub", "user_id,status,created_at,answered_at"),
    allRows(db, "app_days", "user_id,day", (q) => q.gte("day", since)),
    allRows(db, "push_subs", "user_id"),
  ]);
  const now = Date.now(), m0 = Date.parse(monthStartIso());
  const compS = new Set(comp.map((r) => r.user_id));
  const custOf = new Map(cust.map((r) => [r.user_id, r.customer]));
  const subOf = new Map(subs.map((r) => [r.customer, r]));
  const fOf = new Map(founders.map((r) => [r.user_id, r]));
  const pushS = new Set(push.map((r) => r.user_id));
  const qBy = new Map(), seen = new Map();
  for (const q of quotes) { const o = qBy.get(q.user_id) || { t: 0, m: 0, a: 0, r: 0 }; o.t++; if (Date.parse(q.created_at) >= m0) o.m++; if (q.status === "a") o.a++; if (q.status === "r") o.r++; qBy.set(q.user_id, o); }
  for (const d of days) { const p = seen.get(d.user_id); if (!p || d.day > p.last) seen.set(d.user_id, { last: d.day, n: (p ? p.n : 0) + 1 }); else p.n++; }
  const rows = users.map((u) => {
    const sub = subOf.get(custOf.get(u.id) || "") || null;
    const subOk = !!(sub && ["active", "trialing", "past_due"].indexOf(sub.status) > -1 && (!sub.period_end || Date.parse(sub.period_end) + 3 * 864e5 > now));
    const f = fOf.get(u.id) || null;
    let te = (Date.parse(u.created_at) || now) + TRIAL_DAYS * 864e5;
    if (f) te = Math.max(te, (Date.parse(f.created_at) || now) + FOUNDER_DAYS * 864e5);
    const src = compS.has(u.id) ? "comp" : subOk ? "sub" : te > now ? "trial" : "free";
    const q = qBy.get(u.id) || { t: 0, m: 0, a: 0, r: 0 }, sn = seen.get(u.id);
    const md = u.user_metadata || {};
    return { id: u.id, email: u.email || "", created: u.created_at, confirmed: !!(u.email_confirmed_at || u.confirmed_at), last_login: u.last_sign_in_at || null,
      last_seen: sn ? sn.last : null, days_active: sn ? sn.n : 0, ref: typeof md.ref === "string" ? md.ref.slice(0, 60) : "", src, trial_end: new Date(te).toISOString(),
      founder: f ? f.seat : null, interval: subOk ? sub.interval : null, cancel: subOk ? !!sub.cancel_at_period_end : false, past_due: subOk && sub.status === "past_due",
      q_month: q.m, q_total: q.t, q_acc: q.a, q_rej: q.r, push: pushS.has(u.id) };
  });
  const qDaily = {}, aDaily = {}, dau = {};
  for (const q of quotes) { const d = dayIso(Date.parse(q.created_at)); if (d >= since) qDaily[d] = (qDaily[d] || 0) + 1; if (q.status === "a" && q.answered_at) { const a = dayIso(Date.parse(q.answered_at)); if (a >= since) aDaily[a] = (aDaily[a] || 0) + 1; } }
  for (const d of days) dau[d.day] = (dau[d.day] || 0) + 1;
  return { now: new Date(now).toISOString(), users: rows, quotes_daily: qDaily, accepted_daily: aDaily, active_daily: dau, founders_total: FOUNDER_SEATS, trial_days: TRIAL_DAYS, free_quotes: FREE_QUOTES };
}
function cleanNews(n) {
  const t = (v, k) => (typeof v === "string" ? v.trim().slice(0, k) : "");
  const link = t(n.link, 300);
  const okLink = !link || /^https:\/\/[^\s]+$/.test(link) || /^#(pro|account|preventivi|tariffario|agenda|scadenze)$/.test(link);
  const out = { title: t(n.title, 80), body: t(n.body, 400), cta: t(n.cta, 30), link: okLink ? link : "", aud: NEWS_AUD.indexOf(n.aud) > -1 ? n.aud : "all", active: n.active !== false,
    until: n.until && !isNaN(Date.parse(n.until)) ? new Date(n.until).toISOString() : null };
  return out.title ? out : null;
}
async function handleAdmin(db, user, body) {
  const j = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, "Content-Type": "application/json" } });
  if (!(await isAdmin(db, user.id))) return j({ error: "forbidden" }, 403);
  const a = String(body.admin || "");
  if (a === "check") return j({ ok: true });
  if (a === "stats") return j(await adminStats(db));
  if (a === "live") return j(await adminLive(db));
  if (a === "visits") return j(await adminVisits(db));
  if (a === "news_list") { const { data, error } = await db.from("app_news").select("*").order("created_at", { ascending: false }).limit(100); return error ? j({ error: "db" }, 500) : j({ news: data || [] }); }
  if (a === "news_save") {
    const n = cleanNews(body.news || {}); if (!n) return j({ error: "title" }, 400);
    const id = Number(body.news && body.news.id) || 0;
    const r = id ? await db.from("app_news").update(n).eq("id", id) : await db.from("app_news").insert(n);
    return r.error ? j({ error: "db" }, 500) : j({ ok: true });
  }
  if (a === "news_del") { const id = Number(body.id) || 0; if (!id) return j({ error: "bad" }, 400); const r = await db.from("app_news").delete().eq("id", id); return r.error ? j({ error: "db" }, 500) : j({ ok: true }); }
  return j({ error: "bad" }, 400);
}

// ---- VISITE DEL SITO: statistiche senza cookie di profilazione. L'indirizzo IP serve solo a stimare la citta e non viene salvato.
const GEO_BASE = "https://giornex.com/geo/";
let GEO = null, GEO_P = null;
async function geoLoad() {
  if (GEO) return GEO;
  if (!GEO_P) GEO_P = (async () => {
    const [c, a, b] = await Promise.all([
      fetch(GEO_BASE + "it-citta.json").then((r) => r.json()),
      fetch(GEO_BASE + "it-v4.bin").then((r) => r.arrayBuffer()),
      fetch(GEO_BASE + "it-v6.bin").then((r) => r.arrayBuffer()),
    ]);
    GEO = { c, v4: new DataView(a), n4: a.byteLength / 10, v6: new DataView(b), n6: b.byteLength / 18 };
    return GEO;
  })().catch((e) => { GEO_P = null; throw e; });
  return GEO_P;
}
function ip4num(s) { const p = s.split(".").map(Number); if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255) || !Number.isInteger(x))) return null; return ((p[0] * 256 + p[1]) * 256 + p[2]) * 256 + p[3]; }
function ip6top(s) {
  if (!/^[0-9a-f:]+$/i.test(s)) return null;
  const parts = s.split("::"); if (parts.length > 2) return null;
  const a = parts[0] ? parts[0].split(":") : [], b = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const fill = parts.length === 2 ? Array(Math.max(0, 8 - a.length - b.length)).fill("0") : [];
  const g = [...a, ...fill, ...b].map((x) => parseInt(x || "0", 16)); if (g.length !== 8 || g.some((x) => isNaN(x))) return null;
  return [(g[0] * 65536 + g[1]) >>> 0, (g[2] * 65536 + g[3]) >>> 0];
}
function geoFind(G, ip) {
  ip = String(ip || "").trim(); const mp = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (mp) ip = mp[1];
  let ci = -1; const n = ip4num(ip);
  if (n !== null) {
    let lo = 0, hi = G.n4 - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (G.v4.getUint32(mid * 10, true) <= n) lo = mid + 1; else hi = mid - 1; }
    if (hi >= 0 && G.v4.getUint32(hi * 10 + 4, true) >= n) ci = G.v4.getUint16(hi * 10 + 8, true);
  } else {
    const k = ip6top(ip);
    if (k) {
      const cmp = (o) => { const a = G.v6.getUint32(o, true), b = G.v6.getUint32(o + 4, true); return a !== k[0] ? (a < k[0] ? -1 : 1) : (b !== k[1] ? (b < k[1] ? -1 : 1) : 0); };
      let lo = 0, hi = G.n6 - 1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (cmp(mid * 18) <= 0) lo = mid + 1; else hi = mid - 1; }
      if (hi >= 0 && cmp(hi * 18 + 8) >= 0) ci = G.v6.getUint16(hi * 18 + 16, true);
    }
  }
  if (ci < 0) return null;
  const c = G.c.c[ci]; return c ? { city: c[0], reg: G.c.r[c[1]], lat: c[2], lon: c[3] } : null;
}
const BOT = /bot|crawl|spider|slurp|preview|lighthouse|headless|facebookexternalhit|whatsapp|telegram|curl|wget|python|httpclient|monitor/i;
async function handleHit(req) {
  const ok = new Response(null, { status: 204, headers: CORS });
  if (!rate("h" + ipOf(req), 60, 60000)) return ok;
  let b = null; try { b = await bodyJson(req, 4000); } catch (_e) { return ok; }
  if (!b || typeof b !== "object") return ok;
  const v = String(b.v || ""); if (!/^[a-z0-9]{8,32}$/.test(v)) return ok;
  const ua = req.headers.get("user-agent") || ""; if (!ua || BOT.test(ua)) return ok;
  const db = svc(); if (!db) return ok;
  const now = new Date().toISOString();
  if (b.k === "hb") { await db.from("site_visits").update({ last_seen: now }).eq("id", v); return ok; }
  const { data: ex } = await db.from("site_visits").select("pages").eq("id", v).maybeSingle();
  if (ex) { await db.from("site_visits").update({ last_seen: now, pages: Math.min(999, (ex.pages || 1) + 1), path: String(b.p || "/").slice(0, 120) }).eq("id", v); return ok; }
  const ip = (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "").split(",")[0].trim();
  let g = null; try { g = geoFind(await geoLoad(), ip); } catch (_e) { g = null; }
  const src = String(b.r || "").toLowerCase().replace(/^www\./, "").slice(0, 80);
  await db.from("site_visits").insert({
    id: v, last_seen: now, path: String(b.p || "/").slice(0, 120), entry: String(b.p || "/").slice(0, 120), src, ref: String(b.ref || "").slice(0, 40),
    dev: /ipad|tablet/i.test(ua) ? "tablet" : /mobi|android|iphone/i.test(ua) ? "telefono" : "computer",
    city: g ? g.city : null, reg: g ? g.reg : null, lat: g ? g.lat : null, lon: g ? g.lon : null,
  });
  return ok;
}
function romeDay(iso) { return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }); }
async function adminLive(db) {
  const since = new Date(Date.now() - 75000).toISOString();
  const { data, error } = await db.from("site_visits").select("id,started_at,last_seen,path,src,ref,dev,city,reg,lat,lon,pages").gte("last_seen", since).order("started_at", { ascending: false }).limit(500);
  if (error) throw new Error("db");
  const today = romeDay(new Date().toISOString());
  const start = new Date(Date.now() - 36 * 3600000).toISOString();
  const { data: d2 } = await db.from("site_visits").select("started_at").gte("started_at", start).limit(20000);
  const oggi = (d2 || []).filter((x) => romeDay(x.started_at) === today).length;
  return { now: new Date().toISOString(), live: data || [], oggi };
}
async function adminVisits(db) {
  const start = new Date(Date.now() - 31 * 864e5).toISOString();
  let rows = [], from = 0;
  while (from < 60000) {
    const { data, error } = await db.from("site_visits").select("started_at,last_seen,entry,src,ref,dev,city,reg,lat,lon,pages").gte("started_at", start).order("started_at", { ascending: true }).range(from, from + 999);
    if (error) throw new Error("db");
    rows = rows.concat(data || []); if (!data || data.length < 1000) break; from += 1000;
  }
  return { now: new Date().toISOString(), rows };
}
async function publicNews(db) {
  try {
    const { data, error } = await db.from("app_news").select("id,title,body,cta,link,aud,until,created_at").eq("active", true).order("created_at", { ascending: false }).limit(10);
    if (error) return [];
    return (data || []).filter((n) => !n.until || Date.parse(n.until) > Date.now()).slice(0, 5).map(({ until: _u, ...n }) => n);
  } catch (_e) { return []; }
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
  try { body = await bodyJson(req, 2000000); } catch (_e) { return j({ error: "bad" }, 400); }
  if (!rate("u" + u.user.id, 120, 60000)) return j({ error: "rate_limited" }, 429);
  if (body && body.admin) return await handleAdmin(db, u.user, body);
  if (body && body.plan) {
    try { await db.from("app_days").upsert({ user_id: u.user.id, day: dayIso(Date.now()) }, { onConflict: "user_id,day", ignoreDuplicates: true }); } catch (_e) { /* statistiche: non bloccare */ }
    const pl = await planFor(db, u.user);
    if (await isAdmin(db, u.user.id)) pl.admin = true;
    return j(pl);
  }
  if (body && body.deleteAccount) {
    const uid = u.user.id;
    const pl = await planFor(db, u.user);
    if (pl.source === "sub" && pl.sub && !pl.sub.cancel && pl.sub.status !== "canceled") return j({ error: "active_sub" }, 409);
    for (const tb of ["push_subs", "reminders_sent", "quotes_pub", "billing_customers", "billing_comp", "fogli_state"]) {
      const { error: te } = await db.from(tb).delete().eq("user_id", uid);
      if (te) { console.error("ELIMINA " + tb + ": " + te.message); return j({ error: "db" }, 500); }
    }
    const { error: de } = await db.auth.admin.deleteUser(uid);
    if (de) { console.error("ELIMINA utente: " + de.message); return j({ error: "auth" }, 500); }
    return j({ deleted: true });
  }
  if (body && body.publishQuote) {
    const pq = body.publishQuote, qid = String((pq && pq.qid) || "").slice(0, 30);
    if (!/^[A-Za-z0-9_-]{4,30}$/.test(qid)) return j({ error: "bad" }, 400);
    const data = cleanQuote((pq && pq.data) || {});
    const { data: ex } = await db.from("quotes_pub").select("token,status").eq("user_id", u.user.id).eq("qid", qid).maybeSingle();
    const now = new Date().toISOString();
    if (ex) {
      if (ex.status === "a") return j({ token: ex.token, status: "a", locked: true });
      const { error: ue } = await db.from("quotes_pub").update({ data, status: "i", acc_name: null, acc_note: null, answered_at: null, updated_at: now }).eq("token", ex.token);
      if (ue) { console.error("PREV pub: " + ue.message); return j({ error: "db" }, 500); }
      return j({ token: ex.token, status: "i" });
    }
    const pl = await planFor(db, u.user);
    if (pl.plan !== "pro" && pl.used >= FREE_QUOTES) return j({ error: "limit", used: pl.used, limit: FREE_QUOTES }, 402);
    const token = randTok();
    const { error: ie } = await db.from("quotes_pub").insert({ token, user_id: u.user.id, qid, data, status: "i", created_at: now, updated_at: now });
    if (ie) { console.error("PREV pub: " + ie.message); return j({ error: "db" }, 500); }
    return j({ token, status: "i" });
  }
  if (body && body.cal) {
    const feed = url.replace(/^https?:\/\//, "") + "/functions/v1/smooth-responder?cal=" + u.user.id + "." + (await calSig(u.user.id));
    return j({ webcal: "webcal://" + feed, https: "https://" + feed });
  }
  if ((await planFor(db, u.user)).plan !== "pro") return j({ error: "pro" }, 402);
  const gk = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  if (!gk) return j({ error: "not_configured" }, 503);
  const prompt = String((body && body.ai && body.ai.prompt) || "");
  if (!prompt) return j({ error: "bad" }, 400);
  if (prompt.length > 150000) return j({ error: "too_large" }, 413);
  const first = (Deno.env.get("GEMINI_MODEL") || "").trim();
  if (!rate("ai" + u.user.id, 10, 60000)) return j({ error: "rate_limited" }, 429);
  try { const { data: nAi, error: eAi } = await db.rpc("ai_hit", { p_uid: u.user.id }); if (!eAi && Number(nAi) > AI_DAY) return j({ error: "rate_limited" }, 429); } catch (_e) { /* tabella non ancora creata */ }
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
    const qs = new URL(req.url).searchParams;
    if (qs.get("pq")) return await handleQuotePublic(req, qs.get("pq"));
    if (req.method === "GET" && qs.get("news")) { const db = svc(); const news = db ? await publicNews(db) : []; return new Response(JSON.stringify({ news }), { headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=120" } }); }
    if (req.method === "GET" && qs.get("soci")) { const db = svc(); const left = db ? await foundersLeft(db) : null; return new Response(JSON.stringify({ left, total: FOUNDER_SEATS }), { headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } }); }
    if (req.method === "POST" && qs.get("hit")) return await handleHit(req);
    if (req.method === "GET") { const c = qs.get("cal"); if (c) return await handleCalFeed(c); return new Response("ok"); }
    if (req.headers.get("x-cron-secret")) return await handle(req);
    if (req.headers.get("stripe-signature")) return await handleStripe(req);
    return await handleAi(req);
  } catch (e) {
    console.error("ERRORE send-reminders: " + (e && e.message ? e.message : String(e)));
    return new Response(JSON.stringify({ error: "server" }), { status: 500, headers: { ...CORS, "Content-Type": "application/json" } });
  }
});
