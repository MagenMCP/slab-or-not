# Slab or Not

Scan a football or Pokémon card with your camera and find out whether grading it would pay.

**Live:** https://magenmcp.github.io/slab-or-not/

Two open agentic websites work together:

- **slab-or-not/** scans the front, back and four corners, measures centering, corner wear and edge chips, turns that into rough grade odds, and does the money math.
- **slab-fees/** publishes current grading fees as a page, as `fees.json`, and through its own agent.

## Agents

| Agent | Site | Job |
| --- | --- | --- |
| `card_desk` | slab-or-not | Reads the scan and prices, answers, tries what-ifs |
| `second_look` | slab-or-not | A skeptic that stress-tests the answer |
| `fee_clerk` | slab-fees | Finds the service that covers a card's value |

`card_desk` asks `fee_clerk` only after the visitor agrees. Any agent change to the page opens a confirmation first. Other sites' agents can call `check_break_even` on slab-or-not and `get_fees` on slab-fees.

## What is AI and what isn't

The measuring, odds and money math are plain JavaScript with tests. The AI model reads those results and explains them. Card pictures stay in the browser tab and never reach the model or a server.

## Run it

Needs Node.js 22.

    node serve.mjs slab-or-not 8080
    node serve.mjs slab-fees 8081

Open http://127.0.0.1:8080/. The camera needs `localhost`, `127.0.0.1` or https.

Test: `cd slab-or-not && node --test "tests/*.test.mjs"`

Publish: `.github/workflows/publish.yml` tests the code, fills in the public addresses and deploys on every push. Set the repository variable `FEE_SITE` when the fee site has its own host. To do it by hand, put the two folders on two different https hosts that send `Access-Control-Allow-Origin: *`, then run `set-urls.mjs` with both addresses and a copy of [agentic-web](https://github.com/cognizant-ai-labs/agentic-web) before uploading.

## Limits

- Grade odds are estimates. How much each flaw lowers them is our judgment, not tested against a large set of real grades.
- A camera misses fine scratches, so the visitor checks the surface under a lamp.
- White wear on white borders and centering on borderless cards can't be measured. The page says so.
- Prices are typed in by the visitor. Fees are a dated copy, not a live feed.

## Credits

MIT license. The `runtime/` folders come from Cognizant AI Lab's agentic-web kit and keep their own license. The Archivo font uses the SIL Open Font License. Not connected to PSA, eBay, The Pokémon Company or the NFL.
