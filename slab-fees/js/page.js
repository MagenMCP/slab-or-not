import { loadFees, pickService } from "./fees.js";
const usd = (v) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0 });
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const data = await loadFees(), body = document.querySelector("#rows"), input = document.querySelector("#value"), out = document.querySelector("#fit");
const el = (tag, text, ...kids) => { const n = document.createElement(tag); n.append(text, ...kids); return n; };
for (const s of data.services) {
  const row = el("div", ""); row.className = "service"; row.dataset.name = s.name;
  row.append(el("div", "", el("b", s.name), ...(s.rules ? [el("small", s.rules)] : [])), el("b", usd(s.price)), el("span", `card up to ${usd(s.maxValue)}`), el("span", `${s.days} days`));
  body.append(row);
}
document.querySelector("#dated").textContent = `Checked ${day(data.checked)}`;
const show = () => {
  const v = Number(input.value), s = input.value === "" ? null : pickService(data.services, v);
  for (const r of body.children) r.toggleAttribute("data-fit", Boolean(s) && r.dataset.name === s.name);
  out.replaceChildren(...(input.value === "" ? [] : s ? [el("b", `${s.name}, ${usd(s.price)}`), `About ${s.days} business days.`] : [el("b", "Ask the grader"), "Over $10,000, the price depends on the card's value."]));
};
input.addEventListener("input", show); show();
