/* Exvius Save Forge UI. Plain JS, no build step. Talks to the local Python server. */
"use strict";
const T = window.FORGE.token;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const fmt = n => Number(n || 0).toLocaleString();
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ------------------------------------------------------------------ icons */
const ICONS = {
  open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z"/><path d="M3 10h18l-2 9H5z"/>',
  save: '<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2z"/><path d="M8 3v5h8V3M8 21v-7h8v7"/>',
  saveas: '<path d="M5 3h9l4 4v5"/><path d="M4 5v14a2 2 0 0 0 2 2h6"/><path d="M8 3v5h6"/><path d="M17 14l4 4-4 4M21 18h-8"/>',
  import: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  unit: '<circle cx="12" cy="7" r="4"/><path d="M4 21c1-5 5-7 8-7s7 2 8 7"/>',
  sword: '<path d="M14 4h6v6L9 21l-6-6z"/><path d="M5 13l6 6M3 21l3-3"/>',
  materia: '<circle cx="12" cy="12" r="8"/><circle cx="9.5" cy="9.5" r="2.5"/>',
  card: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 7l2.5 5L12 17l-2.5-5z"/>',
  esper: '<path d="M12 2l3 6 6 1-4.5 4.5L18 20l-6-3-6 3 1.5-6.5L3 9l6-1z"/>',
  bag: '<path d="M6 8h12l-1 13H7z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  crown: '<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  sparkle: '<path d="M12 2l2 7 7 3-7 3-2 7-2-7-7-3 7-3z"/>',
  bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
  copies: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  apk: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M12 21v-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="8" cy="8" r="1.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7"/><path d="M12 17h.01"/>',
};
const icon = (n, cls = "") => '<svg class="' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[n] || "") + "</svg>";
function iconEl(n) { const s = h("span", { class: "ic", html: icon(n) }); return s; }

const STATIC = window.FORGE && FORGE.web ? "" : "/static/";
const ASSET_V = "?v=" + ((window.FORGE && FORGE.version) || "1.0.8");  // new URL per version so an old cached crystal can never show
/* ------------------------------------------------------------------ placeholders + art */
function placeholder(kind) {
  const letter = { units: "?", equipment: "⚔", materia: "◎", items: "✦", important: "✉", vision_cards: "❖", espers: "✶" }[kind] || "?";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#2f4378"/><stop offset="1" stop-color="#0b1022"/></radialGradient></defs><rect width="64" height="64" fill="url(#g)"/><path d="M32 12 L42 28 L32 52 L22 28 Z" fill="none" stroke="#d9b45b" stroke-opacity=".45" stroke-width="1.5"/><text x="32" y="36" font-size="15" text-anchor="middle" fill="#f7e4a3" fill-opacity=".8" font-family="Segoe UI Symbol, sans-serif">' + letter + '</text></svg>';
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
const ART_KIND = { units: "units", equipment: "equipment", materia: "materia", item: "items", important: "important", vision_cards: "vision_cards", espers: "espers" };
function artImg(kind, id, cls) {
  const ak = ART_KIND[kind] || kind;
  if (window.FORGE && FORGE.web) {
    const urls = window.FORGE_ART_URLS(ak, String(id));
    const img = h("img", { loading: "lazy", alt: "", referrerpolicy: "no-referrer", class: cls || (ak === "units" ? "px" : null), src: urls[0] || placeholder(ak) });
    let n = 0;
    img.onerror = () => { n++; if (n < urls.length) img.src = urls[n]; else { img.onerror = null; img.src = placeholder(ak); } };
    return img;
  }
  const img = h("img", { loading: "lazy", alt: "", class: cls || (ak === "units" ? "px" : null), src: "/art/" + ak + "/" + encodeURIComponent(id) + "?t=" + T });
  img.onerror = () => { img.onerror = null; img.src = placeholder(ak); };
  return img;
}

/* ------------------------------------------------------------------ api */
async function api(path, body, opts = {}) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Token": T }, body: JSON.stringify(body || {}) });
  let j = {};
  try { j = await r.json(); } catch (e) { /* ignore */ }
  if (!r.ok || j.error) throw new Error(j.error || ("Request failed (" + r.status + ")"));
  return j;
}
function toast(msg, kind = "") {
  const t = h("div", { class: "toast " + kind }, msg);
  $("#toasts").append(t);
  setTimeout(() => { t.style.transition = "opacity .4s"; t.style.opacity = "0"; setTimeout(() => t.remove(), 400); }, kind === "err" ? 7000 : 3600);
}
function status(msg) { $("#status").textContent = msg; }
async function busy(label, fn) {
  const b = h("div", { class: "busy" }, h("div", { class: "box" }, h("span", { class: "spinner" }), label));
  document.body.append(b);
  try { return await fn(); } finally { b.remove(); }
}
async function guard(fn) { try { return await fn(); } catch (e) { toast(e.message, "err"); status(e.message); } }

/* ------------------------------------------------------------------ catalog */
let CAT = null;
const IDX = {};
async function loadCatalog() {
  const r = await fetch("/api/catalog?t=" + T);
  CAT = await r.json();
  for (const k of ["units", "equipment", "materia", "items", "important", "vision_cards", "espers"]) {
    IDX[k] = new Map(CAT[k].map(x => [x.id, x]));
  }
  IDX.item = IDX.items;
  IDX.lines = new Map();
  for (const u of CAT.units) { if (!IDX.lines.has(u.line)) IDX.lines.set(u.line, []); IDX.lines.get(u.line).push(u); }
  const order = { base: 0, "7": 1, nv: 2, nva: 3 };
  const byName = new Map();
  for (const x of CAT.equipment) { if (!x.n || x.dup) continue; if (!byName.has(x.n)) byName.set(x.n, []); byName.get(x.n).push(x); }
  for (const g of byName.values()) {
    if (g.length < 2) continue;
    const statsDiffer = new Set(g.map(x => JSON.stringify([x.st, x.pct]))).size > 1;
    for (const x of g) x.dl = x.up ? "+" + x.up : (g.some(y => y.up) ? "base" : statsDiffer ? (equipStatText(x) || "no stats") : (x.src && x.src !== "gl" ? SRC_LABEL[x.src] + " " : "") + "#" + x.id.slice(-4));
  }
  loadDetails();
  for (const l of IDX.lines.values()) l.sort((a, b) => (order[a.f] - order[b.f]) || ((a.p || 0) - (b.p || 0)) || (a.r - b.r) || (a.id < b.id ? -1 : 1));
}
const FORM_LABEL = { base: "", "7": "7★", nv: "NV", nva: "NV-A" };
/* ---- game details (stats, abilities, LB, equipment passives); loaded once on demand */
let DET = null, DETP = null;
function loadDetails() {
  if (!DETP) DETP = fetch("/api/details?t=" + T).then(r => r.json()).then(j => (DET = j)).catch(() => (DET = {}));
  return DETP;
}
const STAT_NAMES = ["HP", "MP", "ATK", "DEF", "MAG", "SPR"];
function equipStatText(x) {
  const out = [];
  (x.st || []).forEach((v, i) => { if (v) out.push(STAT_NAMES[i] + " " + v); });
  (x.pct || []).forEach((v, i) => { if (v) out.push(STAT_NAMES[i] + " +" + v + "%"); });
  return out.join(" · ");
}
function abilName(id) { const a = DET && DET.abil && DET.abil[id]; return a ? (a[0] || "Ability " + id) + (a[1] && !/^Refer to long/.test(a[1]) ? " – " + a[1] : "") : "Ability " + id; }
function magicName(id) { const a = DET && DET.magic && DET.magic[id]; return a ? (a[0] || "Spell " + id) + (a[1] ? " – " + a[1] : "") : "Spell " + id; }
function reqText(req) {
  const m = /^(\d+)@(.*)$/.exec(req || "");
  if (!m) return req ? "Requirement: " + req : "";
  const ids = m[2].split(/[:,]/).filter(Boolean);
  if (m[1] === "3") return "Only for: " + [...new Set(ids.map(unitName))].join(", ");
  return "Requirement (type " + m[1] + "): " + ids.join(", ");
}
function equipTip(x) {
  const e = (DET && DET.equip && DET.equip[x.id]) || {};
  const L = [(x.n || "(no name)") + (x.up ? "  (+" + x.up + " upgrade)" : ""), "Item ID " + x.id + " · " + (EQUIP_TYPE_LABEL[x.t] || x.t || "Gear") + (x.r ? " · ★" + x.r : "") + (x.src ? " · " + SRC_LABEL[x.src] : "")];
  const st = equipStatText(x); L.push(st ? "Stats: " + st : "Stats: none");
  for (const a of e.pa || []) L.push("Passive: " + abilName(a));
  for (const a of e.aa || []) L.push("Grants: " + abilName(a));
  for (const a of e.mg || []) L.push("Grants spell: " + magicName(a));
  if (e.req) L.push(reqText(e.req));
  if (e.tmr) L.push("TMR of " + unitName(e.tmr));
  if (e.stmr) L.push("STMR of " + unitName(e.stmr));
  if (e.acc) L.push("How to get: " + e.acc.join(", "));
  if (e.ev) L.push("Event: " + e.ev.join(", "));
  if (x.dl) L.push("Lookalike tag: " + x.dl);
  if (!DET) L.push("(more details load in a moment)");
  return L.join("\n");
}
function unitTip(x) {
  const d = DET && DET.units && DET.units[x.id];
  const L = [(x.n || "(no name)") + " " + unitFormLabel(x), "Unit ID " + x.id + (x.src ? " · " + SRC_LABEL[x.src] : "")];
  if (d) {
    L.push("Max stats: " + d.m.map((v, i) => STAT_NAMES[i] + " " + v).join(" · "));
    const lb = DET.lbs && DET.lbs[d.lb]; if (lb) L.push("LB: " + lb[0]);
  } else if (DET) L.push("No stat data for this unit");
  if (x.tmr) { const t = x.tmr.split(":"); L.push("TMR: " + ((IDX[t[0] === "22" ? "materia" : "equipment"].get(t[1]) || {}).n || t[1])); }
  if (x.stmr) { const t = x.stmr.split(":"); L.push("STMR: " + ((IDX[t[0] === "22" ? "materia" : "equipment"].get(t[1]) || {}).n || t[1])); }
  L.push("Click ⓘ for full stats and abilities");
  return L.join("\n");
}
function hoverTip(el, fn) { el.addEventListener("mouseenter", () => { el.title = fn(); if (!DET) loadDetails().then(() => { el.title = fn(); }); }); return el; }
function infoBtn(mid) { return h("button", { class: "infobtn", title: "Stats & abilities", onclick: e => { e.stopPropagation(); openDetails(mid); } }, "i"); }
function stepper(value, min, max, onset) {
  const inp = h("input", { type: "number", min, max, value });
  const box = h("div", { class: "amount small-amt" });
  const set = v => { v = Math.floor(Number(v)); if (!Number.isFinite(v)) v = value; v = Math.max(min, Math.min(max, v)); value = v; inp.value = v; onset(v); };
  inp.addEventListener("change", () => set(inp.value));
  box.append(h("button", { title: "One less", onclick: () => set(value - 1) }, "−"), inp, h("button", { title: "One more", onclick: () => set(value + 1) }, "+"));
  return box;
}
function pref(k, def) { try { const v = localStorage.getItem("forge." + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } }
function setPref(k, v) { try { localStorage.setItem("forge." + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
function unitFormLabel(u) { return u.f === "base" ? u.r + "★" : FORM_LABEL[u.f] + (u.p ? "+" : ""); }
function unitName(id) { const u = IDX.units.get(id); return (u && u.n) || ("Unit " + id); }
function stars(n, max = 8) { n = Number(n) || 0; return n > max ? "★" + n : "★".repeat(Math.max(0, n)); }
const EQUIP_TYPE_LABEL = { dagger: "Dagger", sword: "Sword", greatSword: "Great Sword", katana: "Katana", staff: "Staff", rod: "Rod", bow: "Bow", axe: "Axe", hammer: "Hammer", spear: "Spear", harp: "Harp", whip: "Whip", throwing: "Throwing", gun: "Gun", mace: "Mace", fist: "Fist", lightShield: "Light Shield", heavyShield: "Heavy Shield", hat: "Hat", helm: "Helm", clothes: "Clothes", lightArmor: "Light Armor", heavyArmor: "Heavy Armor", robe: "Robe", accessory: "Accessory", other: "Other" };
const SLOT_LABEL = { 1: "Weapons", 2: "Shields", 3: "Head", 4: "Body", 5: "Accessories" };

/* ------------------------------------------------------------------ state */
const S = { info: null, tab: "units", view: null, q: "", chip: "all", sort: "roster", itemKind: "item", renderN: 60, highlight: null, validation: null, boot: null };
const TABS = [
  { id: "units", label: "Units", icon: "unit", count: s => s.units },
  { id: "equipment", label: "Equipment", icon: "sword", count: s => s.equipment },
  { id: "materia", label: "Materia", icon: "materia", count: s => s.materia },
  { id: "vision_cards", label: "Vision Cards", icon: "card", count: s => s.vision_cards },
  { id: "espers", label: "Espers", icon: "esper", count: s => s.espers },
  { id: "items", label: "Items", icon: "bag", count: s => s.items + s.important },
  { id: "profile", label: "Profile & Lapis", icon: "crown", count: () => "" },
  { id: "bank", label: "Training Points", icon: "bolt", count: () => "" },
  { id: "copies", label: "Unit Copies", icon: "copies", count: s => s.units },
];
/* tools that sit under "Advanced" so they don't crowd the main tabs */
const ADV_TABS = [
  { id: "raw", label: "Raw save file", icon: "code", needsSave: true },
  { id: "apk", label: "APK check", icon: "apk", devOnly: true },
  { id: "backups", label: "Backups", icon: "clock" },
  { id: "names", label: "Game names", icon: "tag" },
];
/* Developer-only tools are hidden in the public release. Show them with ?dev=1 in the address
   (the choice is remembered on this device; ?dev=0 hides them again). The code stays in place. */
const DEV_TOOLS = (() => {
  try {
    const q = new URLSearchParams(location.search).get("dev");
    if (q === "1") localStorage.setItem("forge.devTools", "1");
    if (q === "0") localStorage.removeItem("forge.devTools");
    return localStorage.getItem("forge.devTools") === "1";
  } catch (e) { return false; }
})();
function advTabs() { return ADV_TABS.filter(t => DEV_TOOLS || !t.devOnly); }
const FREE_TABS = new Set(["apk", "backups", "names"]);   // work without a save open
const CUSTOM_TABS = new Set(["bank", "copies", "raw", "apk", "backups", "names"]);
function viewTab() { return S.tab === "items" ? S.itemKind : (["copies", "raw", "apk", "backups", "names"].includes(S.tab) ? "profile" : S.tab); }

/* ---- connection watch (Windows app): notice when the editor stops answering, say so plainly, and reconnect by itself */
let CONN_LOST = false, CONN_FAILS = 0, CONN_TIMER = null;
async function pingOnce(ms = 8000) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch("/api/ping", { method: "POST", headers: { "Content-Type": "application/json", "X-Token": T }, body: "{}", signal: ctl.signal });
    if (r.status === 403) return "restarted";
    return r.ok;
  } catch (e) { return false; } finally { clearTimeout(to); }
}
function connBanner(show, text) {
  let b = $("#connBanner");
  if (!show) { if (b) b.remove(); return; }
  if (!b) { b = h("div", { id: "connBanner", class: "conn-banner", role: "alert" }); document.body.append(b); }
  b.textContent = text;
}
async function checkConnection() {
  const ok = await pingOnce();
  if (ok === "restarted") {
    // The editor was started again (new session key). Reload this window to join it.
    connBanner(true, "The editor was started again. Reloading this window…");
    location.reload();
    return;
  }
  if (ok) {
    CONN_FAILS = 0;
    if (CONN_LOST) {
      CONN_LOST = false;
      connBanner(false);
      status("Reconnected to the editor.");
      toast("Reconnected to the editor. You can carry on.", "ok");
      try { await refresh(true); } catch (e) { /* the next click will reload the page view */ }
    }
  } else {
    CONN_FAILS++;
    if (CONN_FAILS >= 2 && !CONN_LOST) {
      CONN_LOST = true;
      const msg = "Lost the connection to the editor. Trying to reconnect by itself… If this stays for more than a minute, close this window and start Save Forge again.";
      connBanner(true, msg);
      status(msg);
    }
  }
  clearTimeout(CONN_TIMER);
  CONN_TIMER = setTimeout(checkConnection, CONN_LOST ? 3000 : 10000);
}
function startConnectionWatch() { CONN_TIMER = setTimeout(checkConnection, 10000); }

/* ------------------------------------------------------------------ chrome */
/* v1.0.11 phone: show the Advanced tabs as normal pills in the same slim tab strip (works in every WebView) */
const PHONE_NAV = window.matchMedia ? matchMedia("(max-width: 820px)") : null;
function flattenAdvForPhone(side, adv) {
  if (!PHONE_NAV) return;
  const apply = () => {
    const sum = adv.querySelector("summary");
    if (PHONE_NAV.matches) {
      if (!adv.classList.contains("flat")) {
        adv.classList.add("flat");
        let after = adv;
        for (const b of [...adv.querySelectorAll(":scope > .tab")]) { side.insertBefore(b, after.nextSibling); after = b; }
        if (sum) sum.onclick = e => { e.preventDefault(); adv.classList.toggle("shut"); setPref("advOpen", !adv.classList.contains("shut")); sync(); };
      }
      adv.open = true;
      adv.classList.toggle("shut", !advTabs().some(t => t.id === S.tab) && !pref("advOpen", false));
    } else if (adv.classList.contains("flat")) {
      adv.classList.remove("flat", "shut");
      if (sum) sum.onclick = () => setTimeout(() => setPref("advOpen", adv.open), 0);
      for (const b of [...side.querySelectorAll(":scope > .tab.adv-tab")]) adv.append(b);
    }
    sync();
  };
  const sync = () => {
    let n = adv.nextSibling;
    while (n && n.classList && n.classList.contains("adv-tab")) { n.classList.toggle("adv-hide", PHONE_NAV.matches && adv.classList.contains("shut")); n = n.nextSibling; }
  };
  for (const b of adv.querySelectorAll(":scope > .tab")) b.classList.add("adv-tab");
  adv._apply = apply;
  apply();
}
if (PHONE_NAV) PHONE_NAV.addEventListener("change", () => { const adv = document.querySelector("#side .adv-group"); if (adv && adv._apply) adv._apply(); });

function renderSide() {
  const side = $("#side");
  side.innerHTML = "";
  side.append(h("div", { class: "nav-h" }, "Collection"));
  const sum = S.info && S.info.summary;
  for (const t of TABS) {
    const b = h("button", { class: "tab" + (S.tab === t.id ? " on" : ""), disabled: !sum, onclick: () => switchTab(t.id) },
      h("span", { class: "ti", html: icon(t.icon) }), h("span", { class: "tl" }, t.label),
      sum && t.count(sum) !== "" ? h("span", { class: "tc" }, fmt(t.count(sum))) : null);
    side.append(b);
  }
  const advOpen = advTabs().some(t => t.id === S.tab);
  const adv = h("details", { class: "adv-group", open: advOpen || pref("advOpen", false) },
    h("summary", { onclick: () => setTimeout(() => setPref("advOpen", adv.open), 0) }, "Advanced"));
  for (const t of advTabs()) {
    adv.append(h("button", { class: "tab" + (S.tab === t.id ? " on" : ""), disabled: t.needsSave && !sum, onclick: () => switchTab(t.id) },
      h("span", { class: "ti", html: icon(t.icon) }), h("span", { class: "tl" }, t.label)));
  }
  side.append(adv);
  flattenAdvForPhone(side, adv);
  if (sum) {
    const pct = Math.min(100, Math.round(100 * sum.units / sum.roster_soft_limit));
    side.append(h("div", { class: "side-card" },
      h("div", {}, "Roster ", h("b", {}, fmt(sum.units)), " units"),
      h("div", { class: "bar" }, h("i", { style: { width: pct + "%", background: pct >= 100 ? "linear-gradient(90deg,#b8862b,#ffc65c)" : "" } })),
      h("div", {}, pct >= 100 ? "That's a big roster. If the game feels slow, trim some units." : "Very large rosters can make the game slower.")));
  }
  const art = S.boot && S.boot.art;
  if (art) {
    side.append(h("div", { class: "side-card" },
      h("div", {}, "Art cache: ", h("b", { id: "artCached" }, fmt(art.cached)), " icons"),
      h("div", { style: { marginTop: "8px", display: "flex", gap: "6px", flexWrap: "wrap" } },
        h("button", { class: "btn sm", onclick: () => prefetch("save") }, "Cache my art"),
        h("button", { class: "btn sm", onclick: openSettings }, iconEl("gear"), "Settings"))));
  }
}
function renderTop() {
  const i = S.info || {};
  const chip = $("#fileChip");
  chip.innerHTML = "";
  if (!i.open) { chip.textContent = "No save open"; chip.title = ""; }
  else {
    chip.append(h("b", {}, i.name || "Save"), " ", h("span", {}, i.file ? "· " + i.file : "· not saved to disk yet"));
    if (i.summary && i.summary.dirty) chip.append(h("span", { class: "dirty" }, "● unsaved changes"));
    chip.title = i.file || "";
  }
  const sum = i.summary || {};
  $$("[data-act]").forEach(b => {
    const a = b.dataset.act;
    b.disabled = (["save", "saveas"].includes(a) && !i.open) || (a === "undo" && !sum.can_undo) || (a === "redo" && !sum.can_redo);
  });
  document.title = (sum.dirty ? "● " : "") + "Exvius Save Forge" + (i.name ? " — " + i.name : "");
}
function setGem(v) {
  const g = $("#gem");
  g.className = "gem";
  const lab = $(".gem-label", g);
  if (!v) { lab.textContent = "Check"; return; }
  if (!v.ok) { g.classList.add("bad"); lab.textContent = v.errors.length + " problem" + (v.errors.length === 1 ? "" : "s"); }
  else if (v.warnings.length) { g.classList.add("warn"); lab.textContent = "OK · " + v.warnings.length + " note" + (v.warnings.length === 1 ? "" : "s"); }
  else { g.classList.add("ok"); lab.textContent = "Save OK"; }
}
let vTimer = null;
function revalidateSoon() {
  clearTimeout(vTimer);
  vTimer = setTimeout(async () => { try { S.validation = await api("/api/validate", { engine: false }); setGem(S.validation); } catch (e) { /* ignore */ } }, 500);
}
function applyInfo(info) { if (info) S.info = info; renderTop(); renderSide(); }

/* ------------------------------------------------------------------ pages */
async function switchTab(id) {
  S.tab = id; S.q = ""; S.chip = "all"; S.renderN = 60; S.highlight = null;
  if (id !== "units") S.sort = "roster";
  await refresh();
}
async function refresh(keepScroll) {
  if ((!S.info || !S.info.open) && !FREE_TABS.has(S.tab)) { renderSide(); return renderWelcome(); }
  if (!S.info || !S.info.open) { S.view = null; renderSide(); return renderPage(); }
  const wrap = $(".list-wrap") || $(".pgrid");
  const top = keepScroll && wrap ? wrap.scrollTop : 0;
  const r = await api("/api/view", { tab: viewTab() });
  S.view = r.view;
  try { const a = await api("/api/art/status", {}); if (S.boot && S.boot.art) S.boot.art.cached = a.cached; } catch (e) { /* ignore */ }
  applyInfo(r.info);
  renderPage();
  const w2 = $(".list-wrap") || $(".pgrid");
  if (w2 && keepScroll) w2.scrollTop = top;
}
async function op(name, args, msg) {
  return guard(async () => {
    const wrap = $(".list-wrap") || $(".pgrid");
    const top = wrap ? wrap.scrollTop : 0;
    const r = await api("/api/op", { op: name, args, tab: viewTab() });
    S.view = r.view; applyInfo(r.info);
    if (r.result && r.result.key) S.highlight = r.result.key;
    renderPage();
    const w2 = $(".list-wrap") || $(".pgrid");
    if (w2) w2.scrollTop = top;
    if (r.result && r.result.message) toast(r.result.message, "warn");
    else if (msg) status(msg);
    revalidateSoon();
    return r.result;
  });
}
function pageHead(title, sub, tools) {
  return h("div", { class: "page-head" }, h("div", {}, h("div", { class: "page-title" }, title), h("div", { class: "page-sub" }, sub)), h("div", { class: "tools" }, tools || []));
}
function searchBox(ph) {
  const inp = h("input", { placeholder: ph, value: S.q });
  let t = null;
  inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { S.q = inp.value; S.renderN = 60; renderList(); }, 140); });
  return h("div", { class: "search" }, h("span", { html: icon("search") }), inp);
}
function chipRow(opts, cur, on, cls = "") {
  return h("div", { class: "chips" }, opts.map(([v, l]) => h("button", { class: "chip " + cls + (cur === v ? " on" : ""), onclick: () => on(v) }, l)));
}
function renderPage() {
  const main = $("#main");
  main.innerHTML = "";
  const t = S.tab;
  if (t === "profile") return renderProfile(main);
  if (t === "bank") return renderBank(main);
  if (t === "copies") return renderCopies(main);
  if (t === "raw") return renderRaw(main);
  if (t === "apk") return renderApk(main);
  if (t === "backups") return renderBackups(main);
  if (t === "names") return renderNames(main);
  const title = { units: "Units", equipment: "Equipment", materia: "Materia", vision_cards: "Vision Cards", espers: "Espers", items: "Items" }[t];
  const sub = {
    units: "Each row is a stack of identical copies. Click a picture to swap the unit, use the pills to switch form.",
    equipment: "Owned equipment and how many of each. Gear worn by units is counted separately.",
    materia: "Abilities and spells you own. Materia slotted on units is shown as worn.",
    vision_cards: "Each row is a card at one level. Change the amount to add or remove copies.",
    espers: "One of each esper. Set awakening, level and the board in a click.",
    items: "Consumables, materials, awakening items, summon tickets and keys.",
  }[t];
  const tools = [searchBox("Search your " + title.toLowerCase() + "…")];
  if (t === "units") {
    tools.push(h("select", { class: "sel", onchange: e => { S.sort = e.target.value; S.renderN = 60; renderList(); } },
      [["roster", "Game order"], ["name", "Name A→Z"], ["rarity", "Rarity"], ["count", "Most copies"]].map(([v, l]) => h("option", { value: v, selected: S.sort === v }, l))));
    const pinOn = !S.view || S.view.pin !== false;
    tools.push(h("div", { class: "toggle" + (pinOn ? " on" : ""), id: "pinToggle", title: "Keep units you added this session at the top, tagged NEW", onclick: () => op("pin", { on: !pinOn }) }, h("span", { class: "sw" }), "Pin new"));
    if (S.view && (S.view.recent || []).length) tools.push(h("button", { class: "btn", title: "Remove the NEW tags and unpin", onclick: () => op("clear_recent", {}, "Cleared NEW tags") }, "Clear NEW"));
    tools.push(h("button", { class: "btn", id: "mergeBtn", title: "Fuse spare copies up the game's awakening chain (preview first)", onclick: () => openMerge() }, h("span", { html: icon("crown") }), "Merge Up"));
    tools.push(h("button", { class: "btn crystal", id: "randomBtn", title: "Roll random units, keep the ones you like", onclick: () => openRandom() }, h("span", { html: icon("sparkle") }), "Add Random Vision"));
  }
  if (t === "equipment") {
    tools.push(h("select", { class: "sel", id: "eqSort", onchange: e => { S.esort = e.target.value; S.renderN = 60; renderList(); } },
      EQ_SORTS.map(([v, l]) => h("option", { value: v, selected: (S.esort || "roster") === v }, l))));
    tools.push(h("button", { class: "btn", id: "eqDir", title: "Flip ascending / descending", onclick: e => { S.edir = -(S.edir || -1); e.currentTarget.textContent = S.edir < 0 ? "↓ High first" : "↑ Low first"; renderList(); } }, (S.edir || -1) < 0 ? "↓ High first" : "↑ Low first"));
  }
  main.append(pageHead(title, sub, tools));
  const filters = h("div", { class: "filters", style: { padding: "0 24px 8px" } });
  if (t === "units") filters.append(chipRow([["all", "All"], ["7", "7★"], ["nv", "NV & NV-A"], ["base", "Base"], ["party", "In a party"], ["tmr", "TMR not done"]], S.chip, v => { S.chip = v; S.renderN = 60; renderPage(); }));
  if (t === "items") filters.append(chipRow([["item", "Items & Materials"], ["important", "Tickets & Keys"]], S.itemKind, async v => { S.itemKind = v; S.renderN = 60; await refresh(); }, "c"));
  if (filters.childNodes.length) main.append(filters);
  main.append(h("div", { class: "list-wrap" }));
  renderList();
}
const EQ_SORTS = [["roster", "Game order"], ["name", "Name"], ["rarity", "Rarity"], ["s0", "HP"], ["s1", "MP"], ["s2", "ATK"], ["s3", "DEF"], ["s4", "MAG"], ["s5", "SPR"]];
function sortEquip(L, key, dir, get) {
  get = get || (x => x);
  const nm = (a, b) => (get(a).n || "~").localeCompare(get(b).n || "~") || (get(a).id < get(b).id ? -1 : 1);
  if (key === "name") return L.sort((a, b) => dir < 0 ? nm(b, a) : nm(a, b));
  if (key === "rarity") return L.sort((a, b) => dir * ((get(a).r || 0) - (get(b).r || 0)) || nm(a, b));
  if (key && key[0] === "s") {
    const i = Number(key.slice(1));
    const v = x => ((get(x).st || [])[i] || 0);
    const pv = x => ((get(x).pct || [])[i] || 0);
    return L.sort((a, b) => dir * (v(a) - v(b)) || dir * (pv(a) - pv(b)) || nm(a, b));
  }
  return L;
}
function filteredRows() {
  const rows = (S.view && S.view.rows) || [];
  const q = S.q.trim().toLowerCase();
  const kind = viewTab();
  const look = kind === "units" ? IDX.units : IDX[kind === "item" ? "items" : kind];
  let out = rows.filter(r => {
    const id = r.mid || r.id;
    const c = look && look.get(id);
    if (q && !((c && c.n || "").toLowerCase().includes(q) || String(id).includes(q))) return false;
    if (kind === "units") {
      const f = c ? c.f : "base";
      if (S.chip === "7" && f !== "7") return false;
      if (S.chip === "nv" && !(f === "nv" || f === "nva")) return false;
      if (S.chip === "base" && f !== "base") return false;
      if (S.chip === "party" && !r.party) return false;
      if (S.chip === "tmr" && !(r.tmr && r.tmr.state !== "done" && r.tmr.state !== "na")) return false;
    }
    return true;
  });
  if (kind === "units") {
    const nm = r => unitName(r.mid);
    if (S.sort === "name") out = out.slice().sort((a, b) => nm(a).localeCompare(nm(b)));
    if (S.sort === "rarity") out = out.slice().sort((a, b) => ((IDX.units.get(b.mid) || {}).r - (IDX.units.get(a.mid) || {}).r) || nm(a).localeCompare(nm(b)));
    if (S.sort === "count") out = out.slice().sort((a, b) => b.count - a.count);
    if (S.view && S.view.pin !== false && out.some(r => r.new)) out = [...out.filter(r => r.new).sort((a, b) => b.new - a.new), ...out.filter(r => !r.new)];
  }
  if (kind === "equipment" && S.esort && S.esort !== "roster") out = sortEquip(out.slice(), S.esort, S.edir || -1, r => IDX.equipment.get(r.id) || { id: r.id });
  return out;
}
let io = null;
function renderList() {
  const wrap = $(".list-wrap");
  if (!wrap) return;
  wrap.innerHTML = "";
  const kind = viewTab();
  const rows = filteredRows();
  if (S.highlight) {
    const ix = rows.findIndex(r => r.key === S.highlight || r.id === S.highlight);
    if (ix >= 0) S.renderN = Math.max(S.renderN, ix + 10);
  }
  const head = {
    units: ["", "Unit", "Level", "Limit Burst", "EX", "Trust", "Pots", ["Copies owned", "How many identical copies of this unit are in your box. Extra copies are only useful for merging/awakening."], ""],
    bag: ["", "Item", "Stack", ["Quantity", "How many of this you own (up to the game's stack limit)"], ""], vc: ["", "Vision Card", "Level", ["Copies owned", "How many identical copies of this card at this level you own (extras are for fusing)"], ""], esper: ["", "Esper", "Awakening", "Level", "Board", ""],
  };
  const cls = kind === "units" ? "cols-units" : kind === "vision_cards" ? "cols-vc" : kind === "espers" ? "cols-esper" : "cols-bag";
  const hk = kind === "units" ? head.units : kind === "vision_cards" ? head.vc : kind === "espers" ? head.esper : head.bag;
  wrap.append(h("div", { class: "list-head " + cls }, hk.map(x => Array.isArray(x) ? h("div", { title: x[1], class: "has-tip" }, x[0] + " ⓘ") : h("div", {}, x))));
  wrap.append(addRow(kind, cls));
  if (!rows.length) wrap.append(h("div", { class: "empty-note" }, S.q ? "Nothing matches “" + S.q + "”." : (EMPTY_NOTE[kind] || "Nothing here yet. Tap the + slot above to add something.").replace(/Tap /g, forgeEnv().tap + " ")));
  const n = Math.min(rows.length, S.renderN);
  const maker = kind === "units" ? unitRow : kind === "vision_cards" ? vcRow : kind === "espers" ? esperRow : bagRow;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < n; i++) frag.append(maker(rows[i], cls, kind));
  wrap.append(frag);
  if (rows.length > n) {
    const more = h("div", { class: "more" }, "Showing " + fmt(n) + " of " + fmt(rows.length) + " rows · scroll for more");
    wrap.append(more);
    if (io) io.disconnect();
    io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { const top = wrap.scrollTop; S.renderN += 80; renderList(); wrap.scrollTop = top; } }, { root: wrap, rootMargin: "400px" });
    io.observe(more);
  } else wrap.append(h("div", { class: "more" }, fmt(rows.length) + " row" + (rows.length === 1 ? "" : "s")));
  if (S.highlight) {
    const el = wrap.querySelector('[data-key="' + CSS.escape(S.highlight) + '"]');
    if (el) { el.scrollIntoView({ block: "center" }); el.animate([{ boxShadow: "0 0 0 2px #63e6a8, 0 0 30px #63e6a8" }, { boxShadow: "none" }], { duration: 1400 }); }
    S.highlight = null;
  }
}
function addRow(kind, cls) {
  const label = { units: "Add a unit", equipment: "Add equipment", materia: "Add materia", item: "Add an item", important: "Add a ticket or key", vision_cards: "Add a vision card", espers: "Add an esper" }[kind];
  const slot = h("div", { class: "slot blank" }, h("div", { class: "in" }, h("span", { class: "plus" }, "+")));
  return h("div", { class: "row add-row " + cls, onclick: () => openPicker(kind, { mode: "add" }) },
    slot, h("div", { class: "hint", style: { gridColumn: "2 / -1" } }, h("b", {}, label), h("div", {}, forgeEnv().tap + " the + slot to browse every " + ({ units: "unit", vision_cards: "vision card", espers: "esper" }[kind] || "item") + " with pictures, search and filters.")));
}
function slotFor(kind, id, extraCls, badge, onclick) {
  const s = h("div", { class: "slot " + (extraCls || ""), title: "Click to change", onclick }, h("div", { class: "in" }, artImg(kind, id)));
  if (badge) s.append(badge);
  return s;
}
function amountCtl(value, cap, onset) {
  const inp = h("input", { type: "number", min: 0, max: cap, value: value });
  const box = h("div", { class: "amount" });
  const commit = v => {
    v = Math.floor(Number(v));
    if (!Number.isFinite(v) || v < 0) { inp.value = value; return; }
    if (v > cap) { box.classList.add("bad"); toast("The limit here is " + fmt(cap) + ". I set it to the max.", "warn"); v = cap; }
    if (v !== value) onset(v);
  };
  inp.addEventListener("change", () => commit(inp.value));
  inp.addEventListener("keydown", e => { if (e.key === "Enter") inp.blur(); });
  box.append(h("button", { title: "One less", onclick: e => { e.stopPropagation(); commit(value - 1); } }, "−"), inp, h("button", { title: "One more", onclick: e => { e.stopPropagation(); commit(value + 1); } }, "+"));
  return h("div", {}, box, h("div", { class: "amount-cap" }, "max " + fmt(cap)));
}
function numCtl(value, max, onset, w) {
  const inp = h("input", { class: "num", type: "number", min: 1, max, value });
  inp.addEventListener("change", () => { let v = Math.floor(Number(inp.value)); if (!Number.isFinite(v)) { inp.value = value; return; } v = Math.max(1, Math.min(max, v)); if (v !== value) onset(v); else inp.value = v; });
  inp.addEventListener("keydown", e => { if (e.key === "Enter") inp.blur(); });
  if (w) inp.style.width = w;
  return inp;
}
function removeBtn(onclick, title) { return h("button", { class: "xbtn", title: title || "Remove", onclick, html: icon("x") }); }

/* ---- unit rows */
function unitRow(g, cls) {
  const u = IDX.units.get(g.mid) || { n: "", r: 0, f: "base", line: g.mid };
  const key = g.key;
  const slotCls = u.f === "nv" || u.f === "nva" ? "nv" : u.r >= 7 ? "r7" : "";
  const badge = h("span", { class: "badge" + (slotCls === "nv" ? " nvb" : "") }, unitFormLabel(u));
  const edit = (field, value, msg) => op("unit_edit", { key, field, value }, msg);
  const forms = (IDX.lines.get(u.line) || []).filter(x => x.n === u.n || x.f !== "base" || x.r >= 5);
  const formPills = h("div", { class: "forms" }, forms.length > 1 ? forms.map(x =>
    h("button", { class: "form" + (x.id === g.mid ? " on" : "") + (x.f === "nv" || x.f === "nva" ? " nv" : ""), title: x.n + " " + unitFormLabel(x) + " (" + x.id + ")",
      onclick: () => x.id !== g.mid && edit("form", x.id, "Changed form") }, unitFormLabel(x))) : null);
  const isNew = g.new && S.view && S.view.pin !== false;
  const info = h("div", {}, h("div", { class: "name" + (u.n ? "" : " unnamed") }, isNew ? h("span", { class: "newtag", title: "Added this session" }, "NEW") : null, u.n || "Unknown unit", " ", infoBtn(g.mid)),
    h("div", { class: "meta" }, h("span", { class: "stars" }, u.f === "nv" || u.f === "nva" ? "NV" : stars(u.r)),
      g.party ? h("span", { class: "tag party", title: "Copies used in a party are protected from removal" }, "Party ×" + g.party) : null,
      g.geared ? h("span", { class: "tag gear" }, "Geared ×" + g.geared) : null,
      g.fav ? h("span", { class: "tag" }, "♥") : null, srcTag(u), standinTag(u), h("span", { class: "tag id" }, g.mid)), formPills);
  const lv = h("div", {}, h("div", { class: "ctl-label" }, "Lv " + g.level + " / " + g.ml),
    h("div", { class: "lv" }, numCtl(g.level, g.ml, v => edit("level", v)), h("button", { class: "maxbtn" + (g.level >= g.ml ? " at" : ""), onclick: () => edit("level", "max") }, "MAX")),
    h("div", { class: "lvbar" }, h("i", { style: { width: Math.round(100 * g.level / Math.max(1, g.ml)) + "%" } })));
  const lb = g.lbmax ? h("div", {}, h("div", { class: "ctl-label" }, "LB " + g.lb + " / " + g.lbmax),
    h("div", { class: "lv" }, numCtl(g.lb, g.lbmax, v => edit("lb", v), "52px"), h("button", { class: "maxbtn" + (g.lb >= g.lbmax ? " at" : ""), onclick: () => edit("lb", "max") }, "MAX")))
    : h("div", { class: "small" }, "No LB");
  const pips = h("div", { class: "pips" + (g.exmax ? "" : " off"), title: g.exmax ? "EX awakening rank" : "EX is for NV units" });
  for (let i = 1; i <= Math.max(3, g.exmax); i++) pips.append(h("span", { class: "pip" + (i <= g.ex ? " on" : ""), onclick: () => edit("ex", g.ex === i ? i - 1 : i) }));
  const ex = h("div", {}, h("div", { class: "ctl-label" }, g.exmax ? "EX " + g.ex : "EX"), pips);
  const tchip = (lab, t, field) => {
    const st = t.state;
    const el = h("button", { class: "tchip " + st, title: st === "na" ? "None for this form" : (st === "done" ? lab + " trust 100% (click to reset)" : lab + " trust " + (t.pct || 0) + "%. Click for 100% and get the reward") ,
      onclick: () => edit(field, st !== "done", st !== "done" ? lab + " set to 100%" : lab + " reset") });
    if (st !== "na" && t.id) { const k = { 21: "equipment", 22: "materia", 20: "item", 23: "important" }[t.kind] || "equipment"; el.append(artImg(k, t.id)); }
    else el.append(h("span", { class: "ph" }));
    el.append(st === "partial" ? lab + " " + Math.round(t.pct) + "%" : lab);
    return el;
  };
  const trust = h("div", { class: "trust" }, tchip("TMR", g.tmr, "tmr"), tchip("STMR", g.stmr, "stmr"));
  const pots = h("div", { class: "toggle" + (g.pots === "max" ? " on" : ""), title: "Stat pots (HP/MP/ATK/DEF/MAG/SPR)", onclick: () => edit("pots", g.pots !== "max") }, h("span", { class: "sw" }), g.pots === "partial" ? "Part" : "Max");
  const amt = amountCtl(g.count, Math.max(10, g.count), v => op("unit_count", { key, count: v }, "Copies set to " + v));
  return h("div", { class: "row " + cls + (isNew ? " is-new" : ""), "data-key": key },
    hoverTip(slotFor("units", g.mid, slotCls, badge, () => openPicker("units", { mode: "replace", key, mid: g.mid })), () => unitTip(u)),
    info, lv, lb, ex, trust, pots, amt,
    removeBtn(() => confirmRemove(u.n + " ×" + g.count, () => op("unit_remove", { key }, "Removed")), "Remove these copies"));
}
/* ---- bag rows */
function bagRow(r, cls, kind) {
  const c = IDX[kind === "item" ? "items" : kind].get(r.id) || { n: "", cap: 999 };
  const cap = c.cap || 999;
  const meta = [];
  if (kind === "equipment") { meta.push(h("span", { class: "tag" }, EQUIP_TYPE_LABEL[c.t] || c.t || "Gear")); if (c.dl) meta.push(h("span", { class: "tag look" }, c.dl)); const stt = equipStatText(c); if (stt) meta.push(h("span", { class: "eqstats" }, stt)); }
  if (kind === "item" || kind === "important") meta.push(h("span", { class: "tag" }, (c.c || "").replace(/^\w/, m => m.toUpperCase())));
  if (c.r) meta.unshift(h("span", { class: "stars" }, stars(c.r)));
  if (r.worn) meta.push(h("span", { class: "tag gear", title: "Equipped on units right now" }, "Worn ×" + r.worn));
  meta.push(h("span", { class: "tag id" }, r.id));
  const bslot = slotFor(kind, r.id, c.r >= 7 ? "r7" : "", null, () => openPicker(kind, { mode: "replace", id: r.id }));
  if (kind === "equipment") hoverTip(bslot, () => equipTip(c));
  return h("div", { class: "row " + cls, "data-key": r.id },
    bslot,
    h("div", {}, h("div", { class: "name" + (c.n ? "" : " unnamed") }, c.n || "Unknown (" + r.id + ")"), h("div", { class: "meta" }, meta)),
    h("div", { class: "small" }, "Stacks to " + fmt(cap)),
    amountCtl(r.count, cap, v => op("bag_set", { kind, id: r.id, count: v }, "Amount set to " + fmt(v))),
    removeBtn(() => confirmRemove(c.n || r.id, () => op("bag_set", { kind, id: r.id, count: 0 }, "Removed"))));
}
/* ---- vision card rows */
function vcRow(g, cls) {
  const c = IDX.vision_cards.get(g.id) || { n: "", r: 0, ml: 1 };
  const key = g.key;
  return h("div", { class: "row " + cls, "data-key": key },
    slotFor("vision_cards", g.id, c.r >= 5 ? "r7" : "", h("span", { class: "badge" }, "Lv" + g.level), () => openPicker("vision_cards", { mode: "replace", key })),
    h("div", {}, h("div", { class: "name" + (c.n ? "" : " unnamed") }, c.n || "Unknown card"),
      h("div", { class: "meta" }, h("span", { class: "stars" }, stars(c.r)), g.worn ? h("span", { class: "tag gear" }, "Equipped ×" + g.worn) : null, h("span", { class: "tag id" }, g.id))),
    h("div", {}, h("div", { class: "ctl-label" }, "Lv " + g.level + " / " + g.ml), h("div", { class: "lv" }, numCtl(g.level, g.ml, v => op("vc_edit", { key, field: "level", value: v })),
      h("button", { class: "maxbtn" + (g.level >= g.ml ? " at" : ""), onclick: () => op("vc_edit", { key, field: "level", value: "max" }) }, "MAX"))),
    amountCtl(g.count, Math.max(10, g.count), v => op("vc_count", { key, count: v }, "Copies set to " + v)),
    removeBtn(() => confirmRemove((c.n || g.id) + " ×" + g.count, () => op("vc_count", { key, count: 0 }, "Removed"))));
}
/* ---- esper rows */
function esperRow(r, cls) {
  const c = IDX.espers.get(r.id) || { n: "Esper " + r.id };
  const aw = h("div", { class: "pips", title: "Awakening (stars)" });
  for (let i = 1; i <= r.rmax; i++) aw.append(h("span", { class: "pip" + (i <= r.rarity ? " on" : ""), style: { borderColor: "rgba(217,180,91,.6)" }, onclick: () => op("esper_edit", { id: r.id, rarity: i }) }));
  return h("div", { class: "row " + cls, "data-key": r.id },
    slotFor("espers", r.id, r.rarity >= 3 ? "r7" : "", h("span", { class: "badge" }, "★" + r.rarity), null),
    h("div", {}, h("div", { class: "name" }, c.n), h("div", { class: "meta" }, h("span", { class: "tag" }, "CP left " + r.cp), h("span", { class: "tag id" }, "#" + r.id))),
    h("div", {}, h("div", { class: "ctl-label" }, "Awakening " + r.rarity + " / " + r.rmax), aw),
    h("div", {}, h("div", { class: "ctl-label" }, "Lv " + r.level + " / " + r.ml), h("div", { class: "lv" }, numCtl(r.level, r.ml, v => op("esper_edit", { id: r.id, level: v })),
      h("button", { class: "maxbtn" + (r.level >= r.ml ? " at" : ""), onclick: () => op("esper_edit", { id: r.id, level: "max" }) }, "MAX"))),
    h("div", {}, h("div", { class: "ctl-label" }, "Board " + r.nodes + " / " + r.nodes_max + " nodes"),
      h("div", { class: "lv" }, h("button", { class: "maxbtn" + (r.nodes >= r.nodes_max ? " at" : ""), onclick: () => op("esper_edit", { id: r.id, board: "max" }, "Board completed") }, "LEARN ALL"),
        h("button", { class: "maxbtn", onclick: () => op("esper_edit", { id: r.id, board: "clear" }, "Board reset") }, "RESET")),
      h("div", { class: "lvbar" }, h("i", { style: { width: Math.round(100 * r.nodes / Math.max(1, r.nodes_max)) + "%" } }))),
    removeBtn(() => confirmRemove(c.n, () => op("esper_remove", { id: r.id }, "Removed"))));
}
/* ---- profile */
function renderProfile(main) {
  const p = S.view.profile;
  main.append(pageHead("Profile & Lapis", "Your name, rank and currencies. Values are capped at what the game can hold."));
  const grid = h("div", { class: "pgrid" });
  const money = (field, label, cur, quick) => {
    const inp = h("input", { type: "number", min: 0, max: p.currency_cap, value: p[field] });
    inp.addEventListener("change", () => op("profile", { field, value: Math.max(0, Math.min(p.currency_cap, Math.floor(Number(inp.value) || 0))) }, label + " updated"));
    return h("div", { class: "pcard" }, h("h3", {}, h("span", { class: "cur " + cur }), label), h("div", { class: "bigin" }, inp),
      h("div", { class: "quick" }, quick.map(([l, v]) => h("button", { class: "btn sm", onclick: () => op("profile", { field, value: v === "max" ? p.currency_cap : p[field] + v }, label + " updated") }, l))));
  };
  const name = h("input", { class: "text", value: p.handle_name, maxlength: 14, style: { width: "100%", fontSize: "18px", height: "42px" } });
  name.addEventListener("change", () => op("profile", { field: "handle_name", value: name.value }, "Name updated"));
  grid.append(h("div", { class: "pcard" }, h("h3", {}, h("span", { class: "cur name" }), "Player name"), name, h("div", { class: "small", style: { marginTop: "8px" } }, "Up to 14 characters. Player ID " + p.user_id)));
  const rank = h("input", { type: "range", min: 1, max: p.rank_max, value: p.rank });
  const rv = h("b", { style: { fontSize: "26px", color: "var(--gold2)", fontFamily: "var(--serif)" } }, p.rank);
  rank.addEventListener("input", () => rv.textContent = rank.value);
  rank.addEventListener("change", () => op("profile", { field: "rank", value: Number(rank.value) }, "Rank updated"));
  grid.append(h("div", { class: "pcard" }, h("h3", {}, h("span", { class: "cur rank" }), "Rank"), h("div", { style: { display: "flex", alignItems: "baseline", gap: "8px" } }, rv, h("span", { class: "small" }, "of " + p.rank_max + " · NRG " + p.nrg + " / " + p.nrg_cap)), rank,
    h("div", { class: "field", style: { marginTop: "12px", marginBottom: "0" } }, h("label", {}, "Rank EXP (progress to the next rank, 0–" + fmt(p.rank_exp_max) + ")"), (() => { const e = h("input", { class: "text", type: "number", min: 0, max: p.rank_exp_max, value: p.rank_exp }); e.addEventListener("change", () => op("profile", { field: "rank_exp", value: Number(e.value) || 0 }, "Rank EXP updated")); return e; })()),
    h("div", { class: "quick" }, h("button", { class: "btn sm", onclick: () => op("profile", { field: "rank", value: p.rank_max }) }, "Max rank"), h("button", { class: "btn sm", onclick: () => op("profile", { field: "nrg", value: Math.max(p.nrg_cap, 1) * 2 }) }, "Refill NRG ×2"))));
  grid.append(money("lapis_free", "Lapis", "lapis", [["+10k", 10000], ["+100k", 100000], ["Max", "max"]]));
  grid.append(money("lapis_paid", "Paid Lapis", "lapis2", [["+10k", 10000], ["Max", "max"]]));
  grid.append(money("gil", "Gil", "gil", [["+1M", 1000000], ["+100M", 100000000], ["Max", "max"]]));
  grid.append(money("friend_point", "Friend Points", "fp", [["+10k", 10000], ["Max", "max"]]));
  const i = S.info;
  grid.append(h("div", { class: "pcard" }, h("h3", {}, h("span", { html: icon("folder") }), "This save"),
    h("div", { class: "small" }, "File"), h("div", { class: "mono" }, i.file || "(not saved yet)"),
    h("div", { class: "small", style: { marginTop: "8px" } }, "Backups (one is made before every save)"), h("div", { class: "mono" }, (S.boot && S.boot.backups) || ""),
    i.last_backup ? h("div", { class: "small", style: { marginTop: "6px" } }, "Last backup: ", h("span", { class: "mono" }, i.last_backup)) : null,
    window.FORGE && FORGE.web ? h("div", { class: "small", style: { marginTop: "6px" } }, "Web version: your original file is never changed. Saving downloads a new checked copy.") : h("div", { class: "quick" }, h("button", { class: "btn sm", onclick: () => api("/api/open_folder", { what: "backups" }).then(r => status("Backups: " + r.path)) }, "Open backups folder")),
    p.note ? h("div", { class: "small", style: { marginTop: "8px" } }, "Note: " + p.note) : null));
  main.append(grid);
}

/* ------------------------------------------------------------------ welcome */
function renderWelcome() {
  renderTop(); renderSide();
  const main = $("#main");
  main.innerHTML = "";
  const wrap = h("div", { class: "welcome" });
  main.append(wrap);
  showChooser(wrap, false);
}

/* ------------------------------------------------------------------ first-time guide */
function forgeEnv() {
  const apk = !!(window.FORGE && FORGE.apk), web = !!(window.FORGE && FORGE.web);
  const phone = apk || (window.matchMedia && matchMedia("(pointer: coarse)").matches && innerWidth < 900);
  return { apk, web, phone, exe: !web, tap: phone ? "Tap" : "Click", tapl: phone ? "tap" : "click" };
}
const GUIDE_CARDS = [
  { id: "edit", icon: "unit", title: "Edit my Exvius Offline save", line: "Add units, gear and lapis to the game you're playing now." },
  { id: "equip", icon: "import", title: "Bring back my old Global box", line: "Rebuild the collection you had in FFBE Global, from an FFBE Equip export (explained inside)." },
  { id: "fresh", icon: "sparkle", title: "Start a fresh save from scratch", line: "No save yet? Make a brand-new one and fill it up." },
];
function showChooser(box, inModal) {
  const E = forgeEnv();
  box.innerHTML = "";
  const recent = ((S.boot && S.boot.settings && S.boot.settings.recent) || []).slice(0, 5);
  box.append(h("div", { class: "hero" },
    inModal ? null : h("img", { src: STATIC + "crystal-256.png" + ASSET_V, srcset: STATIC + "crystal-300.png" + ASSET_V + " 2x", class: "big-logo", alt: "" }),
    inModal ? null : h("h1", {}, "Exvius Save Forge"),
    inModal ? null : h("p", { class: "lead" }, "Add units, gear and lapis to your Exvius Offline game. Just pick from pictures. No coding, no hex editing."),
    h("h2", { class: "ask" }, "What do you want to do?"),
    h("div", { class: "choices" }, GUIDE_CARDS.map(c => h("button", { class: "choice-card c-" + c.id, onclick: () => showGuide(box, c.id, inModal) },
      h("span", { class: "cc-ic", html: icon(c.icon) }),
      h("span", { class: "cc-txt" }, h("b", {}, c.title), h("span", {}, c.line)),
      h("span", { class: "cc-go" }, "›")))),
    inModal ? null : h("div", { class: "quick-open" }, "Done this before? ", h("button", { class: "linkbtn", onclick: openFile }, "Open a save file"), " and skip the guide."),
    !inModal && recent.length ? h("div", { class: "recent" }, h("div", { class: "nav-h" }, "Recent"), recent.map(p => h("div", { class: "ri", onclick: () => openPath(p) }, iconEl("folder"), h("b", {}, p.split(/[\\/]/).pop()), h("span", {}, p)))) : null,
    inModal ? null : h("p", { class: "safe-note" }, iconEl("check"), E.web ? "Safe: your original file is never changed. Each save is checked before you get the new file, and nothing leaves your device." : "Safe: every save is checked before it's written, and a backup is made first."),
    !inModal && E.web && !E.apk ? h("p", { class: "quick-open" }, "Want it as an app? ", h("a", { href: "downloads.html" }, "Download for Android or Windows"), ".") : null,
    !inModal ? creditsBlock() : null,
    !inModal && !E.phone ? h("div", { class: "drop", id: "drop" }, "Tip: you can also drag your save file (the .zip from the game, or Revival Desktop's campaign.json) onto this window.") : null));
}
function guideSteps(kind, plat) {
  const E = forgeEnv(), T = E.tap;
  const EXPORT = ["Make a copy of your game save", "Open Exvius Offline on your phone and go to Manage saves › Export save. The game makes a save file (a .zip) in your phone's Download › Exvius Saves folder. Keep that file: it's your backup."];
  const ADD = ["Add what you want", "Pick a tab at the top (Units, Equipment, Materia…), " + E.tapl + " the empty + slot and choose from the pictures. Lapis and gil are on the Profile & Lapis tab. Made a mistake? Undo fixes it."];
  const IMPORT = ["Load it in the game", "In Exvius Offline go to Manage saves › Import save and pick the new file. Tip: import into a new profile slot so your other saves stay safe."];
  if (kind === "edit" && plat === "android") {
    const open = E.phone ? ["Open it here", T + " Open my save below. The file picker " + (E.apk ? "starts in Download › Exvius Saves" : "opens") + ". Pick the newest .zip" + (E.apk ? "." : " in Download › Exvius Saves.")]
      : ["Get the file onto this PC", "Plug the phone in with a USB cable. On the phone, tap the USB notification and choose File transfer. On the PC open File Explorer › your phone › Internal storage › Download › Exvius Saves and copy the newest .zip to your Desktop. Then click Open my save below and pick it." + (E.exe ? " (Using ADB already? The Phone button can do this for you.)" : "")];
    const save = E.apk ? ["Save the new file", "Tap Save (the gold button at the top). The Forge checks the file, then asks where to put it: choose Download › Exvius Saves. It's saved as a new file, so your original isn't touched."]
      : E.phone ? ["Save the new file", "Tap Save (the gold button at the top). The Forge checks the file and downloads it. In your Files app, move it from Download into Download › Exvius Saves."]
      : E.web ? ["Save the new file", "Click Save (the gold button at the top). The checked file downloads to your PC. Copy it back into the phone's Download › Exvius Saves folder."]
      : ["Save the new file", "Click Save (or Save As to keep your original). The Forge checks the file and backs up the old one first. Copy the new .zip back into the phone's Download › Exvius Saves folder."];
    return [EXPORT, open, ADD, save, IMPORT];
  }
  if (kind === "edit") {
    const open = E.phone ? ["Open it on the PC", "Revival Desktop is a Windows game, so use Save Forge on that PC: the Windows app, or exvius-save-forge.pages.dev in a browser. Then click Open my save and pick save\\state\\campaign.json."]
      : ["Open it here", "Click Open my save below and pick save\\state\\campaign.json."];
    const save = E.web ? ["Save it", T + " Save (the gold button at the top). A checked campaign.json downloads. Put it into save › state, replacing the old one."]
      : ["Save it", "Click Save (the gold button at the top). The Forge checks the file, backs up the old one, then writes campaign.json in place."];
    return [
      ["Close the game", "Close Exvius Revival Desktop completely. (It's the Windows version of Exvius Offline, and it uses the same kind of save.)"],
      ["Find your save", "Open the folder you play from (the one with Exvius Revival Desktop.exe). Your save is the file save › state › campaign.json. Copy the whole save folder somewhere safe first: that's your backup."],
      open, ADD, save, ["Play", "Start Exvius Revival Desktop again. Your new stuff is waiting."]];
  }
  if (kind === "equip") return [
    ["Download your old box", "Open the FFBE Equip recovery page (button below), follow its steps and download the .zip it gives you. Inside are files called units_GL.json, itemInventory_GL.json and espers_GL.json. You don't need to open them."],
    ["Open your game save first (best)", "Export your Exvius Offline save (Manage saves › Export save) and open it here. Your old box then gets added on top of your story progress."],
    ["Bring the box in", T + " Import old box and pick the .zip from step 1. Choose whether units come in at max level, then confirm. No game save? It can build a fresh save around your box instead (experimental)."],
    ["Save and load it", T + " Save, then load the new file in the game: Manage saves › Import save on Android, or replace save\\state\\campaign.json for Revival Desktop."]];
  return [
    ["Create it", T + " Create a blank save below. You get a starter profile with an empty box."],
    ["Fill it up", "Add units, gear, materia and lapis from the tabs at the top."],
    ["Save it", T + " Save (the gold button at the top) to get the file."],
    ["Load it in the game", "Android: put the file in Download › Exvius Saves, then Manage saves › Import save. Revival Desktop: save it as campaign.json and put it in save › state."]];
}
function showGuide(box, kind, inModal, plat) {
  const E = forgeEnv();
  plat = plat || (E.phone ? "android" : (pref("plat", "android")));
  box.innerHTML = "";
  const done = fn => () => { const m = box.closest(".modal"); if (m && m.close) m.close(); fn(); };
  const card = GUIDE_CARDS.find(c => c.id === kind);
  const intro = {
    edit: "Takes about two minutes. Your original save stays safe.",
    equip: "What's FFBE Equip? A fan website lots of FFBE Global players used to keep track of their units, gear and espers. If you ever synced your account there, a copy of your old box still exists, and you can download it and bring it back here.",
    fresh: "No save yet? This makes a brand-new one with a starter profile you can fill up. It's experimental: if you can export a real save from the game, editing that is safer.",
  }[kind];
  const platRow = kind === "edit" ? h("div", { class: "plat" }, h("span", {}, "Where do you play?"),
    [["android", "Exvius Offline on Android"], ["windows", "Revival Desktop on Windows"]].map(([v, l]) => h("button", { class: "chip" + (plat === v ? " on" : ""), onclick: () => { setPref("plat", v); showGuide(box, kind, inModal, v); } }, l))) : null;
  const actions = {
    edit: [h("button", { class: "btn gold big", onclick: done(openFile) }, iconEl("open"), "Open my save")].concat(E.exe && plat === "android" && !E.phone ? [h("button", { class: "btn big", onclick: done(openPhone) }, iconEl("phone"), "Phone (ADB)")] : []),
    equip: [h("button", { class: "btn gold big", onclick: done(() => { S.thenEquip = true; openFile(); }) }, iconEl("open"), "Open my game save first"),
      h("button", { class: "btn crystal big", onclick: done(() => openEquip()) }, iconEl("import"), "Import old box now"),
      h("a", { class: "btn big", href: "https://sailorsben.github.io/ffbe-equip-recovery/", target: "_blank", rel: "noopener" }, "FFBE Equip recovery page ↗")],
    fresh: [h("button", { class: "btn gold big", onclick: done(newSave) }, iconEl("sparkle"), "Create a blank save")],
  }[kind];
  box.append(h("div", { class: "hero guide" },
    h("button", { class: "linkbtn back", onclick: () => showChooser(box, inModal) }, "‹ Back to choices"),
    h("h2", { class: "ask" }, card.title),
    h("p", { class: "lead" }, intro),
    platRow,
    h("ol", { class: "gsteps" }, guideSteps(kind, plat).map((s, i) => h("li", { class: "gstep" }, h("span", { class: "gn" }, String(i + 1)), h("div", {}, h("b", {}, s[0]), h("p", {}, s[1]))))),
    h("div", { class: "cta" }, actions)));
  const sc = box.closest(".welcome") || box.closest(".mb"); if (sc) sc.scrollTop = 0;
}
function openHelp() {
  const open = S.info && S.info.open;
  const box = h("div", {});
  const body = h("div", { class: "mb help-body" },
    h("div", { class: "quick" },
      open ? h("button", { class: "btn gold", onclick: () => { m.close(); startTour(true); } }, iconEl("sparkle"), "Replay the quick tour") : null,
      updateKind() !== "web" ? h("button", { class: "btn", onclick: () => checkUpdate(true) }, iconEl("import"), "Check for updates") : h("a", { class: "btn", href: "downloads.html", target: "_blank" }, iconEl("import"), "Get the app (Android / Windows)")),
    box,
    h("h3", { class: "gl-h" }, "Words you'll see"),
    h("dl", { class: "gloss" },
      h("dt", {}, "Save file / export (.zip)"), h("dd", {}, "The file Exvius Offline makes with Manage saves › Export save, in your phone's Download › Exvius Saves folder."),
      h("dt", {}, "campaign.json"), h("dd", {}, "The save file Exvius Revival Desktop (the Windows version) keeps in its save › state folder."),
      h("dt", {}, "FFBE Equip"), h("dd", {}, "A fan website that kept copies of players' FFBE Global boxes. Its export lets you bring your old collection back."),
      h("dt", {}, "Copies to add"), h("dd", {}, "In a picker: how many of the thing you tap get added at once."),
      h("dt", {}, "The crystal (Check)"), h("dd", {}, "Top right. Green means the save passed its checks and is safe to load. Tap it to see details."),
      h("dt", {}, "Lapis"), h("dd", {}, "The game's premium currency. Set it on the Profile & Lapis tab."),
      h("dt", {}, "LB / EX / TMR / pots"), h("dd", {}, "Limit Burst level, EX level, Trust Master Reward progress, and stat boosts from pots."),
      h("dt", {}, "NV / NV-A"), h("dd", {}, "Neo Vision and Neo Vision Awakened: a unit's highest forms.")),
    creditsBlock());
  const m = modal("Help", body, null, "");
  showChooser(box, true);
}


/* ------------------------------------------------------------------ updates (APK + Windows app) */
const SITE = "https://exvius-save-forge.pages.dev/";
function cmpVer(a, b) { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; }
function updateKind() { if (!window.FORGE) return ""; if (FORGE.apk) return "apk"; if (!FORGE.web) return "exe"; return "web"; }
async function checkUpdate(manual) {
  const kind = updateKind();
  if (kind === "web") { if (manual) toast("The web version updates itself. Reload the page to get the newest one.", "ok"); return; }
  if (!manual && Date.now() - pref("updLast", 0) < 864e5) return;
  let v;
  try { const r = await fetch(SITE + "version.json?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error(r.status); v = await r.json(); }
  catch (e) { if (manual) toast("Couldn't reach the update server. Check your internet and try again.", "warn"); return; }
  setPref("updLast", Date.now());
  const cur = S.boot && S.boot.version;
  const newer = kind === "apk" ? Number(v.versionCode) > Number(window.ForgeAndroid.versionCode ? ForgeAndroid.versionCode() : 0) : cmpVer(v.version, cur) > 0;
  if (!newer) { if (manual) toast("You have the newest version (" + cur + ").", "ok"); return; }
  showUpdate(v, kind);
}
function showUpdate(v, kind) {
  const prog = h("div", { class: "small upd-prog" });
  const body = h("div", { class: "mb" },
    h("p", {}, "Version ", h("b", {}, v.version), " is ready. You have " + ((S.boot && S.boot.version) || "an older version") + "."),
    v.notes && v.notes.length ? h("div", {}, h("h3", { class: "gl-h" }, "What's new"), h("ul", { class: "upd-notes" }, v.notes.map(n => h("li", {}, n)))) : null,
    kind === "apk" ? h("p", { class: "small" }, "Your saves are not touched. The update installs over this app, so nothing is lost.") : h("p", { class: "small" }, "Download the new zip, close this app, and replace your old ExviusSaveForge.exe with the new one."),
    prog);
  const go = h("button", { class: "btn gold", onclick: () => kind === "apk" ? apkUpdate(v, prog, go) : (window.open(v.zip || SITE + "downloads.html", "_blank"), m.close()) }, iconEl("import"), kind === "apk" ? "Update" : "Download update");
  const m = modal("Update available", body, h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "Later"), go), "small");
}
function apkUpdate(v, prog, btn) {
  const A = window.ForgeAndroid;
  if (A.canInstall && !A.canInstall()) {
    const m2 = modal("One quick setting (only once)", h("div", { class: "mb" },
      h("p", {}, "Android asks before an app may install updates. Here's how to allow Save Forge:"),
      h("ol", { class: "gsteps" }, [["Tap Open settings below", "Android opens a page called Install unknown apps."], ["Turn on \"Allow from this source\"", "Flip the switch next to it."], ["Come back", "Press Back to return here, then tap Update again."]].map((s, i) => h("li", { class: "gstep" }, h("span", { class: "gn" }, String(i + 1)), h("div", {}, h("b", {}, s[0]), h("p", {}, s[1])))))),
      h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m2.close() }, "Not now"), h("button", { class: "btn gold", onclick: () => { m2.close(); A.openInstallSettings(); } }, "Open settings")), "small");
    return;
  }
  btn.disabled = true;
  prog.textContent = "Downloading the update…";
  window.forgeUpdateProgress = (pct, msg) => { prog.textContent = msg || ("Downloading… " + pct + "%"); if (pct < 0) btn.disabled = false; };
  A.installUpdate(v.apk, v.sha256 || "");
}

/* ---- first-run tour */
const TOUR = [
  { sel: "#side", t: "Your save, sorted into tabs", p: "Units, Equipment, Materia, Vision Cards, Espers, Items, and Profile & Lapis. {Tap} one to see what's inside. On a phone, swipe the tabs sideways for more." },
  { sel: ".add-row", t: "Add things with the + slot", p: "{Tap} the empty + slot to open the picture picker. Search by name or use the filters to find what you want." },
  { sel: ".add-row", t: "Copies to add", p: "In the picker, set Copies to add (1 to 10) before you {tapl} a picture. Keep picker open is on, so you can add several in a row. Units come in at max level unless you switch that off." },
  { sel: '[data-act="save"]', t: "Save when you're done", p: "{Tap} Save. The Forge checks the file so a broken save is never written, then you load the new file in the game. {Tap} Help (?) any time for the guides or this tour." },
];
function startTour(force) {
  if (!force && pref("tourDone", false)) return;
  if (!(S.info && S.info.open)) return;
  if (S.tab !== "units") { switchTab("units").then(() => startTour(true)); return; }
  const E = forgeEnv();
  let i = 0;
  const block = h("div", { class: "tour-block" });
  const ring = h("div", { class: "tour-ring" });
  const card = h("div", { class: "tour-card", role: "dialog" });
  document.body.append(block, ring, card);
  const end = () => { setPref("tourDone", true); block.remove(); ring.remove(); card.remove(); removeEventListener("resize", place); };
  function place() {
    const st = TOUR[i];
    const el = $(st.sel);
    const W = innerWidth, H = innerHeight;
    let r = el ? el.getBoundingClientRect() : { left: W / 2, top: H / 2, width: 0, height: 0, right: W / 2, bottom: H / 2 };
    if (el && st.sel === "#side" && r.height > H * .6) r = { left: r.left, top: r.top + 40, width: r.width, height: Math.min(r.height - 40, 360), right: r.right, bottom: r.top + 40 + Math.min(r.height - 40, 360) };
    const pad = 6;
    Object.assign(ring.style, { left: (r.left - pad) + "px", top: (r.top - pad) + "px", width: (r.width + pad * 2) + "px", height: (r.height + pad * 2) + "px" });
    const cw = Math.min(340, W - 24), ch = card.offsetHeight || 200;
    let x, y;
    if (r.bottom + 14 + ch < H) { y = r.bottom + 14; x = r.left + r.width / 2 - cw / 2; }
    else if (r.top - 14 - ch > 0) { y = r.top - 14 - ch; x = r.left + r.width / 2 - cw / 2; }
    else if (r.right + 14 + cw < W) { x = r.right + 14; y = Math.min(r.top, H - ch - 12); }
    else { x = (W - cw) / 2; y = H - ch - 12; }
    x = Math.max(12, Math.min(x, W - cw - 12)); y = Math.max(12, y);
    Object.assign(card.style, { left: x + "px", top: y + "px", width: cw + "px" });
  }
  function draw() {
    const st = TOUR[i];
    const txt = st.p.replace(/\{Tap\}/g, E.tap).replace(/\{tapl\}/g, E.tapl);
    card.innerHTML = "";
    card.append(h("div", { class: "tour-k" }, "Quick tour · " + (i + 1) + " of " + TOUR.length), h("h3", {}, st.t), h("p", {}, txt),
      h("div", { class: "tour-dots" }, TOUR.map((_, j) => h("i", { class: j === i ? "on" : "" }))),
      h("div", { class: "tour-btns" },
        h("button", { class: "btn sm", onclick: end }, "Skip tour"), h("span", { class: "grow" }),
        i ? h("button", { class: "btn sm", onclick: () => { i--; draw(); } }, "Back") : null,
        h("button", { class: "btn sm gold", onclick: () => { if (i < TOUR.length - 1) { i++; draw(); } else end(); } }, i < TOUR.length - 1 ? "Next" : "Got it")));
    const el = $(st.sel); if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    place(); requestAnimationFrame(place);
  }
  addEventListener("resize", place);
  draw();
}
const EMPTY_NOTE = {
  units: "No units in this save yet. Tap the + slot above, pick a unit from the pictures, and it's added (at max level unless you switch that off).",
  equipment: "No equipment yet. Tap the + slot above to browse weapons and armor. Sort by ATK, MAG and so on to find the strongest.",
  materia: "No materia yet. Tap the + slot above to add abilities your units can equip.",
  item: "No items yet. Tap the + slot above to add potions, awakening materials, crystals and more.",
  important: "No tickets or keys yet. Tap the + slot above to add summon tickets and event keys.",
  vision_cards: "No vision cards yet. Tap the + slot above to pick cards from the pictures.",
  espers: "No espers yet. Tap the + slot above to add summons like Ifrit or Shiva.",
};

/* ------------------------------------------------------------------ modals */
function modal(title, body, footer, size) {
  const root = $("#modalRoot");
  const m = h("div", { class: "modal " + (size || "") }, h("div", { class: "mh" }, h("h2", {}, title), h("button", { class: "xbtn x", onclick: () => close(), html: icon("x") })), body, footer || null);
  const bd = h("div", { class: "backdrop", onmousedown: e => { if (e.target === bd) close(); } }, m);
  root.append(bd);
  function close() { bd.remove(); if (m.onclose) m.onclose(); }
  m.close = close;
  return m;
}
function confirmBox(title, text, okLabel, danger) {
  return new Promise(res => {
    const m = modal(title, h("div", { class: "mb" }, h("p", {}, text)), h("div", { class: "mf" }, h("span", { class: "grow" }),
      h("button", { class: "btn", onclick: () => { m.close(); res(false); } }, "Cancel"),
      h("button", { class: "btn " + (danger ? "danger" : "gold"), onclick: () => { m.close(); res(true); } }, okLabel || "OK")), "small");
    m.onclose = () => res(false);
  });
}
async function confirmRemove(what, fn) { if (await confirmBox("Remove?", "Remove " + what + " from this save? (You can undo.)", "Remove", true)) fn(); }
function closeTopModal() { const b = $$("#modalRoot .backdrop").pop(); if (b) { const m = $(".modal", b); m.close ? m.close() : b.remove(); return true; } return false; }

/* ---- picker */
function pickerSource(kind) {
  if (kind === "units") return CAT.units;
  if (kind === "item") return CAT.items;
  return CAT[kind];
}
function ownedMap(kind) {
  const m = new Map();
  for (const r of (S.pickOwned && S.pickOwned[kind]) || []) m.set(r.mid || r.id, (m.get(r.mid || r.id) || 0) + (r.count || 1));
  return m;
}
async function openPicker(kind, ctx) {
  S.pickOwned = S.pickOwned || {};
  try { const r = await api("/api/view", { tab: kind }); S.pickOwned[kind] = r.view.rows; } catch (e) { /* fine */ }
  const owned = ownedMap(kind);
  const fam = {};
  if (kind === "units") { try { const r = await api("/api/view", { tab: "units" }); Object.assign(fam, r.view.owned_families || {}); S.pickRecent = r.view.recent || []; } catch (e) { /* fine */ } }
  const ownCount = x => kind === "units" ? (fam[x.line] || 0) : (owned.get(x.id) || 0);
  const st = { q: "", f: "all", r: "all", t: "all", src: (ctx && ctx.src) || "all", special: false, unnamed: false, sort: "name", dir: -1, own: "all", n: 150 };
  if (kind === "units" && ctx.mid) { const u = IDX.units.get(ctx.mid); if (u) st.q = u.n; }
  const title = { units: "Choose a unit", equipment: "Choose equipment", materia: "Choose materia", item: "Choose an item", important: "Choose a ticket or key", vision_cards: "Choose a vision card", espers: "Choose an esper" }[kind] + (ctx.mode === "replace" ? " to swap in" : "");
  const grid = h("div", { class: "grid" });
  const filters = h("div", { class: "pick-filters" });
  const q = h("input", { placeholder: "Search by name or id…", value: st.q });
  const opts = { amount: 1, keep: pref("keepOpen", true), level: true, lb: true, pots: true, tmr: false, stmr: false, ex: 0 };
  const copyKind = kind === "units" || kind === "vision_cards";
  const amtMax = copyKind ? 10 : kind === "equipment" || kind === "materia" ? 999 : 9999;
  const amt = stepper(1, 1, amtMax, v => { opts.amount = v; });
  const amtLabel = copyKind
    ? h("span", { class: "small has-tip", title: kind === "units" ? "How many copies of this unit to add to your box (extra copies are for merging/awakening). 1 to 10." : "How many copies of this card to add (extras are for fusing). 1 to 10." }, "Copies to add ⓘ")
    : h("span", { class: "small has-tip", title: "How many to add to your bag in one click (the game's stack limit still applies)." }, "Quantity to add ⓘ");
  const tog = (key, label, title) => { const t = h("div", { class: "toggle" + (opts[key] ? " on" : ""), title, onclick: () => { opts[key] = !opts[key]; t.classList.toggle("on", opts[key]); if (key === "keep") setPref("keepOpen", opts.keep); } }, h("span", { class: "sw" }), label); return t; };
  const footer = h("div", { class: "mf" });
  if (ctx.mode === "add" && kind !== "espers") footer.append(amtLabel, amt);
  if (ctx.mode === "add" && kind === "units") footer.append(tog("level", "Max level"), tog("lb", "Max LB"), tog("pots", "Max pots"), tog("tmr", "TMR 100%", "Also adds the TMR to your items"), tog("stmr", "STMR 100%", "7★/NV only. Also adds the STMR"));
  if (ctx.mode === "add") footer.append(tog("keep", "Keep picker open", "On: the picker stays open so you can add several things in a row. Your choice is remembered."));
  footer.append(h("span", { class: "grow" }), h("span", { class: "small", id: "pickCount" }, ""));
  const strip = h("div", { class: "just-added" });
  const gridWrap = h("div", { class: "pick-grid-wrap" }, grid);
  const m = modal(title, h("div", { style: { display: "contents" } }, filters, strip, gridWrap), footer);
  m.classList.add("picker");
  m.style.height = "88vh";
  // phone widths (360-540px): the search box and one compact row stay visible; every other filter lives in a panel behind a "Filters" button
  const phoneMQ = window.matchMedia("(max-width: 540px)");
  let filtersOpen = false;
  const activeCount = () => (st.f !== "all" ? 1 : 0) + (st.r !== "all" ? 1 : 0) + (st.t !== "all" ? 1 : 0) + (st.src !== "all" ? 1 : 0) + (st.own !== "all" ? 1 : 0) + (st.special ? 1 : 0) + (st.unnamed ? 1 : 0);
  function resetFilters() { st.f = "all"; st.r = "all"; st.t = "all"; st.src = (ctx && ctx.src) || "all"; st.own = "all"; st.special = false; st.unnamed = false; st.n = 150; drawFilters(); draw(); }
  if (phoneMQ.addEventListener) phoneMQ.addEventListener("change", () => { if (filters.isConnected) drawFilters(); });
  function chips(label, list, key, cls) { return h("div", { class: "fl" }, h("span", {}, label), chipRow(list, st[key], v => { st[key] = v; st.n = 150; drawFilters(); draw(); }, cls)); }
  function drawFilters() {
    filters.innerHTML = "";
    const sbox = h("div", { class: "search", style: { flex: "1" } }, h("span", { html: icon("search") }), q);
    q.style.width = "100%";
    const sort = h("select", { class: "sel", onchange: e => { st.sort = e.target.value; draw(); } }, (kind === "equipment" ? [["name", "Name"], ["rarity", "Rarity"], ["s0", "HP"], ["s1", "MP"], ["s2", "ATK"], ["s3", "DEF"], ["s4", "MAG"], ["s5", "SPR"], ["new", "Newest first"], ["owned", "Owned first"]] : [["name", "Name A→Z"], ["rarity", "Rarity ↓"], ["new", "Newest first"], ["owned", "Owned first"]]).map(([v, l]) => h("option", { value: v, selected: st.sort === v }, l)));
    const dirBtn = kind === "equipment" ? h("button", { class: "btn", id: "pickDir", title: "Flip ascending / descending", onclick: e => { st.dir = -st.dir; e.currentTarget.textContent = st.dir < 0 ? "↓ High first" : "↑ Low first"; draw(); } }, st.dir < 0 ? "↓ High first" : "↑ Low first") : null;
    const tg = (key, label) => { const t = h("div", { class: "toggle" + (st[key] ? " on" : ""), onclick: () => { st[key] = !st[key]; t.classList.toggle("on", st[key]); st.n = 150; if (phoneMQ.matches) drawFilters(); draw(); } }, h("span", { class: "sw" }), label); return t; };
    const phone = phoneMQ.matches;
    filters.classList.toggle("phone-pick", phone);
    const more = h("div", { class: "pick-more" + (filtersOpen ? " open" : "") });
    if (phone) {
      const n = activeCount();
      const fbtn = h("button", { class: "btn filters-btn" + (filtersOpen ? " open" : "") + (n ? " has" : ""), "aria-expanded": filtersOpen ? "true" : "false", onclick: () => { filtersOpen = !filtersOpen; drawFilters(); } },
        h("span", { class: "fb-ic", "aria-hidden": "true" }, "☰"), "Filters", n ? h("span", { class: "fb-badge" }, String(n)) : null, h("span", { class: "fb-caret", "aria-hidden": "true" }, filtersOpen ? "▴" : "▾"));
      const reset = n ? h("button", { class: "reset-link", onclick: resetFilters }, "Reset") : null;
      filters.append(h("div", { class: "fl search-row" }, sbox));
      filters.append(h("div", { class: "fl compact-row" }, sort, dirBtn, fbtn, h("span", { class: "grow" }), reset));
      more.append(h("div", { class: "fl" }, kind === "units" ? tg("special", "Special units") : null, tg("unnamed", "Show unnamed")));
      filters.append(more);
    } else {
      filters.append(h("div", { class: "fl" }, sbox, sort, dirBtn, kind === "units" ? tg("special", "Special units") : null, tg("unnamed", "Show unnamed")));
    }
    const host = phone ? more : filters;
    const srcRow = pickerSource(kind).some(x => x.src) ? chips("Source", [["all", "All"], ["gl", "Global"], ["jp", "JP"], ["cm", "Community"]], "src") : h("div", { class: "fl" });
    const ownRow = chips("Owned", [["all", "All"], ["not", "Not owned yet"], ["owned", "Owned"]], "own");
    ownRow.id = "ownFilter";
    host.append(h("div", { class: "fl-pair" }, srcRow, ownRow));
    if (kind === "units") {
      host.append(chips("Form", [["all", "All"], ["base", "Base"], ["7", "7★"], ["nv", "NV"], ["nva", "NV-A"]], "f"));
      host.append(chips("Rarity", [["all", "All"], ["3", "3★"], ["4", "4★"], ["5", "5★"], ["6", "6★"], ["7", "7★"]], "r", "c"));
    } else if (kind === "equipment") {
      host.append(chips("Slot", [["all", "All"], ...Object.entries(SLOT_LABEL)], "f"));
      const types = [...new Set(CAT.equipment.filter(x => st.f === "all" || String(x.s) === st.f).map(x => x.t))].sort();
      host.append(chips("Type", [["all", "All"], ...types.map(t => [t, EQUIP_TYPE_LABEL[t] || t])], "t", "c"));
      host.append(chips("Rarity", [["all", "All"], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(r => [String(r), "★" + r])], "r"));
    } else if (kind === "materia") {
      host.append(chips("Rarity", [["all", "All"], ["1", "★1"], ["2", "★2"], ["3", "★3"], ["4", "★4"]], "r"));
    } else if (kind === "item") {
      host.append(chips("Kind", [["all", "All"], ["consumable", "Consumables"], ["material", "Materials"], ["awakening", "Awakening"], ["magicite", "Magicite"], ["other", "Other"]], "f"));
    } else if (kind === "important") {
      host.append(chips("Kind", [["all", "All"], ["ticket", "Tickets"], ["key", "Keys & other"]], "f"));
    } else if (kind === "vision_cards") {
      host.append(chips("Rarity", [["all", "All"], ["1", "★1"], ["2", "★2"], ["3", "★3"], ["4", "★4"], ["5", "★5"]], "r"));
    }
  }
  function list() {
    const qq = st.q.trim().toLowerCase();
    let L = pickerSource(kind).filter(x => {
      if (!st.unnamed && !x.n) return false;
      if (qq && !((x.n || "").toLowerCase().includes(qq) || x.id.includes(qq))) return false;
      if (st.src !== "all" && x.src !== st.src) return false;
      if (x.dup) return false;
      if (st.own === "not" && ownCount(x) > 0) return false;
      if (st.own === "owned" && !ownCount(x)) return false;
      if (kind === "units") {
        if (!st.special && x.sp) return false;
        if (st.f !== "all" && x.f !== st.f) return false;
        if (st.r !== "all" && String(x.r) !== st.r) return false;
      } else if (kind === "equipment") {
        if (st.f !== "all" && String(x.s) !== st.f) return false;
        if (st.t !== "all" && x.t !== st.t) return false;
        if (st.r !== "all" && String(x.r) !== st.r) return false;
      } else if (kind === "materia" || kind === "vision_cards") {
        if (st.r !== "all" && String(x.r) !== st.r) return false;
      } else if (kind === "item" || kind === "important") {
        if (st.f !== "all" && x.c !== st.f) return false;
      }
      return true;
    });
    const nm = (a, b) => (a.n || "~").localeCompare(b.n || "~") || (a.id < b.id ? -1 : 1);
    if (kind === "equipment" && (st.sort[0] === "s" || st.sort === "rarity")) return sortEquip(L, st.sort, st.dir);
    if (st.sort === "name") L.sort(nm);
    if (st.sort === "rarity") L.sort((a, b) => ((b.r || 0) - (a.r || 0)) || nm(a, b));
    if (st.sort === "new") L.sort((a, b) => Number(b.id) - Number(a.id));
    if (st.sort === "owned") L.sort((a, b) => (ownCount(b) - ownCount(a)) || nm(a, b));
    return L;
  }
  function card(x) {
    const isNV = x.f === "nv" || x.f === "nva";
    const slotCls = isNV ? "nv" : (x.r >= 7 ? "r7" : "");
    const badge = kind === "units" ? h("span", { class: "badge" + (isNV ? " nvb" : "") }, unitFormLabel(x)) : null;
    const s = h("div", { class: "slot " + slotCls }, h("div", { class: "in" }, artImg(kind, x.id)));
    if (badge) s.append(badge);
    const own = ownCount(x);
    const sub = kind === "units" ? (isNV ? "NV" : stars(x.r)) : kind === "equipment" ? (EQUIP_TYPE_LABEL[x.t] || "") + (x.r ? " · ★" + x.r : "") : x.r ? stars(x.r) : (x.c || "");
    const c = h("div", { class: "card", "data-id": x.id, onclick: () => choose(x, c) },
      own ? h("span", { class: "owned", title: kind === "units" ? "You own this character (any rarity or NV form counts)" : "You own this" }, "Owned ×" + fmt(own)) : null,
      kind === "units" ? infoBtn(x.id) : null,
      s, h("div", { class: "cn" }, x.n || "(no name) " + x.id, x.dl ? h("span", { class: "look" }, " " + x.dl) : null),
      kind === "equipment" ? h("div", { class: "eqstats" }, equipStatText(x) || "no stats") : null, h("div", { class: "cs" }, sub, x.src && x.src !== "gl" ? " " : "", x.src && x.src !== "gl" ? h("span", { class: "card-src " + x.src, title: SRC_TIP[x.src] }, SRC_LABEL[x.src]) : null, x.alt ? " " : "", standinTag(x)));
    if (kind === "units") hoverTip(c, () => unitTip(x));
    if (kind === "equipment") hoverTip(c, () => equipTip(x));
    return c;
  }
  function drawStrip() {
    strip.innerHTML = "";
    const rec = kind === "units" ? (S.pickRecent || []).map(id => IDX.units.get(id)).filter(Boolean) : [];
    if (!rec.length) { strip.style.display = "none"; return; }
    strip.style.display = "";
    strip.append(h("div", { class: "ja-h" }, "Just added"), h("div", { class: "ja-row" }, rec.slice(0, 12).map(card)));
  }
  let gio = null;
  function updateGridFades() {
    const w = gridWrap;
    w.classList.toggle("fade-top", grid.scrollTop > 4);
    w.classList.toggle("fade-bottom", grid.scrollTop + grid.clientHeight < grid.scrollHeight - 4);
  }
  grid.addEventListener("scroll", updateGridFades, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(() => updateGridFades()).observe(grid);
  function draw() {
    const L = list();
    grid.innerHTML = "";
    const n = Math.min(L.length, st.n);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) frag.append(card(L[i]));
    grid.append(frag);
    const pc = $("#pickCount", footer); pc.textContent = fmt(L.length) + " found";
    pc.classList.toggle("narrowed", activeCount() > 0 || !!st.q.trim());
    if (!L.length) grid.append(h("div", { class: "empty-note", style: { gridColumn: "1/-1" } }, "Nothing matches. Try another filter" + (st.unnamed ? "." : " or turn on Show unnamed.")));
    if (L.length > n) {
      const more = h("div", { class: "more", style: { gridColumn: "1/-1" } }, "Loading more…");
      grid.append(more);
      if (gio) gio.disconnect();
      gio = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { const top = grid.scrollTop; st.n += 150; draw(); grid.scrollTop = top; } }, { root: grid, rootMargin: "300px" });
      gio.observe(more);
    }
    updateGridFades();
  }
  let qt = null;
  q.addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => { st.q = q.value; st.n = 150; draw(); }, 120); });
  async function choose(x, el) {
    let res;
    if (ctx.mode === "replace") {
      if (kind === "units") res = await op("unit_edit", { key: ctx.key, field: "unit", value: x.id }, "Swapped to " + x.n);
      else if (kind === "vision_cards") res = await op("vc_edit", { key: ctx.key, field: "card", value: x.id }, "Swapped to " + x.n);
      else res = await op("bag_replace", { kind, old: ctx.id, new: x.id }, "Swapped to " + x.n);
      if (res) { m.close(); toast("Swapped in " + (x.n || x.id), "ok"); }
      return;
    }
    if (kind === "units") res = await op("add_units", { mid: x.id, count: opts.amount, level: opts.level ? "max" : 1, lb: opts.lb ? "max" : 1, pots: opts.pots, tmr: opts.tmr && !!x.tmr, stmr: opts.stmr && !!x.stmr }, "Added " + x.n);
    else if (kind === "vision_cards") res = await op("vc_add", { id: x.id, count: opts.amount, level: "max" }, "Added " + x.n);
    else if (kind === "espers") res = await op("esper_add", { id: x.id }, "Added " + x.n);
    else res = await op("bag_add", { kind, id: x.id, count: opts.amount }, "Added " + x.n);
    if (res) {
      owned.set(x.id, (owned.get(x.id) || 0) + (kind === "espers" ? 1 : opts.amount));
      if (kind === "units") { fam[x.line] = (fam[x.line] || 0) + opts.amount; S.pickRecent = [x.id, ...(S.pickRecent || []).filter(i => i !== x.id)]; drawStrip(); }
      toast("Added " + (kind === "espers" ? "" : opts.amount + " × ") + (x.n || x.id), "ok");
      if (opts.keep) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); const b = $(".owned", el); if (b) b.textContent = "Owned ×" + fmt(ownCount(x)); else el.prepend(h("span", { class: "owned" }, "Owned ×" + fmt(ownCount(x)))); }
      else m.close();
    }
  }
  drawFilters(); drawStrip(); draw();
  setTimeout(() => q.focus(), 50);
}


/* ---- source tags */
const SRC_LABEL = { gl: "Global", jp: "JP", cm: "Community" };
const SRC_TIP = { gl: "Released in FFBE Global", jp: "In the game tables but never released in Global (JP-only)", cm: "JP Season 5+ content that Exvius Offline restores (community translations)" };
function srcTag(x) { return x && x.src ? h("span", { class: "src-tag " + x.src, title: SRC_TIP[x.src] }, SRC_LABEL[x.src]) : null; }
function standinTag(x) { return x && x.alt ? h("span", { class: "standin", title: "No public icon exists for this unit yet, so a picture of " + unitName(x.alt) + " stands in." }, "≈") : null; }

/* ---- Add Random Vision */
async function openRandom() {
  const st = { rar: new Set(), src: new Set(), form: new Set(), amount: 1, level: true, lb: true, pots: true };
  let rolls = [];   // { mid, state: "keep" | "reject", n }
  let seq = 0;
  const filters = h("div", { class: "pick-filters" });
  const reveal = h("div", { class: "reveal" });
  const poolNote = h("span", { class: "small" }, "");
  const amt = h("input", { class: "num", type: "number", min: 1, max: 50, value: 1 });
  amt.addEventListener("change", () => { st.amount = Math.max(1, Math.min(50, Math.floor(Number(amt.value) || 1))); amt.value = st.amount; });
  const tog = (key, label) => { const t = h("div", { class: "toggle" + (st[key] ? " on" : ""), onclick: () => { st[key] = !st[key]; t.classList.toggle("on", st[key]); } }, h("span", { class: "sw" }), label); return t; };
  const addBtn = h("button", { class: "btn gold", onclick: () => commit() }, "Add kept units");
  const rollBtn = h("button", { class: "btn crystal roll-btn", onclick: () => roll() }, h("span", { html: icon("spark") }), "Roll");
  const footer = h("div", { class: "mf" }, h("span", { class: "small" }, "Amount"), amt, rollBtn, tog("level", "Max level"), tog("lb", "Max LB"), tog("pots", "Max pots"), h("span", { class: "grow" }), poolNote, addBtn);
  const m = modal("Add Random Vision", h("div", { style: { display: "contents" } }, filters, reveal), footer);
  m.style.height = "88vh";
  m.classList.add("random-modal");
  function multi(label, list, set, cls) {
    const row = h("div", { class: "chips" });
    const draw = () => { row.innerHTML = ""; row.append(h("button", { class: "chip " + (cls || "") + (set.size ? "" : " on"), onclick: () => { set.clear(); draw(); } }, "Any"),
      ...list.map(([v, l]) => h("button", { class: "chip " + (cls || "") + (set.has(v) ? " on" : ""), onclick: () => { set.has(v) ? set.delete(v) : set.add(v); draw(); } }, l))); };
    draw();
    return h("div", { class: "fl" }, h("span", {}, label), row);
  }
  filters.append(
    h("div", { class: "fl" }, h("div", { class: "small" }, "Rolls random units from every unit the game can load. Nothing goes into your save until you press ", h("b", {}, "Add kept units"), ".")),
    multi("Rarity", [["3", "3★"], ["4", "4★"], ["5", "5★"], ["6", "6★"], ["7", "7★"]], st.rar, "c"),
    multi("Source", [["gl", "Global"], ["jp", "JP"], ["cm", "Community"]], st.src),
    multi("Form", [["base", "Base"], ["7", "7★"], ["nv", "NV"], ["nva", "NV-A"]], st.form, "c"));
  function args(n) { return { count: n, rarity: [...st.rar], src: [...st.src], form: [...st.form] }; }
  async function fetchRolls(n) {
    const r = await api("/api/roll", args(n));
    poolNote.textContent = fmt(r.pool) + " units in the pool";
    return r.picked;
  }
  async function roll() {
    await guard(async () => {
      const picked = await fetchRolls(st.amount);
      rolls = picked.map(mid => ({ mid, state: "keep", n: ++seq }));
      draw(true);
    });
  }
  async function reroll(ix) {
    await guard(async () => { const [mid] = await fetchRolls(1); rolls[ix] = { mid, state: "keep", n: ++seq }; draw(false, ix); });
  }
  function card(r, ix, anim) {
    const u = IDX.units.get(r.mid) || { id: r.mid, n: "Unit " + r.mid, r: 0, f: "base" };
    const isNV = u.f === "nv" || u.f === "nva";
    const slot = h("div", { class: "slot " + (isNV ? "nv" : u.r >= 7 ? "r7" : "") }, h("div", { class: "in" }, artImg("units", u.id)), h("span", { class: "badge" + (isNV ? " nvb" : "") }, unitFormLabel(u)));
    const glow = isNV ? "g-nv" : u.r >= 7 ? "g-7" : u.r >= 5 ? "g-5" : "g-low";
    const c = h("div", { class: "rv " + glow + " " + r.state + (anim ? " anim" : ""), style: { animationDelay: anim ? (Math.min(ix, 20) * 90) + "ms" : "0ms" } },
      h("div", { class: "rv-burst" }), slot,
      h("div", { class: "rv-name" }, u.n || "(no name)"),
      h("div", { class: "rv-sub" }, isNV ? "NV" : stars(u.r), " ", srcTag(u), " ", standinTag(u)),
      h("div", { class: "rv-btns" },
        h("button", { class: "rb keep" + (r.state === "keep" ? " on" : ""), title: "Keep", onclick: () => { r.state = "keep"; draw(); } }, "Keep"),
        h("button", { class: "rb reject" + (r.state === "reject" ? " on" : ""), title: "Reject", onclick: () => { r.state = "reject"; draw(); } }, "Reject"),
        h("button", { class: "rb reroll", title: "Reroll this one", onclick: () => reroll(ix) }, "↻")));
    return c;
  }
  function draw(anim, one) {
    reveal.innerHTML = "";
    if (!rolls.length) {
      reveal.append(h("div", { class: "rv-empty" }, h("div", { class: "rv-crystal", html: '<img src="' + STATIC + 'crystal-256.png' + ASSET_V + '" alt="">' }), h("div", {}, "Pick filters, set an amount, and press Roll.")));
    } else {
      const kept = rolls.filter(r => r.state === "keep").length;
      reveal.append(h("div", { class: "rv-bar" }, h("b", {}, kept + " kept"), " · " + (rolls.length - kept) + " rejected",
        h("span", { class: "grow" }),
        h("button", { class: "btn sm", onclick: () => { rolls.forEach(r => r.state = "keep"); draw(); } }, "Keep all"),
        h("button", { class: "btn sm", onclick: () => { rolls.forEach(r => r.state = "reject"); draw(); } }, "Reject all"),
        h("button", { class: "btn sm", onclick: async () => { for (let i = 0; i < rolls.length; i++) if (rolls[i].state === "reject") { const [mid] = await fetchRolls(1); rolls[i] = { mid, state: "keep", n: ++seq }; } draw(); } }, "Reroll rejected")));
      const g = h("div", { class: "rv-grid" });
      rolls.forEach((r, i) => g.append(card(r, i, anim || one === i)));
      reveal.append(g);
    }
    const kept = rolls.filter(r => r.state === "keep");
    addBtn.textContent = "Add kept units" + (kept.length ? " (" + kept.length + ")" : "");
    addBtn.disabled = !kept.length;
  }
  async function commit() {
    const kept = rolls.filter(r => r.state === "keep").map(r => r.mid);
    if (!kept.length) return;
    const res = await op("add_units_many", { mids: kept, level: st.level ? "max" : 1, lb: st.lb ? "max" : 1, pots: st.pots }, "Added " + kept.length + " random unit" + (kept.length === 1 ? "" : "s"));
    if (res) { toast("Added " + kept.length + " unit" + (kept.length === 1 ? "" : "s") + " to the save", "ok"); m.close(); }
  }
  draw();
}


/* ---- Merge Up */
async function openMerge() {
  const opts = { use_bag: true, charge: false, max_level: true, material_only: true };
  const st = { show: "copies", sel: new Set(), plan: null };
  const body = h("div", { class: "merge-body" });
  const bar = h("div", { class: "pick-filters" });
  const approve = h("button", { class: "btn gold", onclick: () => commit() }, "Approve");
  const cancel = h("button", { class: "btn", onclick: () => m.close() }, "Cancel");
  const selNote = h("span", { class: "small" }, "");
  const footer = h("div", { class: "mf" },
    h("button", { class: "btn sm", onclick: () => { visible().forEach(p => p.steps.length && st.sel.add(p.line)); draw(); } }, "Select all shown"),
    h("button", { class: "btn sm", onclick: () => { st.sel.clear(); draw(); } }, "Select none"),
    h("span", { class: "grow" }), selNote, cancel, approve);
  const m = modal("Merge Up — preview", h("div", { style: { display: "contents" } }, bar, body), footer);
  m.style.height = "90vh";
  m.classList.add("merge-modal");
  const itemName = id => { const x = IDX.items.get(String(id)); return (x && x.n) || ("item " + id); };
  const tierLabel = id => { const u = IDX.units.get(id); return u ? unitFormLabel(u) : "?"; };
  const tog = (key, label, title) => { const t = h("div", { class: "toggle" + (opts[key] ? " on" : ""), title, onclick: async () => { opts[key] = !opts[key]; t.classList.toggle("on", opts[key]); await load(); } }, h("span", { class: "sw" }), label); return t; };
  function drawBar() {
    bar.innerHTML = "";
    bar.append(h("div", { class: "fl" }, h("div", { class: "small" }, "Follows the game's own awakening chain for each unit. Copies are converted into the Luminaires and Fragments a step needs, the same way the game's unit-convert screen does. Party, favourite and geared copies are never used as fodder. ", h("b", {}, "Nothing changes until you press Approve."))),
      h("div", { class: "fl" }, tog("use_bag", "Use Luminaires / Fragments in the bag"), tog("charge", "Charge gil & awakening materials", "Off: the editor skips material and gil costs"), tog("max_level", "Max level & LB after merge")),
      h("div", { class: "fl" }, h("span", {}, "Show"), chipRow([["copies", "Merges that use copies"], ["materials", "Materials-only awakenings"], ["short", "Short on copies"], ["all", "Everything"]], st.show, v => { st.show = v; drawBar(); draw(); })));
  }
  function visible() {
    const L = (st.plan && st.plan.lines) || [];
    return L.filter(p => st.show === "all" || (st.show === "copies" && p.uses_copies) || (st.show === "materials" && p.steps.length && !p.uses_copies) || (st.show === "short" && p.short && p.short.copies));
  }
  function shortText(p) {
    const s = p.short;
    if (!s) return p.max_tier ? h("span", { class: "mg-ok" }, "Top tier reached") : null;
    const nxt = tierLabel(s.to);
    if (s.copies) return h("span", { class: "mg-need" }, "Need " + s.copies + " more cop" + (s.copies === 1 ? "y" : "ies") + " for " + nxt);
    if (s.items && s.items.length) return h("span", { class: "mg-need" }, "Next (" + nxt + ") needs " + s.items.map(([i, n]) => fmt(n) + "× " + itemName(i)).join(", ") + (s.copies === null ? " (not from copies)" : ""));
    if (s.materials || s.gil) return h("span", { class: "mg-need" }, "Next (" + nxt + ") is short on " + [...(s.materials || []).map(([i, n]) => fmt(n) + "× " + itemName(i)), s.gil ? fmt(s.gil) + " gil" : ""].filter(Boolean).join(", "));
    return h("span", { class: "mg-need" }, s.reason || "Can't go further");
  }
  function row(p) {
    const su = IDX.units.get(p.start) || {}, eu = IDX.units.get(p.end) || {};
    const can = p.steps.length > 0;
    const cb = h("input", { type: "checkbox", checked: st.sel.has(p.line), disabled: !can, onchange: e => { e.target.checked ? st.sel.add(p.line) : st.sel.delete(p.line); count(); } });
    const pic = (u, id) => { const isNV = u.f === "nv" || u.f === "nva"; const s = h("div", { class: "slot " + (isNV ? "nv" : u.r >= 7 ? "r7" : "") }, h("div", { class: "in" }, artImg("units", id)), h("span", { class: "badge" + (isNV ? " nvb" : "") }, unitFormLabel(u))); return s; };
    const have = Object.entries(p.forms).sort((a, b) => (IDX.units.get(a[0]) || {}).r - (IDX.units.get(b[0]) || {}).r).map(([id, n]) => n + "× " + tierLabel(id)).join(" · ");
    const result = can ? "1× " + (eu.n || p.name) + " " + unitFormLabel(eu) + (p.consumed.length ? "  (uses " + p.consumed.length + " cop" + (p.consumed.length === 1 ? "y" : "ies") + ")" : "  (materials only)") : "No merge yet";
    const steps = p.steps.map(s => tierLabel(s.from) + "→" + tierLabel(s.to)).join("  ");
    const extra = [];
    const used = Object.entries(p.bag_used || {}); if (used.length) extra.push("from bag: " + used.map(([i, n]) => fmt(n) + "× " + itemName(i)).join(", "));
    const cred = Object.entries(p.bag_credit || {}); if (cred.length) extra.push("to bag: " + cred.map(([i, n]) => fmt(n) + "× " + itemName(i)).join(", "));
    return h("div", { class: "mg-row" + (can ? "" : " off") + (st.sel.has(p.line) ? " sel" : ""), onclick: e => { if (can && e.target.tagName !== "INPUT") { cb.checked = !cb.checked; cb.dispatchEvent(new Event("change")); } } },
      cb, pic(su, p.start), h("div", { class: "mg-arrow" }, can ? "➜" : "·"), pic(eu, can ? p.end : p.start),
      h("div", { class: "mg-info" }, h("div", { class: "name" }, p.name || "Unit", " ", srcTag(eu)),
        h("div", { class: "mg-line" }, h("span", { class: "mg-k" }, "Have"), have),
        h("div", { class: "mg-line" }, h("span", { class: "mg-k" }, "Result"), h("b", {}, result), steps ? h("span", { class: "mg-steps" }, steps) : null),
        extra.length ? h("div", { class: "mg-line small" }, extra.join(" · ")) : null),
      h("div", { class: "mg-right" }, h("div", { class: "mg-left" }, p.left + " left over"), shortText(p)));
  }
  function count() {
    const n = [...st.sel].filter(l => ((st.plan && st.plan.lines) || []).some(p => p.line === l && p.steps.length)).length;
    selNote.textContent = n + " selected";
    approve.textContent = "Approve" + (n ? " (" + n + ")" : "");
    approve.disabled = !n;
    $$(".mg-row", body).forEach(r => { const c = $("input", r); r.classList.toggle("sel", !!(c && c.checked)); });
  }
  function draw() {
    body.innerHTML = "";
    const L = visible();
    if (!L.length) body.append(h("div", { class: "empty-note" }, st.show === "copies" ? "No unit has spare copies to merge right now. Try \"Materials-only awakenings\" or \"Everything\"." : "Nothing to show."));
    const frag = document.createDocumentFragment();
    L.slice(0, 400).forEach(p => frag.append(row(p)));
    body.append(frag);
    if (L.length > 400) body.append(h("div", { class: "more" }, "Showing 400 of " + fmt(L.length)));
    count();
  }
  async function load() {
    await guard(async () => {
      st.plan = await api("/api/merge_preview", { opts });
      const keep = new Set([...st.sel]);
      st.sel = new Set(st.plan.lines.filter(p => p.steps.length && (keep.size ? keep.has(p.line) : p.uses_copies)).map(p => p.line));
      draw();
    });
  }
  async function commit() {
    const lines = [...st.sel];
    if (!lines.length) return;
    const res = await op("merge_apply", { lines, opts }, "Merged " + lines.length + " unit" + (lines.length === 1 ? "" : "s"));
    if (res) { toast("Merged " + res.merged + " unit" + (res.merged === 1 ? "" : "s") + ", used " + res.removed + " cop" + (res.removed === 1 ? "y" : "ies"), "ok"); m.close(); }
  }
  drawBar();
  body.append(h("div", { class: "empty-note" }, "Working out merges…"));
  await load();
}

/* ---- validation */
async function showValidation(v) {
  if (!v) v = await busy("Checking the save…", () => api("/api/validate", { engine: true }));
  S.validation = v; setGem(v);
  const body = h("div", { class: "mb" });
  if (v.ok) body.append(h("p", { class: "okline" }, "✔ This save passes every check" + (v.engine && v.engine.available ? ", including Elvlin's own loader." : ".")));
  else body.append(h("p", {}, "These problems stop the save from being written (the game would refuse or misread it):"), h("ul", { class: "issues err" }, v.errors.slice(0, 200).map(e => h("li", {}, e))));
  if (v.warnings && v.warnings.length) body.append(h("p", { class: "small" }, "Notes (saving is still allowed):"), h("ul", { class: "issues warn" }, v.warnings.slice(0, 100).map(e => h("li", {}, e))));
  const e = v.engine || {};
  body.append(h("p", { class: "small" }, e.available ? ("Elvlin engine check: " + (e.ok ? "passed" : "FAILED") + (e.projected_units != null ? " · " + fmt(e.projected_units) + " units loaded" : "") + (e.error ? " · " + e.error : ""))
    : "Built-in checks only. To also run Elvlin's own loader, point Settings at his source and data folders."));
  modal("Save check", body, null, "mid");
}

/* ---- equip import */
function openEquip(preset) {
  const files = [];
  const st = { mode: S.info && S.info.open ? "merge" : "new", max_level: true, max_lb: true, max_pots: true, tmr_moogles: true, copies: 0 };
  const list = h("div", { class: "small" });
  const drawFiles = () => { list.innerHTML = ""; list.append(files.length ? files.map(f => h("div", {}, "✔ " + (f.name || f.path))) : "No files chosen yet."); };
  const add = async fl => { for (const f of fl) files.push({ name: f.name, b64: await fileB64(f) }); drawFiles(); };
  if (preset) add(preset);
  const pick = async () => {
    const r = await api("/api/dialog", { mode: "open", kind: "equip", multi: true });
    if (r.supported) { for (const p of r.paths) files.push({ path: p, name: p.split(/[\\/]/).pop() }); drawFiles(); }
    else { const inp = $("#equipPick"); inp.onchange = () => { add(Array.from(inp.files)); inp.value = ""; }; inp.click(); }
  };
  const optCard = (v, t, d) => { const o = h("div", { class: "opt" + (st.mode === v ? " on" : ""), onclick: () => { st.mode = v; $$(".opt", body).forEach(x => x.classList.toggle("on", x === o)); } }, h("b", {}, t), h("span", {}, d)); return o; };
  const tg = (key, label) => { const t = h("div", { class: "toggle" + (st[key] ? " on" : ""), onclick: () => { st[key] = !st[key]; t.classList.toggle("on", st[key]); } }, h("span", { class: "sw" }), label); return t; };
  const body = h("div", { class: "mb" },
    h("p", {}, "FFBE Equip kept your box as units_GL.json, itemInventory_GL.json and espers_GL.json. Get them as a ZIP from the ", h("a", { href: "https://sailorsben.github.io/ffbe-equip-recovery/", target: "_blank" }, "FFBE Equip recovery page"), ", then pick or drop it here."),
    h("div", { class: "drop", style: { margin: "10px 0" } }, h("button", { class: "btn crystal", onclick: pick }, iconEl("import"), "Choose files…"), " ", list),
    h("div", { class: "field" }, h("label", {}, "How to bring it in"),
      h("div", { class: "choice" }, S.info && S.info.open ? [
        optCard("merge", "Merge into this save", "Adds your old box on top of what this save already has. Story progress is kept."),
        optCard("replace", "Replace the collection", "Clears this save's units (except party members), items, cards and espers first. Story progress is kept.")] :
        [optCard("new", "Start a new save with it", "Creates a fresh save holding your old box. Experimental: open a real exported save first if you can.")])),
    h("div", { class: "field" }, h("label", {}, "Equip doesn't record these, so choose"),
      h("div", { class: "quick" }, tg("max_level", "Max level"), tg("max_lb", "Max LB"), tg("max_pots", "Max pots"), tg("tmr_moogles", "TMR Moogles")),
      h("div", { class: "quick" }, h("span", { class: "small" }, "Copies of each unit form:"), h("select", { class: "sel", onchange: e => st.copies = Number(e.target.value) }, [[0, "All copies"], [1, "1"], [2, "2 (lighter save)"], [3, "3"]].map(([v, l]) => h("option", { value: v }, l))))));
  drawFiles();
  const go = h("button", { class: "btn gold", onclick: async () => {
    if (!files.length) return toast("Choose your Equip files first.", "warn");
    await guard(async () => {
      const r = await busy("Importing your box…", () => api("/api/equip_import", { files, mode: st.mode === "new" ? "merge" : st.mode, opts: { max_level: st.max_level, max_lb: st.max_lb, max_pots: st.max_pots, tmr_moogles: st.tmr_moogles, max_copies_per_form: st.copies || null } }));
      m.close(); applyInfo(r.info); S.tab = "units"; await refresh(); showImportReport(r.report);
    });
  } }, "Import");
  const m = modal("Import from FFBE Equip", body, h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "Cancel"), go), "mid");
}
function showImportReport(r) {
  const body = h("div", { class: "mb" }, h("p", { class: "okline" }, "Imported from " + r.files.join(", ")),
    h("div", { class: "report" }, [["Units", r.units_added], ["Different units", r.unique_units], ["Equipment", r.equipment], ["Materia", r.materia], ["Vision cards", r.vision_cards], ["Espers", r.espers], ["Items", r.items], ["TMR Moogles", r.tmr_moogles]].map(([l, v]) => h("div", { class: "stat" }, h("b", {}, fmt(v)), h("span", {}, l)))),
    r.unmapped_units || r.unmapped_items ? h("p", { class: "small" }, (r.unmapped_units ? r.unmapped_units + " unit entries" : "") + (r.unmapped_units && r.unmapped_items ? " and " : "") + (r.unmapped_items ? r.unmapped_items + " items" : "") + " couldn't be matched to this game version and were skipped.") : null,
    r.enhancements_not_converted ? h("p", { class: "small" }, r.enhancements_not_converted + " enhanced weapons came in as their plain versions (Equip's enhancement data has no equivalent here).") : null,
    h("p", { class: "small" }, r.validation && r.validation.ok ? "✔ The result passes the save checks. Remember to Save." : "Check the save before saving."));
  modal("Import complete", body, h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn gold", onclick: () => { $$("#modalRoot .backdrop").forEach(b => b.remove()); } }, "Nice")), "mid");
  revalidateSoon();
}

/* ---- phone */
async function openPhone() {
  const body = h("div", { class: "mb" }, h("p", { class: "small" }, "Plug the phone in with USB debugging on and tap Allow on the phone. Only the Download/Exvius Saves folder is used, the same one the game's Export/Import screens use."));
  const out = h("div", {}, h("span", { class: "spinner" }), " Looking for phones…");
  body.append(out);
  const m = modal("Phone (USB)", body, null, "mid");
  try {
    const d = await api("/api/adb/devices", {});
    out.innerHTML = "";
    const ready = d.devices.filter(x => x.state === "device");
    if (!d.devices.length) { out.append(h("p", {}, "No phone found. Check the cable, USB debugging, and the Allow prompt on the phone.")); return; }
    for (const dev of d.devices) {
      const box = h("div", { class: "pcard", style: { marginBottom: "12px" } }, h("h3", {}, iconEl("phone"), (dev.model || dev.serial) + (dev.state !== "device" ? " (" + dev.state + ": tap Allow on the phone)" : "")));
      out.append(box);
      if (dev.state !== "device") continue;
      await directPhone(box, dev, m);
      const fl = await api("/api/adb/list", { serial: dev.serial });
      if (!fl.files.length) box.append(h("p", { class: "small" }, "No exported saves in " + fl.remote + " yet. In the game: Manage saves › Export save."));
      for (const f of fl.files.slice(0, 12)) box.append(h("div", { class: "recent" }, h("div", { class: "ri", onclick: () => guard(async () => { const r = await busy("Copying from the phone…", () => api("/api/adb/pull", { serial: dev.serial, name: f.name })); m.close(); applyInfo(r.info); S.tab = "units"; await refresh(); setGem(r.validation); toast("Opened " + f.name + " from the phone", "ok"); }) }, iconEl("open"), h("b", {}, f.name), h("span", {}, f.date))));
      if (S.info && S.info.open) box.append(h("div", { class: "quick" }, h("button", { class: "btn crystal sm", onclick: () => guard(async () => { const r = await busy("Sending to the phone…", () => api("/api/adb/push", { serial: dev.serial })); toast("Copied to " + r.remote + ". In the game: Manage saves › Import save.", "ok"); }) }, "Send this saved zip to the phone")));
    }
    if (!ready.length) out.append(h("p", { class: "small" }, "Waiting for permission on the phone. Close and reopen this after tapping Allow."));
  } catch (e) { out.innerHTML = ""; out.append(h("p", {}, e.message)); }
}

/* ---- settings */
function openSettings() {
  const s = (S.boot && S.boot.settings) || {};
  const src = h("input", { class: "text", value: s.engine_src || "", placeholder: "Folder of Elvlin's exvius-offline repository (or its source/server)" });
  const data = h("input", { class: "text", value: s.engine_data || "", placeholder: "Folder that holds mst_decoded/ and text_decoded/" });
  const prog = h("div", { class: "small" });
  const body = h("div", { class: "mb" },
    h("div", { class: "pcard", style: { marginBottom: "14px" } }, h("h3", {}, "Game art"),
      h("p", { class: "small" }, "Icons download the first time you see them, from public fan archives (ffbeEquip, ffbe_asset_dump, ffbe-sprites), and are kept on this PC. Grab them all now to use the editor offline."),
      h("div", { class: "quick" }, h("button", { class: "btn sm", onclick: () => prefetch("save", prog) }, "Cache art for this save"), h("button", { class: "btn sm", onclick: () => prefetch("all", prog) }, "Cache ALL art (~17k icons)")), prog),
    h("div", { class: "pcard" }, h("h3", {}, "Elvlin engine check (optional, advanced)"),
      h("p", { class: "small" }, "The built-in checks always run. If you have Elvlin's source and the decoded data tables on this PC, every save is also loaded by his own PlayerState loader before it is written."),
      h("div", { class: "field" }, h("label", {}, "Source folder"), src), h("div", { class: "field" }, h("label", {}, "Data folder"), data),
      h("div", { class: "small" }, S.boot && S.boot.engine ? "✔ Engine check is active." : "Engine check is off.")));
  const m = modal("Settings", body, h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "Close"),
    h("button", { class: "btn gold", onclick: () => guard(async () => { const r = await api("/api/settings", { engine_src: src.value.trim(), engine_data: data.value.trim() }); S.boot.settings = r.settings; S.boot.engine = r.engine; toast(r.engine ? "Engine check is on." : "Saved. Engine check is off (folders not found).", r.engine ? "ok" : "warn"); m.close(); }) }, "Save settings")), "mid");
}
async function prefetch(scope, progEl) {
  await guard(async () => {
    let j = await api("/api/art/prefetch", { scope });
    toast("Downloading " + fmt(j.total) + " icons in the background…");
    const tick = async () => {
      j = await api("/api/art/status", {});
      const msg = "Art: " + fmt(j.done) + " / " + fmt(j.total) + (j.failed ? " (" + j.failed + " unavailable)" : "");
      status(msg); if (progEl) progEl.textContent = msg;
      const c = $("#artCached"); if (c) c.textContent = fmt(j.cached);
      if (j.running) setTimeout(tick, 1000); else toast("Art cached: " + fmt(j.cached) + " icons on this PC.", "ok");
    };
    tick();
  });
}

/* ------------------------------------------------------------------ file actions */
function fileB64(f) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(f); }); }
async function afterOpen(r, label) {
  applyInfo(r.info); S.tab = "units"; S.renderN = 60; await refresh();
  setGem(r.validation);
  toast("Opened " + label + (r.validation && !r.validation.ok ? " (it has " + r.validation.errors.length + " problems, see the check)" : ""), r.validation && r.validation.ok ? "ok" : "warn");
  if (S.thenEquip) { S.thenEquip = false; setTimeout(() => openEquip(), 400); return; }
  setTimeout(() => startTour(false), 700);
}
async function openPath(path) { await guard(async () => { const r = await busy("Opening…", () => api("/api/open", { path })); await afterOpen(r, path.split(/[\\/]/).pop()); }); }
async function openUpload(file) { await guard(async () => { const r = await busy("Opening…", async () => { const b64 = await fileB64(file); S.opened = { name: file.name, b64, stored: false }; return api("/api/open", { name: file.name, b64 }); }); await afterOpen(r, file.name); }); }
async function openFile() {
  if (!(await leaveOk())) return;
  const d = await api("/api/dialog", { mode: "open", kind: "save" }).catch(() => ({ supported: false }));
  if (d.supported) { if (d.paths.length) openPath(d.paths[0]); return; }
  const inp = $("#filePick"); inp.onchange = () => { if (inp.files[0]) openUpload(inp.files[0]); inp.value = ""; }; inp.click();
}
async function newSave() {
  if (!(await leaveOk())) return;
  await guard(async () => { const r = await api("/api/new", { name: "Hero" }); await afterOpen(r, "a new blank save"); });
}
async function leaveOk() {
  if (S.info && S.info.summary && S.info.summary.dirty) return confirmBox("Unsaved changes", "You have unsaved changes. Open another save anyway?", "Discard changes", true);
  return true;
}
async function saveWeb(asNew) {
  let name = null;
  if (asNew || !S.info.name || S.info.name === "New save") {
    const base = ((S.info.profile && S.info.profile.handle_name) || "Exvius") + "-forged.zip";
    name = await askPath(base, true);
    if (!name) return;
  }
  await guard(async () => {
    const r = await busy("Checking the save…", () => api("/api/save", { name }));
    if (!r.saved) { toast("Not saved: the save check found problems.", "err"); return showValidation(r.validation); }
    applyInfo(r.info); setGem(r.validation);
    const how = window.FORGE_DOWNLOAD(r.name, r.b64);
    keepWebBackups(r.name, r.b64);
    toast(how === "apk" ? "Choose where to save " + r.name + " (Download/Exvius Saves)" : "Downloaded " + r.name + ". The check passed.", "ok");
    status("Saved " + r.name + " (" + fmt(r.bytes) + " bytes). Your original file is untouched.");
  });
}
async function save(asNew) {
  if (!S.info || !S.info.open) return;
  if (window.FORGE && FORGE.web) return saveWeb(asNew);
  let path = asNew ? null : S.info.file;
  let format = null;
  if (!path) {
    const base = ((S.info.profile && S.info.profile.handle_name) || "Exvius") + "-forged";
    const d = await api("/api/dialog", { mode: "save", kind: "zip", default_name: base + ".zip" }).catch(() => ({ supported: false }));
    if (d.supported) { if (!d.paths.length) return; path = d.paths[0]; }
    else {
      path = await askPath(S.boot.home.replace(/[\\/]$/, "") + (S.boot.platform === "win32" ? "\\" : "/") + base + ".zip");
      if (!path) return;
    }
  }
  await guard(async () => {
    const r = await busy("Checking and saving…", () => api("/api/save", { path, format }));
    if (!r.saved) { toast("Not saved: the save check found problems.", "err"); return showValidation(r.validation); }
    applyInfo(r.info); setGem(r.validation);
    toast("Saved " + r.path.split(/[\\/]/).pop() + (r.backup ? " · backup made" : ""), "ok");
    status("Saved " + r.path + (r.backup ? " · backup: " + r.backup : ""));
  });
}
function askPath(def, nameOnly) {
  return new Promise(res => {
    const inp = h("input", { class: "text", value: def, style: { width: "100%" } });
    const m = modal("Save as", h("div", { class: "mb" }, h("p", { class: "small" }, nameOnly ? "File name. Keep .zip to import it with Manage saves › Import save, or use .json for a bare campaign.json (Revival Desktop)." : "Full path for the new file. End it in .zip for a Manage-saves import file, or .json for a bare campaign.json."), inp),
      h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => { m.close(); res(null); } }, "Cancel"), h("button", { class: "btn gold", onclick: () => { const v = inp.value.trim(); m.close(); res(v || null); } }, "Save")), "small");
    m.onclose = () => res(null);
  });
}

/* ------------------------------------------------------------------ boot */
/* ================================================================== v1.0.5 tools: Training Points, Unit Copies, Raw file, APK check, Backups, Game names */
const big = v => { try { return BigInt(String(v)).toLocaleString(); } catch (e) { return String(v); } };
const IS_WEB = !!(window.FORGE && FORGE.web);
function toolWrap(main, title, sub, tools) {
  main.append(pageHead(title, sub, tools));
  const w = h("div", { class: "tool-wrap" });
  main.append(w);
  return w;
}
function stepCard(n, title, ...kids) { return h("div", { class: "tcard" }, h("div", { class: "tstep" }, h("span", { class: "tnum" }, n), h("b", {}, title)), ...kids); }

/* ---- Training Points (the Enhance Unit point bank) */
function renderBank(main) {
  const b = S.view.bank;
  const presetBtns = (tokens, scope) => b.presets.map(p => h("button", { class: "btn sm", title: p.tip, onclick: () => op("bank_preset", { preset: p.id, tokens }, scope + ": " + p.label.toLowerCase()) }, p.label));
  main.append(pageHead("Training Points", "The points the game's Enhance Unit screen spends on levels, Limit Burst and stat boosts. Fill them up and you can train any unit for free. Tip: \"Nearly full\" is the safe pick; \"Biggest possible\" leaves no room for points you earn later.",
    [h("span", { class: "small" }, "Set everything:"), ...presetBtns(null, "All points")]));
  const wrap = h("div", { class: "tool-wrap wide" });
  if (!b.present) wrap.append(h("div", { class: "note" }, "This save has no training points yet. Typing a number below creates the table the way the game expects."));
  const groups = [];
  for (const r of b.rows) { let g = groups.find(x => x.name === r.group); if (!g) groups.push(g = { name: r.group, rows: [] }); g.rows.push(r); }
  for (const g of groups) {
    wrap.append(h("div", { class: "grp-head" }, h("h3", {}, g.name), h("div", { class: "quick", style: { marginTop: 0 } }, presetBtns(g.rows.map(r => r.token), g.name))));
    const grid = h("div", { class: "ptgrid" });
    for (const r of g.rows) {
      const inp = h("input", { class: "ptin", type: "text", inputmode: "numeric", value: r.value, spellcheck: "false", "aria-label": r.label });
      const nice = h("div", { class: "ptnice" }, big(r.value));
      inp.addEventListener("input", () => { nice.textContent = /^[0-9,\s]*$/.test(inp.value) ? big(inp.value.replace(/[,\s]/g, "") || "0") : "digits only"; });
      inp.addEventListener("change", () => { const v = inp.value.replace(/[,\s]/g, ""); if (!/^[0-9]+$/.test(v)) { toast("Type a whole number, digits only.", "warn"); inp.value = r.value; return; } op("bank_set", { token: r.token, value: v }, r.label + " updated"); });
      inp.addEventListener("keydown", e => { if (e.key === "Enter") inp.blur(); });
      grid.append(h("div", { class: "pcard ptcard" }, h("div", { class: "pthead" }, h("span", { class: "orb o-" + r.stat + (r.token.length && g.name.startsWith("EX") ? " lim" : "") }, ({ exp: "EXP", lb: "LB" })[r.stat] || r.stat.toUpperCase()), h("b", {}, r.label)), inp, nice));
    }
    wrap.append(grid);
  }
  wrap.append(h("div", { class: "note", style: { margin: "10px 4px" } }, h("b", {}, "Tip: "), "\"Nearly full\" is the safe pick. \"Biggest possible\" sets " + big(b.preset_max) + ", so any points you earn later in the game could push it past the top. Nearly full leaves room for that."));
  wrap.append(h("div", { class: "small", style: { padding: "6px 4px 24px" } }, "The game stores these as 64-bit numbers (up to " + big(b.max) + "), and you can type a number that big by hand. " + (b.series_banks ? b.series_banks + " series-specific point bank" + (b.series_banks > 1 ? "s are" : " is") + " in your save and left exactly as they are." : "") + " Every change can be undone."));
  main.append(wrap);
}

/* ---- Unit Copies (edit one copy at a time) */
S.cp = S.cp || { q: "", scroll: 0, limit: 60 };
function renderCopies(main) {
  const inp = h("input", { placeholder: "Search by name, copy number or unit ID…", value: S.cp.q });
  let t = null;
  inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { S.cp.q = inp.value; S.cp.limit = 60; S.cp.scroll = 0; loadCopies(); }, 220); });
  main.append(pageHead("Unit Copies", "Every single copy of every unit, one row each. Change a copy's level, EXP, Limit Burst or EX rank, or clone it. (The Units tab edits identical copies together.)",
    [h("div", { class: "search" }, h("span", { html: icon("search") }), inp)]));
  const wrap = h("div", { class: "list-wrap", id: "copiesWrap" });
  wrap.addEventListener("scroll", () => { S.cp.scroll = wrap.scrollTop; });
  main.append(wrap);
  loadCopies();
}
async function loadCopies() {
  const wrap = $("#copiesWrap"); if (!wrap) return;
  const r = await api("/api/copies", { q: S.cp.q, limit: S.cp.limit, offset: 0 }).catch(e => { toast(e.message, "err"); return null; });
  if (!r || !$("#copiesWrap")) return;
  applyInfo(r.info);
  const c = r.copies;
  wrap.innerHTML = "";
  wrap.append(h("div", { class: "small", style: { padding: "4px 6px 6px" } }, fmt(c.total) + (S.cp.q ? " matching copies of " + fmt(c.all) : " unit copies") + ". Each row is one copy; the grey number is its copy number (instance ID)."));
  for (const x of c.rows) wrap.append(copyRow(x));
  if (c.total > c.rows.length) wrap.append(h("div", { style: { textAlign: "center", padding: "12px" } }, h("button", { class: "btn", onclick: () => { S.cp.limit += 60; loadCopies(); } }, "Show more (" + fmt(c.total - c.rows.length) + " left)")));
  if (!c.rows.length) wrap.append(h("div", { class: "hint", style: { padding: "30px", textAlign: "center" } }, "No copies match that search."));
  wrap.scrollTop = S.cp.scroll;
}
function copyField(label, value, min, max, onset, w) {
  const i = h("input", { class: "num", type: "number", min, max, value, style: { width: w || "74px" } });
  i.addEventListener("change", () => { let v = Math.floor(Number(i.value)); if (!Number.isFinite(v)) { i.value = value; return; } v = Math.max(min, Math.min(max, v)); if (v !== value) onset(v); else i.value = v; });
  i.addEventListener("keydown", e => { if (e.key === "Enter") i.blur(); });
  return h("div", {}, h("div", { class: "ctl-label" }, label), i);
}
function copyRow(x) {
  const u = IDX.units.get(x.mid) || { n: "", r: 0, f: "base", line: x.mid };
  const slotCls = u.f === "nv" || u.f === "nva" ? "nv" : u.r >= 7 ? "r7" : "";
  const set = (fields, msg) => op("copy_set", { iid: x.iid, fields }, msg);
  const isNew = x.new && S.view && S.view.pin !== false;
  const info = h("div", {}, h("div", { class: "name" + (u.n ? "" : " unnamed") }, isNew ? h("span", { class: "newtag" }, "NEW") : null, u.n || "Unknown unit", " ", infoBtn(x.mid)),
    h("div", { class: "meta" }, h("span", { class: "stars" }, u.f === "nv" || u.f === "nva" ? "NV" : stars(u.r)), x.party ? h("span", { class: "tag party", title: "This copy is in a party" }, "Party") : null,
      x.geared ? h("span", { class: "tag gear" }, "Geared") : null, h("span", { class: "tag id", title: "Copy number (instance ID)" }, "#" + x.iid), h("span", { class: "tag id", title: "Unit ID" }, x.mid)));
  const lv = h("div", {}, h("div", { class: "ctl-label" }, "Level " + x.level + " / " + x.ml), h("div", { class: "lv" }, numCtl(x.level, x.ml, v => set({ level: v }, "Level set")), h("button", { class: "maxbtn" + (x.level >= x.ml ? " at" : ""), onclick: () => set({ level: "max" }) }, "MAX")));
  const exp = x.level >= x.ml || x.exp_max <= 0 ? h("div", {}, h("div", { class: "ctl-label" }, "EXP"), h("div", { class: "small", style: { display: "block", position: "static", lineHeight: "30px", whiteSpace: "nowrap" } }, "Max level")) : copyField("EXP in level (0–" + fmt(x.exp_max) + ")", x.exp, 0, x.exp_max, v => set({ exp: v }, "EXP set"), "96px");
  const lb = x.lbmax ? h("div", {}, h("div", { class: "ctl-label" }, "LB " + x.lb + " / " + x.lbmax), h("div", { class: "lv" }, numCtl(x.lb, x.lbmax, v => set({ lb: v }), "52px"), h("button", { class: "maxbtn" + (x.lb >= x.lbmax ? " at" : ""), onclick: () => set({ lb: "max" }) }, "MAX"))) : h("div", { class: "small" }, "No LB");
  const lbx = x.lbmax ? copyField("LB EXP", x.lb_exp, 0, 99999999, v => set({ lb_exp: v }, "LB EXP set"), "86px") : h("div");
  const ex = x.exmax ? copyField("EX rank (0–" + x.exmax + ")", x.ex, 0, x.exmax, v => set({ ex: v }), "56px") : h("div", { class: "small" }, "No EX");
  const acts = h("div", { class: "cp-acts" }, h("button", { class: "btn sm crystal", title: "Make an exact copy of this unit", onclick: () => openClone(x, u) }, iconEl("copies"), "Clone"),
    h("button", { class: "heart" + (x.fav ? " on" : ""), title: x.fav ? "Favourite (click to unfavourite)" : "Mark as favourite", onclick: () => set({ fav: !x.fav }) }, "♥"));
  return h("div", { class: "row cols-copies" + (isNew ? " is-new" : "") },
    hoverTip(h("div", { class: "slot " + slotCls }, h("div", { class: "in" }, artImg("units", x.mid)), h("span", { class: "badge" + (slotCls === "nv" ? " nvb" : "") }, unitFormLabel(u))), () => unitTip(u)),
    info, lv, exp, lb, lbx, ex, acts);
}
function openClone(x, u) {
  const n = h("input", { class: "num", type: "number", min: 1, max: 10, value: 1, style: { width: "70px" } });
  const gear = h("input", { type: "checkbox" });
  const m = modal("Clone " + (u.n || "this unit"), h("div", { class: "mb" },
    h("p", {}, "Makes exact copies of this unit: same level, EXP, Limit Burst, pots and trust."),
    h("div", { class: "field" }, h("label", {}, "How many copies to make (1–10)"), n),
    h("label", { class: "check" }, gear, " Also copy its weapons, armor and materia (vision cards always stay with the original)"),
    h("p", { class: "small" }, "By default the clone starts with empty gear slots. You can undo this.")),
    h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "Cancel"),
      h("button", { class: "btn gold", onclick: async () => { const c = Math.max(1, Math.min(10, Math.floor(Number(n.value)) || 1)); m.close(); const r = await op("copy_clone", { iid: x.iid, count: c, gear: gear.checked }, "Cloned"); if (r) toast("Made " + r.added + " cop" + (r.added === 1 ? "y" : "ies") + " of " + (u.n || "the unit") + (r.gear_note ? ". " + r.gear_note : ""), "ok"); } }, "Clone")), "small");
}

/* ---- Raw save file (Advanced) */
S.raw = S.raw || { section: "", text: "", sections: [], big: false };
async function renderRaw(main) {
  const w = toolWrap(main, "Raw save file", "For experts. The whole save as text. Nothing changes until you press Apply, and Apply is refused if the result would break the save.");
  w.append(h("div", { class: "note warn" }, "Careful: this is the save exactly as the game stores it. If you only want to change numbers, the normal tabs are safer. Your change is checked first, and you can undo it."));
  const sel = h("select", { class: "sel", style: { minWidth: "260px" } });
  const ta = h("textarea", { class: "rawta", spellcheck: "false", wrap: "off" });
  const res = h("div", { class: "rawres" });
  const showRes = v => {
    res.innerHTML = "";
    if (v.applied) res.append(h("p", { class: "okline" }, "✔ Applied. Your save now uses this text."));
    else if (v.ok) res.append(h("p", { class: "okline" }, "✔ Valid JSON and it passes every save check. Press Apply to use it."));
    else res.append(h("p", { class: "errline" }, v.valid_json === false ? "That text isn't valid JSON:" : "The save check refuses this text:"), h("ul", { class: "issues err" }, v.errors.slice(0, 30).map(e => h("li", {}, e))));
    if (v.warnings && v.warnings.length) res.append(h("p", { class: "small" }, "Notes:"), h("ul", { class: "issues warn" }, v.warnings.slice(0, 10).map(e => h("li", {}, e))));
  };
  const load = async section => {
    const r = await api("/api/raw/get", { section });
    S.raw.sections = r.sections; S.raw.section = section;
    sel.innerHTML = "";
    sel.append(h("option", { value: "", disabled: !!r.too_big }, "Whole save file" + (r.too_big ? " (too big, pick a section)" : "")));
    for (const s of r.sections) sel.append(h("option", { value: s.key }, s.key + (s.count != null ? " (" + fmt(s.count) + (s.kind === "list" ? " entries" : " fields") + ")" : "") + " · " + (s.bytes / 1024 < 1024 ? Math.round(s.bytes / 1024) + " KB" : (s.bytes / 1048576).toFixed(1) + " MB")));
    sel.value = section;
    if (r.too_big) { ta.value = ""; ta.disabled = true; ta.placeholder = "This save is " + (r.bytes / 1048576).toFixed(1) + " MB as text, too big to show in one piece. Pick one section from the list above."; res.innerHTML = ""; return; }
    ta.disabled = false; ta.value = r.text; res.innerHTML = "";
  };
  sel.addEventListener("change", () => guard(() => load(sel.value)));
  const check = () => guard(async () => showRes(await api("/api/raw/check", { text: ta.value, section: sel.value })));
  const apply = () => guard(async () => {
    const v = await api("/api/raw/apply", { text: ta.value, section: sel.value });
    showRes(v);
    if (v.applied) { applyInfo(v.info); revalidateSoon(); toast("Applied to your save (undo is available)", "ok"); }
  });
  const dl = () => { const blob = new Blob([ta.value], { type: "application/json" }); const a = h("a", { href: URL.createObjectURL(blob), download: "Save file text" + (sel.value ? " (" + sel.value + ")" : "") + ".json" }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000); };
  w.append(h("div", { class: "tcard" }, h("div", { class: "field" }, h("label", {}, "Which part to edit"), sel), ta,
    h("div", { class: "quick" }, h("button", { class: "btn", onclick: check }, iconEl("check"), "Check it"), h("button", { class: "btn gold", onclick: apply }, "Apply to my save"),
      h("button", { class: "btn", onclick: () => guard(() => load(sel.value)) }, "Start over from my save"), h("button", { class: "btn", onclick: dl }, "Download this text")), res));
  await guard(() => load(S.raw.section || ""));
}

/* ---- APK check (Advanced) */
S.apk = S.apk || { info: null, other: null, cmp: null };
function fmtBytes(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB"; }
async function inspectApkFile(file) {
  if (file.size > 380 * 1048576) throw new Error("That file is " + fmtBytes(file.size) + ", too big to check in a browser or on a phone. Use the Windows app for very large files.");
  if (IS_WEB) {
    const p = await window.FORGE_FS_WRITE(file.name, await file.arrayBuffer());
    return (await api("/api/apk/inspect", { path: p, name: file.name })).apk;
  }
  return (await api("/api/apk/inspect", { b64: await fileB64(file), name: file.name })).apk;
}
async function pickApk() {
  if (!IS_WEB) {
    const d = await api("/api/dialog", { mode: "open", kind: "apk" }).catch(() => ({ supported: false }));
    if (d.supported) { if (!d.paths.length) return null; return (await api("/api/apk/inspect", { path: d.paths[0] })).apk; }
  }
  return new Promise(res => {
    const inp = h("input", { type: "file", accept: ".apk,application/vnd.android.package-archive", style: { display: "none" } });
    inp.addEventListener("change", async () => { const f = inp.files[0]; inp.remove(); if (!f) return res(null); try { res(await busy("Reading " + f.name + "…", () => inspectApkFile(f))); } catch (e) { toast(e.message, "err"); res(null); } });
    inp.addEventListener("cancel", () => res(null));
    document.body.append(inp); inp.click();
  });
}
function apkCard(a, title) {
  const kv = (k, v, cls) => h("div", { class: "kv" }, h("span", { class: "k" }, k), h("span", { class: "v " + (cls || "") }, v));
  const sg = (a.signers || [])[0];
  const c = h("div", { class: "tcard apkcard" }, h("div", { class: "tstep" }, h("b", {}, title + ": " + a.name)));
  if (a.error) c.append(h("div", { class: "note warn" }, a.error));
  if (a.package) c.append(
    kv("App name (package)", a.package, "mono"),
    kv("Version", (a.versionName || "?") + "  (build number " + (a.versionCode || "?") + ")"),
    kv("Needs Android", (a.minSdk ? a.minSdk + " or newer" : "?") + (a.targetSdk ? " · built for " + a.targetSdk : "")),
    kv("Debug build?", a.debuggable ? "Yes: direct phone editing (run-as) works" : "No: a normal release build (direct phone editing is blocked by Android)", a.debuggable ? "good" : "dim"),
    kv("Signed by", sg ? (sg.subject || "unknown") + (sg.validTo ? " · valid until " + sg.validTo : "") : "Not signed"),
    kv("Signing key fingerprint (SHA-256)", sg ? sg.sha256 : "—", "mono"),
    kv("Signature types", (a.schemes || []).join(", ") || "none"));
  c.append(kv("File size", fmtBytes(a.size)), kv("File fingerprint (SHA-256)", a.sha256, "mono"));
  return c;
}
function verdictCard(v) {
  const c = h("div", { class: "tcard verdict " + (v.verdict === "ok" ? "ok" : v.verdict === "blocked" ? "bad" : "") });
  c.append(h("div", { class: "vbig" }, v.verdict === "ok" ? "✔ It installs over your current one and keeps your data" : v.verdict === "blocked" ? "✖ It will not install over your current one" : "Nothing to compare yet"));
  for (const k of v.checks || []) c.append(h("div", { class: "vrow " + (k.ok ? "ok" : "bad") }, h("span", {}, k.ok ? "✔" : "✖"), h("b", {}, k.label), h("span", { class: "small" }, k.detail)));
  c.append(h("p", {}, v.summary));
  return c;
}
async function renderApk(main) {
  const w = toolWrap(main, "APK check", "Check an Android app file (.apk) before you install it. See who made it, which version it is, and whether it can update the copy you already have without wiping your saves.");
  const out = h("div", {});
  const redraw = () => {
    out.innerHTML = "";
    if (S.apk.info) out.append(apkCard(S.apk.info, "Checked file"));
    if (S.apk.info && S.apk.other) out.append(apkCard(S.apk.other, "Compared with"));
    if (S.apk.cmp) out.append(verdictCard(S.apk.cmp));
  };
  const doCompare = async () => { S.apk.cmp = await api("/api/apk/compare", { new: S.apk.info, installed: S.apk.other }); redraw(); };
  const pick1 = () => guard(async () => { const a = await pickApk(); if (!a) return; S.apk = { info: a, other: null, cmp: null }; redraw(); });
  const pick2 = () => guard(async () => { if (!S.apk.info) return toast("Choose the new APK first (step 1).", "warn"); const a = await pickApk(); if (!a) return; S.apk.other = a; await doCompare(); });
  const phoneCmp = () => guard(async () => {
    if (!S.apk.info) return toast("Choose the new APK first (step 1).", "warn");
    const d = await api("/api/adb/devices", {});
    const ready = d.devices.filter(x => x.state === "device");
    if (!ready.length) return toast("No phone found. Plug it in with USB debugging on and tap Allow on the phone.", "warn");
    const st = await api("/api/adb/status", { serial: ready[0].serial });
    const pkg = h("input", { class: "text", value: st.pkg, style: { width: "100%" } });
    const m = modal("Compare with the phone", h("div", { class: "mb" }, h("p", {}, "Phone: " + (ready[0].model || ready[0].serial)),
      st.found.length ? h("p", { class: "small" }, "Exvius apps found on it: " + st.found.join(", ")) : h("p", { class: "small" }, "No Exvius app was found on the phone."),
      h("div", { class: "field" }, h("label", {}, "App name on the phone"), pkg)),
      h("div", { class: "mf" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "Cancel"), h("button", { class: "btn gold", onclick: () => guard(async () => {
        m.close();
        const inst = (await busy("Reading the installed app from the phone…", () => api("/api/apk/installed", { serial: ready[0].serial, pkg: pkg.value.trim() }))).apk;
        S.apk.other = inst; await doCompare();
      }) }, "Compare")), "small");
  });
  w.append(stepCard(1, "Choose the APK you want to check", h("p", { class: "small" }, "Nothing is installed or changed. The file is only read" + (IS_WEB ? " and never leaves this device." : ".")),
    h("div", { class: "quick" }, h("button", { class: "btn gold", onclick: pick1 }, iconEl("open"), "Choose an APK…"))));
  w.append(stepCard(2, "Will it update the one I already have? (optional)",
    h("p", { class: "small" }, "Android only lets an update replace an app if it has the same name, isn't older, and was signed by the same maker. If not, you'd have to uninstall first, which erases the app's saves and downloaded packs."),
    h("div", { class: "quick" }, h("button", { class: "btn", onclick: pick2 }, "Compare with another APK file…"),
      IS_WEB ? null : h("button", { class: "btn crystal", onclick: phoneCmp }, iconEl("phone"), "Compare with the game on my phone")),
    IS_WEB ? h("div", { class: "small", style: { marginTop: "6px" } }, "Tip: to compare with what's installed on your phone, keep a copy of the APK you installed and choose it here. The Windows app can also read the phone directly over USB.") : null));
  w.append(out);
  redraw();
}

/* ---- Backups (Advanced) */
const BK = {
  db() { return new Promise((res, rej) => { if (!window.indexedDB) return rej(new Error("This browser can't keep backups.")); const r = indexedDB.open("forge-backups", 1); r.onupgradeneeded = () => r.result.createObjectStore("b", { keyPath: "id", autoIncrement: true }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async all() { const d = await this.db(); return new Promise((res, rej) => { const q = d.transaction("b").objectStore("b").getAll(); q.onsuccess = () => res(q.result.sort((a, b) => b.when - a.when)); q.onerror = () => rej(q.error); }); },
  async add(name, why, b64) {
    const d = await this.db();
    await new Promise((res, rej) => { const t = d.transaction("b", "readwrite"); t.objectStore("b").add({ name, why, when: Date.now(), b64, bytes: Math.floor(b64.length * 0.75) }); t.oncomplete = res; t.onerror = () => rej(t.error); });
    const all = await this.all();
    for (const old of all.slice(12)) await new Promise(res => { const t = d.transaction("b", "readwrite"); t.objectStore("b").delete(old.id); t.oncomplete = res; });
  },
  async del(id) { const d = await this.db(); return new Promise(res => { const t = d.transaction("b", "readwrite"); t.objectStore("b").delete(id); t.oncomplete = res; }); },
};
function niceDate(ms) { return new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }); }
async function renderBackups(main) {
  const w = toolWrap(main, "Backups", IS_WEB ? "Your original file is never touched here. As a safety net, this browser also keeps your last few copies." : "Before every save, the editor copies the old file here first. Open one to go back to it.");
  const list = h("div", {});
  w.append(list);
  await guard(async () => {
    if (!IS_WEB) {
      const r = await api("/api/backups", {});
      w.prepend(h("div", { class: "tcard" }, h("div", { class: "small" }, "Folder: "), h("div", { class: "mono" }, r.dir), h("div", { class: "quick" }, h("button", { class: "btn", onclick: () => api("/api/open_folder", { what: "backups" }).then(x => status("Backups: " + x.path)) }, iconEl("folder"), "Open the backups folder"))));
      if (!r.files.length) list.append(h("div", { class: "hint", style: { padding: "20px" } }, "No backups yet. One is made the first time you save."));
      for (const f of r.files.slice(0, 60)) list.append(h("div", { class: "bkrow" }, h("div", {}, h("b", {}, f.name), h("div", { class: "small" }, f.when + " · " + fmtBytes(f.bytes))),
        h("button", { class: "btn sm", onclick: async () => { if (!(await leaveOk())) return; openPath(f.path); } }, "Open this backup")));
    } else {
      const all = await BK.all().catch(e => { list.append(h("div", { class: "note warn" }, e.message)); return []; });
      if (!all.length) list.append(h("div", { class: "hint", style: { padding: "20px" } }, "Nothing here yet. After you open and save a file, copies appear here (the last 12 are kept in this browser only)."));
      for (const f of all) list.append(h("div", { class: "bkrow" }, h("div", {}, h("b", {}, f.name), h("div", { class: "small" }, niceDate(f.when) + " · " + f.why + " · " + fmtBytes(f.bytes))),
        h("div", { class: "quick", style: { marginTop: 0 } },
          h("button", { class: "btn sm", onclick: async () => { if (!(await leaveOk())) return; guard(async () => { const r = await busy("Opening…", () => api("/api/open", { name: f.name, b64: f.b64 })); await afterOpen(r, f.name); }); } }, "Open"),
          h("button", { class: "btn sm", onclick: () => window.FORGE_DOWNLOAD(f.name, f.b64) }, "Download"),
          h("button", { class: "btn sm danger", onclick: async () => { await BK.del(f.id); renderPage(); } }, "Delete"))));
    }
  });
}
async function keepWebBackups(savedName, savedB64) {
  try {
    const o = S.opened;
    if (o && !o.stored) { o.stored = true; await BK.add(o.name, "as it was when opened", o.b64); }
    await BK.add(savedName, "saved copy", savedB64);
  } catch (e) { /* backups are a bonus, never block saving */ }
}

/* ---- direct phone access (debug builds): pull and push the real save with no export step */
async function directPhone(box, dev, m) {
  const sec = h("div", { class: "directbox" }, h("div", { class: "tstep" }, h("b", {}, "Direct (no export needed)")), h("div", { class: "small" }, "Checking whether this phone allows direct access…"));
  box.append(sec);
  try {
    const st = await api("/api/adb/status", { serial: dev.serial });
    sec.innerHTML = "";
    sec.append(h("div", { class: "tstep" }, h("b", {}, "Direct (no export needed)")));
    const pkg = h("input", { class: "text", value: st.pkg, style: { width: "100%" } });
    pkg.addEventListener("change", () => guard(async () => { await api("/api/adb/set_package", { pkg: pkg.value.trim() }); toast("App name saved. Reopen this window to re-check.", "ok"); }));
    sec.append(h("div", { class: "field" }, h("label", {}, "Game app name on the phone"), pkg));
    if (!st.ok) { sec.append(h("div", { class: "note warn" }, st.message), h("div", { class: "small" }, "You can still use Export/Import below, which works on every build.")); return; }
    sec.append(h("div", { class: "okline" }, "✔ " + st.message));
    sec.append(h("div", { class: "quick" },
      h("button", { class: "btn crystal sm", onclick: () => guard(async () => {
        if (!(await leaveOk())) return;
        const r = await busy("Copying the save from the phone…", () => api("/api/adb/pull_direct", { serial: dev.serial, pkg: pkg.value.trim() }));
        m.close(); await afterOpen(r, "the save from the phone");
      }) }, "Get the save from the phone"),
      S.info && S.info.open ? h("button", { class: "btn gold sm", onclick: () => guard(async () => {
        if (!(await confirmBox("Send to the phone?", "This replaces the game's save on the phone with the one open here. The phone's current save is backed up on this PC first, and the game is closed while it copies.", "Send it"))) return;
        const r = await busy("Sending the save to the phone…", () => api("/api/adb/push_direct", { serial: dev.serial, pkg: pkg.value.trim() }));
        if (!r.sent) { toast("Not sent: the save check found problems.", "err"); return showValidation(r.validation); }
        toast("Sent and double-checked. Open the game to load it." + (r.backup ? " Old phone save backed up." : ""), "ok");
      }) }, "Send my edited save to the phone") : null));
  } catch (e) { sec.innerHTML = ""; sec.append(h("div", { class: "small" }, "Direct access couldn't be checked: " + e.message)); }
}

/* ---- Game names (Advanced) */
async function renderNames(main) {
  const w = toolWrap(main, "Game names", "The editor already knows the names of everything in Exvius Offline's game data. If your copy of the game is newer, refresh the names from it.");
  const box = h("div", {});
  w.append(box);
  if (IS_WEB) {
    box.append(h("div", { class: "tcard" }, h("p", {}, "This " + (FORGE.apk ? "app" : "website") + " uses the built-in name list (game data r54: " + fmt(CAT.units.length) + " units, " + fmt(CAT.equipment.length) + " equipment, " + fmt(CAT.items.length) + " items and more)."),
      h("p", { class: "small" }, "Refreshing names from your own game needs the Windows app, which can read your phone over USB or a game data folder on your PC.")));
    return;
  }
  await guard(async () => {
    const st = await api("/api/names/status", {});
    const rep = st.report;
    box.append(h("div", { class: "tcard" }, h("div", { class: "tstep" }, h("b", {}, "Current name list")),
      st.cached ? h("p", {}, "Using names from " + st.source + ", saved " + st.saved + ".") : h("p", {}, "Using the built-in names (game data r54). You haven't refreshed from your own game yet."),
      rep ? h("p", { class: "small" }, fmt(rep.total) + " names read · " + fmt(rep.renamed) + " renamed · " + fmt(rep.filled) + " filled in · " + fmt(rep.unknown) + " belong to things this editor doesn't know yet (they can't be edited here)." + (rep.examples && rep.examples.length ? " e.g. " + rep.examples.join("; ") : "")) : null));
    const folder = h("input", { class: "text", style: { width: "100%" }, value: st.engine_data || "", placeholder: "Folder that holds text_decoded (for example C:\\Exvius\\data)" });
    const done = r => { toast("Names updated: " + fmt(r.report.renamed + r.report.filled) + " changed", "ok"); loadCatalog().then(() => renderPage()); };
    box.append(stepCard(1, "From a folder on this PC", h("p", { class: "small" }, "Paste the folder that contains the game's text_decoded tables (the same data folder you can set under Settings for the engine check)."),
      h("div", { class: "field" }, folder), h("div", { class: "quick" }, h("button", { class: "btn gold", onclick: () => guard(async () => done(await busy("Reading names…", () => api("/api/names/refresh", { folder: folder.value.trim() })))) }, "Get names from this folder"))));
    box.append(stepCard(2, "From my phone (USB, debug build only)", h("p", { class: "small" }, "Plug the phone in with USB debugging on. This only works when the game on the phone is a debuggable build."),
      h("div", { class: "quick" }, h("button", { class: "btn crystal", onclick: () => guard(async () => {
        const d = await api("/api/adb/devices", {}); const ready = d.devices.filter(x => x.state === "device");
        if (!ready.length) return toast("No phone found. Check the cable, USB debugging and the Allow prompt.", "warn");
        const s = await api("/api/adb/status", { serial: ready[0].serial });
        if (!s.ok) return toast(s.message, "warn");
        done(await busy("Reading names from the phone…", () => api("/api/names/refresh", { serial: ready[0].serial, pkg: s.pkg })));
      }) }, iconEl("phone"), "Get names from my phone"))));
  });
}

async function boot() {
  $$(".ic").forEach(el => { const n = [...el.classList].find(c => c.startsWith("ic-")); if (n) el.innerHTML = icon(n.slice(3)); });
  $$("[data-act]").forEach(b => b.addEventListener("click", () => ({
    open: openFile, help: openHelp, save: () => save(false), saveas: () => save(true), equip: () => openEquip(), phone: openPhone,
    undo: () => guard(async () => { const r = await api("/api/undo", { tab: viewTab() }); S.view = r.view; applyInfo(r.info); renderPage(); revalidateSoon(); status("Undone"); }),
    redo: () => guard(async () => { const r = await api("/api/redo", { tab: viewTab() }); S.view = r.view; applyInfo(r.info); renderPage(); revalidateSoon(); status("Redone"); }),
  }[b.dataset.act] || (() => 0))()));
  $("#gem").addEventListener("click", () => S.info && S.info.open && showValidation());
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && closeTopModal()) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === "s") { e.preventDefault(); save(e.shiftKey); }
    else if (k === "o") { e.preventDefault(); openFile(); }
    else if ((k === "z" || k === "y") && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('[data-act="' + (k === "z" && !e.shiftKey ? "undo" : "redo") + '"]').click(); }
  });
  let dragN = 0;
  document.addEventListener("dragenter", e => { e.preventDefault(); dragN++; document.body.classList.add("dragging"); });
  document.addEventListener("dragleave", () => { if (--dragN <= 0) document.body.classList.remove("dragging"); });
  document.addEventListener("dragover", e => e.preventDefault());
  document.addEventListener("drop", e => {
    e.preventDefault(); dragN = 0; document.body.classList.remove("dragging");
    const fl = Array.from(e.dataTransfer.files || []);
    if (!fl.length) return;
    if (fl.some(f => /_(GL|JP)\.json$/i.test(f.name) || /equip/i.test(f.name))) return openEquip(fl);
    openUpload(fl[0]);
  });
  window.addEventListener("beforeunload", e => { if (S.info && S.info.summary && S.info.summary.dirty) { e.preventDefault(); e.returnValue = ""; } });
  if (!(window.FORGE && FORGE.web)) startConnectionWatch();
  if (window.FORGE && FORGE.web) {
    document.body.classList.add("web");
    if (FORGE.apk) document.body.classList.add("apk");
    await busy("Loading the editor (the first visit takes a little longer)…", () => Promise.all([loadCatalog(), window.FORGE_ART(), window.FORGE_PY()]));
  } else await busy("Loading the game catalog…", loadCatalog);
  S.boot = await api("/api/boot", {});
  applyInfo(S.boot.info);
  if (S.info.open) await refresh(); else renderWelcome();
  status("Ready · Save Forge v" + S.boot.version);
  setTimeout(() => { if (navigator.onLine !== false) checkUpdate(false); }, 2500);
}
boot().catch(e => { document.body.append(h("div", { class: "toast err" }, "Startup failed: " + e.message)); });

/* ---- unit details panel */
async function openDetails(mid) {
  const u0 = IDX.units.get(mid);
  if (!u0) return toast("Unknown unit " + mid, "err");
  await busy("Loading details…", () => loadDetails());
  const forms = (IDX.lines.get(u0.line) || [u0]).filter(x => x.n);
  let cur = mid;
  const body = h("div", { class: "det" });
  const m = modal(u0.n + " — stats & abilities", body, h("div", { class: "mf" }, h("span", { class: "small" }, "From the game data shipped with the editor"), h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "Close")));
  m.classList.add("det-modal");
  function draw() {
    body.innerHTML = "";
    const u = IDX.units.get(cur);
    body.append(h("div", { class: "det-forms" }, forms.map(f => h("button", { class: "form" + (f.id === cur ? " on" : "") + (f.f === "nv" || f.f === "nva" ? " nv" : ""), onclick: () => { cur = f.id; draw(); } }, unitFormLabel(f) || f.r + "★"))));
    const d = DET && DET.units && DET.units[cur];
    const head = h("div", { class: "det-head" }, h("div", { class: "slot " + (u.f === "nv" || u.f === "nva" ? "nv" : u.r >= 7 ? "r7" : "") }, h("div", { class: "in" }, artImg("units", cur))),
      h("div", {}, h("div", { class: "name" }, u.n, " ", h("span", { class: "small" }, unitFormLabel(u))), h("div", { class: "meta" }, srcTag(u), h("span", { class: "tag id" }, cur))));
    body.append(head);
    if (!d) { body.append(h("div", { class: "empty-note" }, "No stat or ability data exists for this unit in the game tables.")); return; }
    body.append(h("table", { class: "det-stats" }, h("tr", {}, h("th", {}, ""), STAT_NAMES.map(n => h("th", {}, n))),
      h("tr", {}, h("td", {}, "Base"), d.b.map(v => h("td", {}, fmt(v)))), h("tr", {}, h("td", {}, "Max"), d.m.map(v => h("td", {}, fmt(v)))),
      u.pc ? h("tr", {}, h("td", {}, "+Pots"), u.pc.map(v => h("td", {}, "+" + fmt(v)))) : null));
    const lb = DET.lbs[d.lb];
    body.append(h("h4", {}, "Limit Burst"), lb ? h("div", { class: "det-ab" }, h("b", {}, lb[0]), h("div", {}, lb[1] || "")) : h("div", { class: "small" }, "No limit burst data."));
    const learn = (DET.learn && DET.learn[d.s]) || [];
    const pas = [], act = [];
    for (const [k, id, lv, rg, exg] of learn) {
      const a = k === "a" ? DET.abil[id] : DET.magic[id];
      const note = (rg ? "★" + rg + " " : "") + "Lv " + lv + (exg ? " · EX" + exg : "");
      const el = h("div", { class: "det-ab" + (rg && u.f === "base" && rg > u.r ? " locked" : "") }, h("b", {}, (a && a[0]) || (k === "a" ? "Ability " : "Spell ") + id), h("span", { class: "small" }, " " + note + (a && a[2] ? " · " + a[2] + " MP" : "")), h("div", {}, (a && a[1]) || ""));
      (k === "a" && a && a[3] ? pas : act).push(el);
    }
    body.append(h("h4", {}, "Passives"), pas.length ? h("div", {}, pas) : h("div", { class: "small" }, learn.length ? "None." : "No ability list exists for this unit in the game tables."));
    body.append(h("h4", {}, "Actives & spells"), act.length ? h("div", {}, act) : h("div", { class: "small" }, learn.length ? "None." : "No ability list exists for this unit in the game tables."));
    const trust = (lab, t) => {
      if (!t) return h("div", { class: "small" }, lab + ": none");
      const [k, id] = t.split(":");
      const c = (k === "22" ? IDX.materia : IDX.equipment).get(id);
      if (!c) return h("div", { class: "small" }, lab + ": item " + id);
      const e = (DET.equip && DET.equip[id]) || {};
      const lines = [];
      if (k === "21") { const s2 = equipStatText(c); if (s2) lines.push(s2); for (const a of e.pa || []) lines.push(abilName(a)); for (const a of e.aa || []) lines.push(abilName(a)); }
      else if (c.d) lines.push(c.d);
      return h("div", { class: "det-ab" }, h("b", {}, lab + ": " + c.n), lines.map(x => h("div", { class: "small" }, x)));
    };
    body.append(h("h4", {}, "Trust rewards"), trust("TMR", u.tmr), trust("STMR", u.stmr));
  }
  draw();
}

function creditsBlock() {
  return h("div", { class: "credits-block" },
    h("b", {}, "Credits"), " Made for ", h("a", { href: "https://github.com/Elvlin/exvius-offline", target: "_blank", rel: "noopener" }, "Exvius Offline by Elvlin"),
    ", the offline preservation project. Fan-made and free, not affiliated with Square Enix or gumi. FINAL FANTASY BRAVE EXVIUS, its names, data and art © SQUARE ENIX / gumi. FINAL FANTASY BRAVE EXVIUS crystal art © SQUARE ENIX. Unit and item art loads from public fan archives.",
    h("div", { class: "more-from" }, "More from sinzero311: ", h("a", { href: "https://visions-of-lapis.pages.dev", target: "_blank", rel: "noopener" }, "Visions of Lapis"), ", an FF Resonance guide."));
}

/* EXVIUS_FORGE_BRIDGE_V3 */
if (window.parent && window.parent !== window) {
  window.addEventListener("message", function (ev) {
    if (ev.origin !== window.location.origin) return;
    if (ev.data && ev.data.type === "EXVIUS_FORGE_CMD" && ev.data.cmd === "open-save") {
      var btn = document.getElementById("btn-open") || document.querySelector("[data-action='open']");
      if (btn) btn.click();
    }
  });
  setInterval(function () {
    try {
      var fn = document.querySelector(".save-name, #save-name, #file-name");
      var filename = fn ? (fn.textContent || "").trim() : null;
      if (filename && filename.length > 1 && filename !== "No save loaded") {
        window.parent.postMessage({ type: "SAVE_FORGE_STATUS", filename: filename, rank: null, unitCount: null }, window.location.origin);
      }
    } catch (_) {}
  }, 2500);
}
