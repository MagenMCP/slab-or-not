// Points both sites at their public addresses, then rebuilds the agent files.
//   node set-urls.mjs https://main-site.example/ https://fee-site.example/ path/to/agentic-web
import { readFileSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { join, dirname } from "node:path"; import { fileURLToPath } from "node:url";
const [main, fee, kit] = process.argv.slice(2);
if (!kit) { console.error("Usage: node set-urls.mjs <main site URL> <fee site URL> <agentic-web folder>"); process.exit(1); }
const here = dirname(fileURLToPath(import.meta.url)), clean = (u) => new URL(u.endsWith("/") ? u : u + "/").href.replace(/\/$/, "");
const A = clean(main), B = clean(fee), edit = (f, fn) => { const p = join(here, f), s = readFileSync(p, "utf8"); writeFileSync(p, fn(s)); };
if (new URL(A).origin === new URL(B).origin) console.warn("Both sites share one origin, so visitors won't get a consent card. Use two hosts.");
const old = /FEE_SITE = "([^"]+)"/.exec(readFileSync(join(here, "slab-or-not/js/partner.js"), "utf8"))[1];
edit("slab-or-not/js/partner.js", (s) => s.replace(old, B));
edit("slab-or-not/slab_or_not.hocon", (s) => s.replaceAll(`${old}/slab_fees`, `${B}/slab_fees`));
edit("slab-or-not/index.html", (s) => s.replace(`${old}/`, `${B}/`));
edit("slab-or-not/agent-manifest.json", (s) => { const m = JSON.parse(s); m.allowed_peers = [new URL(B).origin]; return JSON.stringify(m, null, 2); });
edit("slab-fees/index.html", (s) => s.replace(/(id="home" href=")[^"]+/, `$1${A}/`));
for (const [d, n] of [["slab-or-not", "slab_or_not"], ["slab-fees", "slab_fees"]]) execFileSync("node", [join(kit, "skills/agentify-website/scripts/build_network.mjs"), join(here, d, `${n}.hocon`), "--manifest", join(here, d, "agent-manifest.json")], { stdio: "inherit" });
