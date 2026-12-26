// The fee list and the one rule this site has: which service covers a card's value.
export const FEES_URL = new URL("../fees.json", import.meta.url).href;
export async function loadFees() {
  const res = await fetch(FEES_URL);
  if (!res.ok) throw new Error(`Fee list: HTTP ${res.status}`);
  return res.json();
}
export function pickService(services, value) {
  return services.filter((s) => !s.membersOnly && s.maxValue >= value).sort((a, b) => a.price - b.price)[0] || null;
}
export async function getFees({ cardValue } = {}) {
  const data = await loadFees(), out = { ok: true, ...data };
  if (cardValue !== undefined) {
    const s = pickService(data.services, cardValue);
    out.bestFit = s ? { forCardWorth: cardValue, ...s } : { forCardWorth: cardValue, reason: "Over $10,000, the grader prices the card by its value. Ask the grader." };
  }
  return out;
}
export const GET_FEES = {
  name: "get_fees",
  description: "Read the grading fees, value limits, turnaround and the dates they were checked. Pass cardValue in dollars to also get the cheapest open service that covers it. Changes nothing. Call it before answering about any fee.",
  effect: "read",
  inputSchema: { type: "object", additionalProperties: false, properties: { cardValue: { type: "number", minimum: 0, maximum: 1000000, description: "What the card could be worth once graded, in dollars." } } },
  execute: getFees,
};
