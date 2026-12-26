// Everything on the desk right now: the card, its scans, the prices and the answer.
// The page's own controls and the assistant both change it through these methods.
import { estimate, STATIONS, SURFACE_FLAWS } from "./estimate.js";
import { FEE_SITE } from "./partner.js";
import { compare, DEFAULT_COSTS, serviceFor } from "./money.js";

const PRICE_KEYS = ["raw", "g10", "g9", "g8"];
const refuse = (reason, field) => ({ ok: false, reason, field });

export class Desk {
  constructor() { this.listeners = []; this.reset(false); }

  reset(tell = true) {
    this.card = { kind: "football", name: "", goal: "sell" };
    this.prices = { raw: null, g10: null, g9: null, g8: null };
    this.scans = {};
    this.surface = null;
    this.costs = { ...DEFAULT_COSTS };
    this.services = this.services || null;
    this.feeInfo = this.feeInfo || null;
    this.picked = null;
    this.demo = false;
    if (tell) this.changed();
  }
  onChange(fn) { this.listeners.push(fn); }
  changed() { for (const fn of this.listeners) fn(this); }

  /** What survives a reload in this tab. Pictures are kept by the page, not here. */
  save() { return { card: this.card, prices: this.prices, scans: this.scans, surface: this.surface, costs: this.costs, services: this.services, feeInfo: this.feeInfo, picked: this.picked, demo: this.demo }; }
  restore(s) {
    if (!s || typeof s !== "object" || !s.card || !s.prices || !s.scans) return;
    const listed = s.picked && (s.services || []).find((x) => x.name === s.picked.name && x.price === s.picked.price);
    Object.assign(this, { card: { ...this.card, ...s.card }, prices: { ...this.prices, ...s.prices }, scans: s.scans, surface: s.surface || null, costs: { ...this.costs, ...s.costs }, services: s.services || null, feeInfo: s.feeInfo || null, picked: listed || s.picked || null, demo: Boolean(s.demo) });
  }

  setCard({ kind, name, goal }) {
    if (kind !== undefined && !["football", "pokemon"].includes(kind)) return refuse("Pick football or Pokémon.", "kind");
    if (goal !== undefined && !["sell", "keep"].includes(goal)) return refuse("Pick sell or keep.", "goal");
    if (name !== undefined && String(name).length > 80) return refuse("Keep the card name under 80 characters.", "name");
    if (kind !== undefined) this.card.kind = kind;
    if (goal !== undefined) this.card.goal = goal;
    if (name !== undefined) this.card.name = String(name).trim();
    this.changed();
    return { ok: true, ...this.view() };
  }
  setPrices(next) {
    for (const key of PRICE_KEYS) {
      const v = next[key];
      if (v === undefined || v === null) continue;
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e6) return refuse("Prices must be between $0 and $1,000,000.", key);
    }
    for (const key of PRICE_KEYS) if (next[key] !== undefined) this.prices[key] = next[key];
    this.changed();
    return { ok: true, ...this.view() };
  }
  setCosts(next) {
    const max = { sellPercent: 60, sellFlat: 50, sellShipping: 500, mailOut: 500, mailBack: 500, boxCount: 4 };
    for (const [key, v] of Object.entries(next)) {
      if (!(key in max)) return refuse("Unknown cost.", key);
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max[key]) return refuse(`That should be between 0 and ${max[key]}.`, key);
      if (key === "boxCount" && (v < 1 || v % 1)) return refuse("Cards in the box must be 1 to 4.", key);
    }
    Object.assign(this.costs, next);
    this.changed();
    return { ok: true, ...this.view() };
  }
  /** A whole fee list, such as the one the fee site publishes. */
  setServices(list, info) {
    const good = Array.isArray(list) && list.length > 0 && list.length <= 20 && list.every((s) => s && typeof s.name === "string" && s.name.length <= 40
      && s.price > 0 && s.price < 20000 && s.maxValue > 0 && s.maxValue <= 1e6);
    if (!good) return refuse("That fee list doesn't look right, so nothing changed.", "services");
    this.services = list.map((s) => ({ name: s.name, price: s.price, maxValue: s.maxValue, days: String(s.days || "").slice(0, 40), membersOnly: Boolean(s.membersOnly) }));
    this.feeInfo = { source: String(info.source || "").slice(0, 80), checked: String(info.checked || "").slice(0, 20) };
    this.picked = null;
    this.changed();
    return { ok: true, ...this.view() };
  }
  /** One service: a name from the list, or a price someone typed or a partner site gave. */
  setService({ name, price, maxValue, days, source }) {
    const listed = (this.services || []).find((s) => s.name.toLowerCase() === String(name || "").toLowerCase());
    if (price === undefined && listed) this.picked = listed;
    else {
      if (typeof price !== "number" || !(price > 0) || price > 20000) return refuse("Give the grading fee in dollars.", "price");
      if (maxValue !== undefined && !(maxValue > 0)) return refuse("The value limit must be above zero.", "maxValue");
      this.picked = { name: String(name || "Typed fee").slice(0, 40), price, maxValue: maxValue || null, days: String(days || "").slice(0, 40), source: String(source || "").slice(0, 80) };
    }
    this.changed();
    return { ok: true, ...this.view() };
  }
  setSurface(flaws) {
    if (flaws !== null) {
      if (!Array.isArray(flaws) || !flaws.length || flaws.some((f) => !Object.hasOwn(SURFACE_FLAWS, f))) return refuse("Pick from the listed surface flaws.", "flaws");
      if (flaws.includes("none") && flaws.length > 1) return refuse("Choose either clean or the flaws you saw.", "flaws");
    }
    this.surface = flaws ? [...new Set(flaws)] : null;
    this.changed();
    return { ok: true, ...this.view() };
  }
  setScan(station, result) { this.scans[station] = result; this.changed(); }
  clearScans() { this.scans = {}; this.surface = null; this.demo = false; this.changed(); }

  estimate() { return estimate({ kind: this.card.kind, scans: this.scans, surface: this.surface }); }
  service(est) {
    if (this.picked) return this.picked;
    if (!this.services) return null;
    const p = this.prices, likely = est.ready ? est.likely : 9;
    const value = likely === 10 ? p.g10 : likely === 9 ? p.g9 : likely === 8 ? p.g8 || p.raw : p.raw;
    return serviceFor(value || 0, this.services);
  }
  /** The full answer. what overrides prices or the service for a what-if, changing nothing. */
  answer(what = {}) {
    const est = this.estimate();
    const prices = { ...this.prices, ...(what.prices || {}) };
    let service = this.service(est);
    if (what.service) service = (this.services || []).find((s) => s.name === what.service) || service;
    if (what.fee) service = { name: "What-if fee", price: what.fee, maxValue: null };
    const money = compare({ odds: est.ready ? est.odds : null, prices, service, services: this.services, costs: { ...this.costs, ...(what.costs || {}) }, goal: what.goal || this.card.goal });
    return { est, service, money };
  }
  /** Plain data for the assistant. Never includes a picture. */
  view(what) {
    const { est, service, money } = this.answer(what);
    const scans = {};
    for (const s of STATIONS) scans[s] = this.scans[s] ? { ...this.scans[s] } : "not scanned yet";
    return {
      card: { ...this.card }, demoCard: this.demo, pricesInDollars: { ...this.prices },
      scans, surfaceReported: this.surface || "not checked yet", scansStillNeeded: est.missing,
      gradeEstimate: est.ready ? { oddsByGrade: est.odds, mostLikely: est.likely, centeringCapsGradeAt: est.ceiling, findings: est.notes.map((n) => `${n.part}: ${n.text}`), cannotSee: est.limits } : "needs all six scans",
      gradingService: service || "no fee yet", feeSiteLink: `${FEE_SITE}/`, feeListFrom: this.feeInfo || "no fee list loaded",
      costs: { ...this.costs },
      money: money.ready ? { verdict: money.verdict || "needs all six scans", averageGainFromGrading: money.average, lowestGradeThatPays: money.lowestGoodGrade, chanceOfTenNeededToBreakEven: money.tenNeeded, chanceGradingLosesMoney: money.chanceOfLoss, rawTakeHome: money.rawNet, mailPerCard: money.mail, byGrade: money.rows } : { stillNeeded: money.need },
    };
  }
}
