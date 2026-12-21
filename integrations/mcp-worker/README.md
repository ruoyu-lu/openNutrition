# openNutrition MCP server (Cloudflare Workers)

Talk to Claude ("中午吃了一碗米饭和 150 克鸡胸肉", "这周蛋白质够吗？") and have it logged in your
own openNutrition diary. This folder is a small [MCP](https://modelcontextprotocol.io) server that
runs on Cloudflare Workers and calls your openNutrition server with a personal token.

```
Claude (claude.ai, apps, Claude Code)
   │  MCP over HTTPS, with your access key
   ▼
Cloudflare Worker  (this folder)
   │  REST, with your "assistant" token
   ▼
your openNutrition server  →  food database, diary, maths
```

Claude only says **what** was eaten and **how much**. The food and its nutrients come from the
openNutrition database, and the amounts are worked out by the same code the app uses
(`src/lib/nutrients/calc.ts` is bundled into the worker). If no food fits, Claude is told to ask
you. It may log a dish with numbers only when you give them or agree to an estimate, and such an
entry is marked as an estimate.

## Tools

| Tool | What it does |
| --- | --- |
| `search_foods` | Search the food database; nutrients per 100 g/ml and the units each food can be logged in |
| `recent_foods` | Foods you logged lately, with the portion you used last time |
| `log_meal` | Log foods to breakfast/lunch/dinner/snacks by `food_id` or by a search query, with amount and unit; `dry_run` previews without saving; if any item does not resolve, nothing is saved |
| `log_custom_food` | A dish not in the database, with numbers you give (marked as an estimate) |
| `get_day` | One day's meals and entries, totals, targets and what is left |
| `update_entry` / `delete_entry` | Fix a portion or meal, or remove an entry |
| `get_summary` | Daily totals over up to 92 days, averages per logged day, and which vitamins and minerals are low |
| `list_supplements` / `log_supplement` | Today's supplements and doses; tick one off |
| `log_weight` / `get_weights` | Body weight |

The token cannot change settings, targets, your account or tokens. The server enforces this with
the `assistant` scope.

## Deploy (about 10 minutes)

What you need:

- An openNutrition server reachable from the internet over HTTPS, for example
  `https://nutrition.example.com`. If it runs at home, a Cloudflare Tunnel is the easy way to
  reach it. This branch adds the `assistant` scope to the server, so deploy the new server
  version first.
- A Cloudflare account (the free plan is enough) and Node.js 20 or newer.

1. **Make the token in openNutrition.** Go to Settings, 你的数据 (Your data), section 已连接应用 (Connected apps).
   Create a token named e.g. "Claude" and tick only **AI 助手（可记录）** (AI assistant). Copy the
   token now: it is shown only once (`on_…`).
2. **Make an access key for Claude.** This is a long random string:
   ```sh
   openssl rand -hex 24
   ```
3. **Set up the worker:**
   ```sh
   cd integrations/mcp-worker
   npm install
   npx wrangler login
   ```
   In `wrangler.toml`, set `OPENNUTRITION_URL` to your server and `TIMEZONE` to yours (it decides
   what "today" is).
4. **Store the two secrets.** Wrangler asks for each value; nothing is written to a file:
   ```sh
   npx wrangler secret put OPENNUTRITION_TOKEN   # the on_… token from step 1
   npx wrangler secret put MCP_ACCESS_KEY        # the key from step 2
   ```
5. **Deploy:**
   ```sh
   npm run deploy
   ```
   Wrangler prints the address, e.g. `https://opennutrition-mcp.<you>.workers.dev`.
6. **Connect Claude.** Your MCP URL is `https://opennutrition-mcp.<you>.workers.dev/mcp/<MCP_ACCESS_KEY>`.
   - **claude.ai and the Claude apps:** Settings, Connectors, Add custom connector. Paste the URL
     and leave the OAuth fields empty. Connectors added on the web also work in the phone apps.
   - **Claude Code:** `claude mcp add --transport http opennutrition https://…workers.dev/mcp/<key>`,
     or keep the key out of the URL:
     `claude mcp add --transport http opennutrition https://…workers.dev/mcp --header "Authorization: Bearer <key>"`
7. **Try it:** "我早餐吃了 60 克燕麦和一根香蕉，帮我记一下", then "今天还剩多少蛋白质？"

## Values you fill in

| Name | Where | What |
| --- | --- | --- |
| `OPENNUTRITION_URL` | `wrangler.toml` `[vars]` | Your server's public HTTPS address |
| `TIMEZONE` | `wrangler.toml` `[vars]` | IANA time zone, e.g. `Asia/Shanghai` |
| `OPENNUTRITION_TOKEN` | `wrangler secret put` | Personal token with only the `assistant` scope |
| `MCP_ACCESS_KEY` | `wrangler secret put` | At least 24 random characters; whoever has it can use the tools |

For local testing, copy `.dev.vars.example` to `.dev.vars` (it is gitignored) and run `npm run dev`.

## Security notes

- The access key in the URL works like a password. Do not share the URL. To change it, run
  `npx wrangler secret put MCP_ACCESS_KEY` again and update the connector.
- To cut access at once, revoke the token in openNutrition (Settings, 你的数据, 已连接应用). The worker then
  gets "rejected the token" and can do nothing.
- The worker stores nothing. It sees your diary only while it answers a request. Cloudflare's
  request logs (`[observability]` in `wrangler.toml`) record URLs, so turn that off if you do not
  want the key in your own logs. Using the `Authorization` header (Claude Code) keeps the key out
  of the URL.
- Only you should use your token: it is tied to your own account.

## How it works

`src/index.ts` checks the key and serves MCP's Streamable HTTP transport statelessly. Every POST
holds one JSON-RPC message (or a batch) and gets plain JSON back. There is no session and no event
stream. `src/mcp.ts` handles `initialize`, `tools/list` and `tools/call`. `src/tools.ts` holds the
tools, and `src/api.ts` is the REST client. The end-to-end test runs the worker against the app's
real route handlers: `tests/integration/mcp-worker.test.ts` in the repository root.
