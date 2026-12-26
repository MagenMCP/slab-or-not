import { loadFees, pickService } from "./fees.js";
const usd = (v) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0 });
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const data = await loadFees(), body = document.querySelector("#rows"), input = document.querySelector("#value"), out = document.querySelector("#fit");
for (const s of data.services) {
  const row = body.insertRow(); row.dataset.name = s.name;
  const name = document.createElement("th"); name.scope = "row"; name.textContent = s.name;
  if (s.rules) name.append(Object.assign(document.createElement("small"), { textContent: s.rules }));
  row.append(name);
  for (const v of [usd(s.price), `up to ${usd(s.maxValue)}`, s.days]) row.insertCell().textContent = v;
}
document.querySelector("#dated").textContent = `Prices dated ${day(data.pricesDated)}. We checked them ${day(data.checked)}.`;
const show = () => {
  const v = Number(input.value), s = input.value === "" ? null : pickService(data.services, v);
  for (const r of body.rows) r.toggleAttribute("data-fit", Boolean(s) && r.dataset.name === s.name);
  out.textContent = input.value === "" ? "" : s ? `${s.name}, ${usd(s.price)}. Expect ${s.days} business days.` : "Over $10,000, the grader sets the price by the card's value.";
};
input.addEventListener("input", show); show();
