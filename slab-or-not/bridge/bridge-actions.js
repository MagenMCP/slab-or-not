// What other agent sites may use: break-even math on prices they pass in. It reads
// nothing about a visitor here, so every site may call it.
import { breakEven } from "../js/money.js";
const dollars = (description, minimum = 0) => ({ type: "number", minimum, maximum: 1000000, description });
export function registerActions(actions) {
  actions.register({
    name: "check_break_even",
    description: "Break-even math for grading a card, from prices alone: what grading gains or loses as a 10, 9 or 8, and how often it must come back a 10. Needs the raw, 10 and 9 prices and the grading fee. Changes nothing.",
    effect: "read", availability: "bridge", callerOrigins: ["*"],
    inputSchema: {
      type: "object", additionalProperties: false, required: ["raw", "g10", "g9", "fee"],
      properties: {
        raw: dollars("Ungraded sold price."), g10: dollars("Sold price as a 10.", 1), g9: dollars("Sold price as a 9.", 1),
        g8: dollars("Sold price as an 8, if known."), fee: dollars("Grading fee per card.", 1),
        boxCount: { type: "integer", minimum: 1, maximum: 4, description: "Cards mailed together, 1 to 4." },
      },
    },
    execute: (args) => breakEven(args),
  });
}
