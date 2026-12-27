// The page: connects the scanner, the form and the answer to the desk.
import { Desk } from "./desk.js";
import { Scanner, STATION_NAMES } from "./scanner.js";
import { STATIONS, SURFACE_FLAWS } from "./estimate.js";
import { centering, RECT_PX_PER_MM } from "./vision.js";
import { FEE_SITE } from "./partner.js";
import { DEMO_CARDS, renderFrame } from "./synth-card.js";
import { openTab } from "../shore/shore.js";

const $ = (s) => document.querySelector(s);
const usd = (v) => (v < 0 ? "−" : "") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
const round = (v) => (v < 0 ? "−" : "") + "$" + Math.round(Math.abs(v)).toLocaleString("en-US");
const pct = (v) => (v > 0.95 ? "over 95%" : v > 0 && v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
const signed = (v) => (v > 0 ? "+" : "") + round(v);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export class App {
  static page = null;
  static async loadFees() {
    const res = await fetch(`${FEE_SITE}/fees.json`, { credentials: "omit" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return App.page.setServices(data.services, { source: "Slab Fees", checked: data.checked });
  }
}

function paint(canvas, img) {
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext("2d").putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
}

// Saving an AI key reloads the page, so the desk and its small pictures are kept in this
// browser tab until it closes. Nothing is sent anywhere.
const KEEP = "slab-or-not";
function keepable(img) {
  const full = document.createElement("canvas"); paint(full, img);
  const small = document.createElement("canvas"), k = Math.min(1, 420 / img.width);
  small.width = Math.round(img.width * k); small.height = Math.round(img.height * k);
  small.getContext("2d").drawImage(full, 0, 0, small.width, small.height);
  return small.toDataURL("image/jpeg", 0.8);
}
async function reopen(url, station) {
  const img = new Image(); img.src = url; await img.decode();
  // Whole cards go back to 10 pixels per mm, so the border lines land in the right place.
  const whole = station === "front" || station === "back", c = document.createElement("canvas");
  c.width = whole ? 630 : img.naturalWidth; c.height = whole ? 880 : img.naturalHeight;
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.getContext("2d").getImageData(0, 0, c.width, c.height);
}

async function startPage() {
  const desk = new Desk(), pictures = {}, small = {};
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEEP));
    if (kept) {
      for (const s of STATIONS) if (kept.desk.scans[s] && String(kept.small[s]).startsWith("data:image/jpeg")) { pictures[s] = await reopen(kept.small[s], s); small[s] = kept.small[s]; } else delete kept.desk.scans[s];
      desk.restore(kept.desk);
    }
  } catch { for (const s of STATIONS) delete pictures[s]; }
  const keep = () => { try { sessionStorage.setItem(KEEP, JSON.stringify({ desk: desk.save(), small })); } catch { /* Works without it. */ } };
  App.page = desk;
  const form = $("#desk-form");

  const scanner = new Scanner({
    canvas: $("#view"), outline: $("#outline"), status: $("#scan-status"),
    onScan(station, result, picture) {
      pictures[station] = picture; small[station] = keepable(picture);
      desk.setScan(station, result);
      return STATIONS.find((s) => !desk.scans[s]) || null;
    },
    onState(s) { $("#stage").dataset.mode = s.mode; drawScan(desk, s); },
  });
  const showStage = () => { openTab("scan"); $("#stage").scrollIntoView({ block: "nearest" }); };

  const fresh = () => { for (const s of STATIONS) { delete pictures[s]; delete small[s]; } desk.clearScans(); };
  $("#start").onclick = () => {
    if (desk.demo || STATIONS.every((s) => desk.scans[s])) { const was = desk.demo; fresh(); if (was) { desk.setPrices({ raw: null, g10: null, g9: null, g8: null }); desk.setCard({ name: "" }); } }
    scanner.start(STATIONS.find((s) => !desk.scans[s]) || "front");
    showStage();
  };
  $("#rescan").onclick = () => $("#start").click();
  $("#stop").onclick = () => { scanner.stop(); scanner.say(""); };
  $("#next").onclick = () => openTab(desk.answer().money.ready ? "answer" : "prices", true);
  const demo = async (key) => {
    showStage();
    fresh();
    desk.setCard({ kind: "pokemon", name: "Comet Runner (made-up card)", goal: "sell" });
    desk.setPrices({ raw: 60, g10: 320, g9: 110, g8: 70 });
    desk.demo = true;
    if (!desk.services) getFees();
    await scanner.demo(key);
  };
  $("#demo-clean").onclick = () => demo("clean");
  $("#demo-worn").onclick = () => demo("worn");
  for (const b of document.querySelectorAll(".shot")) b.onclick = () => {
    if (desk.demo) return;
    if (scanner.mode === "live") scanner.goTo(b.dataset.station); else scanner.start(b.dataset.station);
    showStage();
  };
  // The camera stops when someone moves to another tab.
  addEventListener("tab", (e) => {
    if (e.detail !== "scan" && ["live", "starting"].includes(scanner.mode)) $("#stop").click();
    if (e.detail === "prices" && !desk.services) getFees();
  });

  // Form. The assistant can change the same values, so the form always redraws from the desk.
  const problem = (r) => { $("#form-error").textContent = r.ok ? "" : r.reason; };
  form.onsubmit = (e) => e.preventDefault();
  form.oninput = (e) => {
    const { name, value } = e.target;
    if (["kind", "goal", "name"].includes(name)) problem(desk.setCard({ [name]: value }));
    else if (["raw", "g10", "g9", "g8"].includes(name)) problem(desk.setPrices({ [name]: value === "" ? null : Number(value) }));
    else if (name in desk.costs && value !== "") problem(desk.setCosts({ [name]: Number(value) }));
    else if (e.target.id === "typed-fee") {
      if (value === "") { desk.picked = null; desk.changed(); } else problem(desk.setService({ name: "Typed fee", price: Number(value) }));
    } else if (e.target.id === "service") {
      $("#typed-fee").value = "";
      if (value) problem(desk.setService({ name: value })); else { desk.picked = null; desk.changed(); }
    }
  };
  $("#surface").oninput = (e) => {
    const on = [...document.querySelectorAll("#surface input:checked")].map((i) => i.value);
    desk.setSurface(!on.length ? null : e.target.value === "none" && e.target.checked ? ["none"] : on.filter((f) => f !== "none"));
  };
  $("#surface").append(...Object.entries(SURFACE_FLAWS).map(([value, f]) => el("label", {}, el("input", { type: "checkbox", value }), " " + f.label)));
  $("#fee-site").href = `${FEE_SITE}/`;
  const getFees = async () => {
    try { const r = await App.loadFees(); $("#fee-status").textContent = r.ok ? "" : r.reason; }
    catch { $("#fee-status").textContent = "Couldn't reach the fee site. Type a fee below."; }
  };
  $("#get-fees").onclick = getFees;
  if (!$("#prices").hidden && !desk.services) getFees();

  desk.onChange(() => { drawForm(desk, form); drawShots(desk, pictures); drawNudge(desk); drawScan(desk, scanner); drawAnswer(desk); keep(); });
  desk.changed();
  if (!Object.keys(desk.scans).length) {
    // Before the first scan, the screen shows a made-up card with what gets checked.
    const hello = renderFrame(DEMO_CARDS.clean, "front");
    scanner.ctx.putImageData(new ImageData(hello.data, hello.width, hello.height), 0, 0);
  }
}

/** The Scan tab has four faces: nothing yet, scanning, paused, and done. */
function drawScan(desk, scanner) {
  const done = STATIONS.filter((s) => desk.scans[s]).length, busy = scanner.mode !== "idle", live = scanner.mode === "live" || scanner.mode === "starting";
  const state = busy ? "busy" : done === 6 ? "done" : done ? "paused" : "hello";
  $("#scan").dataset.state = state;
  $("#stage").toggleAttribute("data-idle", !busy); if (!busy) $("#stage").dataset.idle = state;
  document.body.toggleAttribute("data-camera", live);
  $("#start").hidden = busy; $("#stop").hidden = !live;
  $("#start").textContent = state === "paused" ? "Keep scanning" : "Scan my card";
  for (const n of document.querySelectorAll(".sample")) n.hidden = state !== "hello";
  $("#intro").hidden = state === "done"; $("#result").hidden = state !== "done";
  $("#intro h1").textContent = busy ? `${STATION_NAMES[scanner.station]}` : state === "paused" ? `${done} of 6 done` : "Is your card worth grading?";
  $("#intro .lead").textContent = busy ? (live ? "It takes the shot by itself once the card is lined up and still." : "Checking a made-up card, the same way as a real one.") : state === "paused" ? "Pick up where you stopped, or tap a box to redo it." : "Point your camera at a football or Pokémon card. We check its condition, then do the money math.";
  $("#step").textContent = busy ? `${STATIONS.indexOf(scanner.station) + 1} of 6` : "";
  document.querySelector('[aria-controls="scan"]').toggleAttribute("data-done", done === 6);
  for (const b of document.querySelectorAll(".shot")) b.toggleAttribute("data-now", busy && b.dataset.station === scanner.station);
  if (state === "done") {
    const { est, money } = desk.answer();
    $("#grade").textContent = est.likely === "low" ? "≤6" : est.likely;
    $("#grade-line").textContent = `Chance of a 10: ${pct(est.odds[10])}.${est.surfaceChecked ? "" : " The camera can't see fine scratches, so check below."}`;
    $("#next").textContent = money.ready ? "See the answer" : "Next: prices";
  }
}

function drawForm(desk, form) {
  const put = (name, v) => { const i = form.elements[name]; if (i && i !== document.activeElement) i.value = v ?? ""; };
  form.elements.kind.value = desk.card.kind; form.elements.goal.value = desk.card.goal;
  put("name", desk.card.name);
  $("#card-name").textContent = desk.card.name;
  for (const [k, v] of Object.entries({ ...desk.prices, ...desk.costs })) put(k, v);
  // Links to finished eBay sales for this card. They open only when someone taps them.
  for (const a of form.querySelectorAll("[data-sold]")) {
    if (desk.card.name && !desk.demo) a.href = `https://www.ebay.com/sch/i.html?${new URLSearchParams({ _nkw: `${desk.card.name} ${a.dataset.sold}`.trim(), LH_Sold: "1", LH_Complete: "1" })}`;
    else a.removeAttribute("href");
  }
  for (const i of document.querySelectorAll("#surface input")) i.checked = Boolean(desk.surface?.includes(i.value));
  const select = $("#service");
  if (desk.services && select.dataset.from !== JSON.stringify(desk.services)) {
    select.dataset.from = JSON.stringify(desk.services);
    select.replaceChildren(el("option", { value: "", textContent: "Pick for me" }), ...desk.services.map((s) => el("option", { value: s.name, textContent: `${s.name}, ${usd(s.price)}${s.membersOnly ? " (members)" : ""}` })));
    select.disabled = false;
  }
  if (desk.services) select.value = desk.services.some((s) => s === desk.picked) ? desk.picked.name : "";
  const { service, money } = desk.answer(), listed = desk.feeInfo && desk.services?.includes(service);
  $("#fee-big").textContent = service ? usd(service.price) : "No fee yet";
  $("#fee-line").textContent = service ? `to grade it, ${service.name}${service.days ? `, about ${service.days} business days` : ""}${listed ? `. Checked ${desk.feeInfo.checked}` : service.source ? `. From ${service.source}` : ""}` : "Getting it from Slab Fees";
  $("#get-fees").hidden = Boolean(service);
  document.querySelector('[aria-controls="prices"]').toggleAttribute("data-done", money.ready);
}

const cornerWord = (w) => (w === null ? "can't tell" : w < 0.05 ? "clean" : w < 0.18 ? "a bit white" : w < 0.4 ? "white" : "very white");
const share = (v) => (v === null ? "" : `${Math.round(Math.max(v, 100 - v))}/${Math.round(Math.min(v, 100 - v))}`);
function drawShots(desk, pictures) {
  for (const box of document.querySelectorAll(".shot")) {
    const s = box.dataset.station, scan = desk.scans[s], canvas = box.querySelector("canvas"), word = box.querySelector("small");
    box.toggleAttribute("data-done", Boolean(scan)); box.dataset.tone = "";
    if (!scan) { canvas.width = canvas.height = 1; word.textContent = ""; continue; }
    paint(canvas, pictures[s]);
    if (scan.centering) {
      const c = canvas.getContext("2d"), mm = RECT_PX_PER_MM, b = scan.borders;
      c.strokeStyle = "#ff5a1f"; c.lineWidth = 9;
      const line = (x0, y0, x1, y1) => { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
      if (b.left) line(b.left * mm, 0, b.left * mm, canvas.height);
      if (b.right) line(canvas.width - b.right * mm, 0, canvas.width - b.right * mm, canvas.height);
      if (b.top) line(0, b.top * mm, canvas.width, b.top * mm);
      if (b.bottom) line(0, canvas.height - b.bottom * mm, canvas.width, canvas.height - b.bottom * mm);
      word.textContent = scan.centering.worst === null ? "no border" : share(scan.centering.worst);
      if (scan.centering.worst !== null) box.dataset.tone = scan.centering.worst <= (s === "front" ? 56 : 76) ? "good" : "bad";
    } else { word.textContent = cornerWord(scan.whitening); if (scan.whitening !== null) box.dataset.tone = scan.whitening < 0.05 ? "good" : "bad"; }
  }
}

function drawNudge(desk) {
  const box = $("#nudge"), rows = $("#nudge-rows");
  const sides = ["front", "back"].filter((s) => desk.scans[s]);
  box.hidden = !sides.length;
  if (rows.contains(document.activeElement)) return;
  rows.replaceChildren(...sides.map((side) => el("fieldset", {}, el("legend", { textContent: STATION_NAMES[side] }),
    ...["left", "right", "top", "bottom"].map((edge) => {
      const input = el("input", { type: "range", min: 0.5, max: 12, step: 0.1 });
      input.value = desk.scans[side].borders[edge] ?? 3;
      input.oninput = () => {
        const scan = desk.scans[side], borders = { ...scan.borders, [edge]: Number(input.value) };
        desk.setScan(side, { ...scan, borders, centering: centering(borders), adjustedByHand: true });
      };
      return el("label", {}, edge[0].toUpperCase() + edge.slice(1), input);
    }))));
}

function drawAnswer(desk) {
  const { est, money, service } = desk.answer(), ready = est.ready && money.ready;
  $("#wait").hidden = ready; $("#ready").hidden = !ready;
  document.querySelector('[aria-controls="answer"]').toggleAttribute("data-done", ready);
  if (!ready) {
    const left = est.missing.length, need = money.ready ? [] : money.need, link = (tab, textContent) => { const b = el("button", { className: "btn", textContent }); b.dataset.open = tab; return b; };
    $("#answer-need").textContent = `Still needed: ${[left ? `${left} scan${left > 1 ? "s" : ""}` : "", ...need.map((n) => `the ${n}`)].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1")}.`;
    $("#need-buttons").replaceChildren(...[left ? link("scan", "Go to Scan") : "", need.length ? link("prices", "Go to Prices") : ""].filter(Boolean));
    return;
  }
  const loses = Math.round(money.chanceOfLoss * 100), sell = money.selling, big = $("#answer-big");
  $("#answer-title").textContent = money.verdict === "grade" ? (loses > 50 ? "Grade it, but it's a gamble" : "Grade it") : money.verdict === "raw" ? (sell ? "Sell it as it is" : "Don't grade it") : "Too close to call";
  big.textContent = signed(money.average); big.className = `big ${money.average > 0 ? "up" : "down"}`;
  $("#answer-line").replaceChildren(el("span", { textContent: money.average > 0 ? "what grading adds, on average" : "what grading costs you, on average" }), el("span", { textContent: `loses money ${loses} times in 100` }));
  const low = money.lowestGoodGrade, stat = (value, text) => el("p", {}, el("b", { textContent: value }), text);
  $("#stats").replaceChildren(stat(est.likely === "low" ? "≤6" : est.likely, "likely grade"), stat(low ? (low === "low" ? "Any" : low === 10 ? "10" : `${low}+`) : "None", "grade you need"), stat(pct(est.odds[10]), "chance of a 10"), stat(usd(money.totalCost), "to grade it"));

  // One bar for each grade: how much more or less you'd end up with than not grading.
  $("#bars-title").textContent = sell ? "What you gain or lose at each grade, next to selling it now" : "What it adds or takes away at each grade";
  const most = Math.max(...money.rows.map((r) => r.gain), 0), least = Math.min(...money.rows.map((r) => r.gain), 0), room = 56, size = 100 - room * 100 / 150, span = most - least || 1;
  const zero = room / 2 * 100 / 150 + (most / span) * size;
  $("#bars").replaceChildren(...money.rows.map((r) => {
    const h = (Math.abs(r.gain) / span) * size, bar = el("i", { className: r.gain < 0 ? "neg" : "" }), value = el("span", { textContent: signed(r.gain), className: r.gain < 0 ? "down" : "up" }), plot = el("div", { className: "plot" }, bar, value);
    plot.style.setProperty("--zero", `${zero}%`);
    bar.style.height = `${h}%`; bar.style.top = `${r.gain < 0 ? zero : zero - h}%`;
    value.style.top = r.gain < 0 ? `calc(${zero + h}% + 6px)` : `calc(${zero - h}% - 25px)`;
    const box = el("div", { className: r.grade === est.likely ? "top-odds" : "" }, plot, el("b", { textContent: r.grade === "low" ? "≤6" : r.grade }), `${pct(est.odds[r.grade])}`);
    if (r.bumped) box.title = `Includes a bump to ${r.bumped}, ${usd(r.fee)}`; else if (r.assumed) box.title = "Assumes it sells at the not-graded price";
    return box;
  }));

  const tile = (name, value, tone = "") => el("div", { className: "tile" }, name, el("b", { textContent: value, className: tone }));
  const f = desk.scans.front.centering.worst, k = desk.scans.back.centering.worst, corners = est.notes.filter((n) => n.part === "Corner").length, edge = est.notes.find((n) => n.part === "Edges"), surface = est.notes.find((n) => n.part === "Surface");
  $("#findings").replaceChildren(
    tile("Front centering", f === null ? "No border" : share(f), f === null ? "" : f <= 56 ? "up" : "down"), tile("Back centering", k === null ? "No border" : share(k), k === null ? "" : k <= 76 ? "up" : "down"),
    tile("Corners", corners ? `${corners} worn` : "Clean", corners ? "down" : "up"), tile("Edges", edge ? (edge.cost ? "Chipped" : "Clean") : "Can't tell", edge ? (edge.cost ? "down" : "up") : ""),
    tile("Surface", surface ? (surface.cost ? "Flawed" : "Clean") : "Not checked", surface ? (surface.cost ? "down" : "up") : ""));
  $("#limits").replaceChildren(...est.limits.map((t) => el("li", { textContent: t })), el("li", { textContent: `This counts ${usd(service.price)} for grading and ${usd(money.mail)} for mail${sell ? ", plus selling costs" : ""}.` }),
    ...(money.rows.some((r) => r.assumed) ? [el("li", { textContent: "Low grades are assumed to sell for the not-graded price." })] : []), ...(money.tenNeeded > 0 ? [el("li", { textContent: `To break even you'd need about a ${Math.round(money.tenNeeded * 100)}% chance of a 10.` })] : []));
}

if (typeof document !== "undefined" && document.querySelector("#desk-form")) await startPage();
