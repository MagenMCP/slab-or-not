// The grade-or-not arithmetic. No AI: same inputs, same answer, every time.

export const GRADES = [10, 9, 8, 7, "low"];
/** Starting costs. Each one can be changed on the page. */
export const DEFAULT_COSTS = { sellPercent: 13.25, sellFlat: 0.4, sellShipping: 5, mailOut: 8, mailBack: 19.99, boxCount: 1 };

const cents = (v) => Math.round(v * 100) / 100;

/** The cheapest open service whose value limit covers a price. */
export function serviceFor(value, services) {
  const open = (services || []).filter((s) => !s.membersOnly).sort((a, b) => a.price - b.price);
  return open.find((s) => s.maxValue >= value) || open[open.length - 1] || null;
}

/**
 * Compare selling (or keeping) the card raw with grading it first.
 *
 * odds: share per grade. prices: raw, g10, g9 and optional g8. service: the chosen grading
 * service. services: the full list, used when a high grade pushes the card over the limit.
 */
export function compare({ odds, prices, service, services, costs, goal }) {
  const need = [];
  if (!(prices.raw >= 0)) need.push("raw price");
  if (!(prices.g10 > 0)) need.push("price as a 10");
  if (!(prices.g9 > 0)) need.push("price as a 9");
  if (!service) need.push("grading fee");
  if (need.length) return { ready: false, need };
  const selling = goal !== "keep";
  const keepOf = (price) => (selling ? Math.max(0, price * (1 - costs.sellPercent / 100) - costs.sellFlat - costs.sellShipping) : price);
  const mail = (costs.mailOut + costs.mailBack) / Math.max(1, costs.boxCount);
  const rawNet = keepOf(prices.raw);
  const priceOf = (g) => (g === 10 ? prices.g10 : g === 9 ? prices.g9 : g === 8 && prices.g8 > 0 ? prices.g8 : prices.raw);
  const rows = GRADES.map((g) => {
    const price = priceOf(g);
    let fee = service.price, bumped = null;
    if (service.maxValue && price > service.maxValue) {
      const next = serviceFor(price, services);
      if (next && next.price > fee) { fee = next.price; bumped = next.name; }
    }
    const net = keepOf(price) - fee - mail;
    return { grade: g, price, assumed: g === 7 || g === "low" || (g === 8 && !(prices.g8 > 0)), fee, bumped, net: cents(net), gain: cents(net - rawNet) };
  });
  const paying = rows.filter((r) => r.gain > 0);
  let lowestGoodGrade = null;
  for (const r of rows) { if (r.gain > 0) lowestGoodGrade = r.grade; else break; }
  const out = { ready: true, rawNet: cents(rawNet), mail: cents(mail), rows, lowestGoodGrade, everPays: paying.length > 0, selling, totalCost: cents(service.price + mail) };
  if (!odds) return { ...out, verdict: null };
  const average = rows.reduce((s, r) => s + (odds[r.grade] || 0) * r.gain, 0);
  const rest = rows.slice(1), restOdds = rest.reduce((s, r) => s + (odds[r.grade] || 0), 0);
  const restGain = restOdds > 0 ? rest.reduce((s, r) => s + (odds[r.grade] || 0) * r.gain, 0) / restOdds : rows[1].gain;
  const ten = rows[0].gain;
  const tenNeeded = restGain >= 0 ? 0 : ten <= 0 ? null : Math.round((-restGain / (ten - restGain)) * 1000) / 1000;
  const chanceOfLoss = rows.reduce((s, r) => s + (r.gain < 0 ? odds[r.grade] || 0 : 0), 0);
  const margin = Math.max(10, out.totalCost * 0.15);
  const verdict = average > margin ? "grade" : average < 0 ? "raw" : "close";
  return { ...out, average: cents(average), tenNeeded, chanceOfLoss: Math.round(chanceOfLoss * 1000) / 1000, margin: cents(margin), verdict };
}

/** Break-even without a scan: how often must the card come back a 10, if every miss is a 9? */
export function breakEven({ raw, g10, g9, g8, fee, boxCount = 1 }) {
  const m = compare({ odds: null, prices: { raw, g10, g9, g8: g8 || null }, service: { name: "fee", price: fee, maxValue: null }, services: null, costs: { ...DEFAULT_COSTS, boxCount }, goal: "sell" });
  if (!m.ready) return { ok: false, reason: `Still needed: ${m.need.join(", ")}.` };
  const [ten, nine] = [m.rows[0].gain, m.rows[1].gain];
  return {
    ok: true, gainAsA10: ten, gainAsA9: nine, gainAsAn8: m.rows[2].gain, lowestGradeThatPays: m.lowestGoodGrade,
    chanceOfTenNeededIfMissesAre9s: nine >= 0 ? 0 : ten <= 0 ? "never pays" : Math.round((-nine / (ten - nine)) * 1000) / 1000,
    countsIn: `$${fee} fee, $${m.mail} mail, 13.25% plus $0.40 selling fee, $5 shipping`,
  };
}
