// What the assistant can do on this page. Each action calls the same desk the form uses.
// The three that change the page are marked irreversible so the browser always shows the
// visitor the exact change first, as the spec asks. The visitor can still undo each one.
import { App } from "./js/app.js";
import { breakEven } from "./js/money.js";
import { SURFACE_FLAWS } from "./js/estimate.js";

const none = { type: "object", properties: {}, additionalProperties: false };
const dollars = (description, minimum = 0) => ({ type: "number", minimum, maximum: 1000000, description });

export const BREAK_EVEN = {
  name: "check_break_even",
  description: "Break-even math for any card from prices alone, no scan needed: what grading gains or loses as a 10, 9 or 8, and how often it must come back a 10. Ask for the raw, 10 and 9 prices and the grading fee first. Changes nothing.",
  effect: "read",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["raw", "g10", "g9", "fee"],
    properties: {
      raw: dollars("Ungraded sold price."), g10: dollars("Sold price as a 10.", 1), g9: dollars("Sold price as a 9.", 1),
      g8: dollars("Sold price as an 8, if known."), fee: dollars("Grading fee per card.", 1),
      boxCount: { type: "integer", minimum: 1, maximum: 4, description: "Cards mailed together, 1 to 4." },
    },
  },
  execute: (args) => breakEven(args),
};

const ACTIONS = [
  {
    name: "get_desk",
    description: "Read this page: the card, its six scan measurements, prices, grading fee, rough grade odds, what the camera can't see, and the money result. Call it before answering about this card, and again in each turn that needs it. centering is the larger side's percent (55 means 55/45). whitening is the share of a corner's rim showing white; radius is how round the corner is in mm; null for either means it can't be seen. Has no pictures.",
    effect: "read", inputSchema: none, execute: () => App.page.view(),
  },
  {
    name: "try_what_if",
    description: "Work out the money result with different prices, fee, plan or number of cards mailed together, without changing the page. Leave out what stays the same. Use it for any 'what if' question. Never do this math yourself.",
    effect: "read",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        raw: dollars("Raw price."), g10: dollars("Price as a 10."), g9: dollars("Price as a 9."), g8: dollars("Price as an 8."),
        fee: dollars("Grading fee.", 1), boxCount: { type: "integer", minimum: 1, maximum: 4, description: "Cards mailed together." },
        goal: { type: "string", enum: ["sell", "keep"], description: "Plan for the card." },
      },
    },
    execute: ({ raw, g10, g9, g8, fee, boxCount, goal }) => {
      const prices = Object.fromEntries(Object.entries({ raw, g10, g9, g8 }).filter(([, v]) => v !== undefined));
      const v = App.page.view({ prices, fee, goal, costs: boxCount ? { boxCount } : {} });
      return { changedThePage: false, tried: { ...prices, fee, boxCount, goal }, gradeEstimate: v.gradeEstimate, gradingService: v.gradingService, money: v.money };
    },
  },
  {
    name: "set_card_details",
    description: "Fill in the page's card kind, name, plan or prices. Call it only when the visitor asks or tells you a value for this card. Never put in a price the visitor didn't give. The browser asks them to confirm. Returns the updated page.",
    effect: "irreversible",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["football", "pokemon"], description: "Kind of card." },
        name: { type: "string", maxLength: 80, description: "Card name the visitor gave." },
        goal: { type: "string", enum: ["sell", "keep"], description: "Plan." },
        raw: dollars("Raw sold price."), g10: dollars("Sold price as a 10."), g9: dollars("Sold price as a 9."), g8: dollars("Sold price as an 8."),
      },
    },
    execute: ({ kind, name, goal, ...prices }) => {
      const first = App.page.setPrices(prices);
      return first.ok ? App.page.setCard({ kind, name, goal }) : first;
    },
  },
  {
    name: "set_grading_fee",
    description: "Put one grading service on the page. Call it only when the visitor asks, with numbers from the visitor or from the fee site's answer in this turn. The browser asks them to confirm. Returns the updated page.",
    effect: "irreversible",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["name", "price"],
      properties: {
        name: { type: "string", minLength: 1, maxLength: 40, description: "Service name." },
        price: { type: "number", minimum: 1, maximum: 20000, description: "Fee per card in dollars." },
        maxValue: { type: "number", minimum: 1, maximum: 1000000, description: "Highest card value it covers." },
        days: { type: "string", maxLength: 40, description: "Turnaround in business days, such as 60 to 70." },
        source: { type: "string", maxLength: 80, description: "Where the numbers came from." },
      },
    },
    execute: (args) => App.page.setService(args),
  },
  {
    name: "set_surface",
    description: "Record what the visitor saw on the card's surface under a lamp. Call it only when they tell you. Use none alone for a clean surface. The browser asks them to confirm. Returns the updated page.",
    effect: "irreversible",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["flaws"],
      properties: { flaws: { type: "array", minItems: 1, maxItems: 5, items: { type: "string", enum: Object.keys(SURFACE_FLAWS) }, description: "Flaws the visitor reported." } },
    },
    execute: ({ flaws }) => App.page.setSurface(flaws),
  },
  BREAK_EVEN,
];

export function registerActions(actions) { for (const a of ACTIONS) actions.register(a); }
