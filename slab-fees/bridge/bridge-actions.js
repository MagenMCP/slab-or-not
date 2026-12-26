// Other agent sites may read the fee list. It is all public and holds nothing about a visitor.
import { GET_FEES } from "../js/fees.js";
export function registerActions(actions) { actions.register({ ...GET_FEES, availability: "bridge", callerOrigins: ["*"] }); }
