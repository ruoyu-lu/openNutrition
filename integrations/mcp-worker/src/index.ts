// openNutrition as a remote MCP server, on Cloudflare Workers. Claude (claude.ai, the apps,
// Claude Code) connects to https://<worker>/mcp/<MCP_ACCESS_KEY> or to /mcp with
// "Authorization: Bearer <MCP_ACCESS_KEY>". The worker answers with tools that call your own
// openNutrition server with your "assistant" token. See README.md for the set-up.
import { makeApi, type Env, type Fetch } from './api'
import { handleMessage } from './mcp'

const MAX_BODY = 256 * 1024

/** Equal strings in a time that does not depend on where they first differ. */
export function sameKey(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

const text = (body: string, status: number, headers: Record<string, string> = {}) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } })
const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** The key from the path (/mcp/<key>) or the Authorization header; null when neither is there. */
function presentedKey(req: Request, path: string): string | null {
  const m = /^\/mcp\/([^/]+)\/?$/.exec(path)
  if (m) return decodeURIComponent(m[1])
  const h = req.headers.get('authorization')
  return h?.startsWith('Bearer ') ? h.slice(7).trim() : null
}

export async function handle(req: Request, env: Env, fetchFn?: Fetch): Promise<Response> {
  const url = new URL(req.url)
  if (url.pathname === '/' && req.method === 'GET') return text('openNutrition MCP server. Connect Claude to /mcp/<your key>.', 200)
  if (url.pathname !== '/mcp' && !url.pathname.startsWith('/mcp/')) return text('Not found', 404)

  const missing = (['OPENNUTRITION_URL', 'OPENNUTRITION_TOKEN', 'MCP_ACCESS_KEY'] as const).filter((k) => !env[k])
  if (missing.length) return text(`This worker is not set up yet: ${missing.join(', ')} missing (see README).`, 500)
  if (env.MCP_ACCESS_KEY.length < 24) return text('MCP_ACCESS_KEY is too short: use at least 24 random characters.', 500)

  const key = presentedKey(req, url.pathname)
  if (!key || !sameKey(key, env.MCP_ACCESS_KEY)) return text('Unauthorized', 401, { 'www-authenticate': 'Bearer' })

  // stateless: no server-sent event stream to open, no session to end
  if (req.method === 'GET' || req.method === 'DELETE') return text('Method not allowed', 405, { allow: 'POST' })
  if (req.method !== 'POST') return text('Method not allowed', 405, { allow: 'POST' })

  const raw = await req.text()
  if (raw.length > MAX_BODY) return jsonRes({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413)
  let msg: unknown
  try {
    msg = JSON.parse(raw)
  } catch {
    return jsonRes({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400)
  }

  const ctx = { api: makeApi(env, fetchFn), env }
  if (Array.isArray(msg)) {
    if (!msg.length) return jsonRes({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Empty batch' } }, 400)
    const answers = (await Promise.all(msg.map((m) => handleMessage(m, ctx)))).filter((a) => a !== null)
    return answers.length ? jsonRes(answers) : new Response(null, { status: 202 })
  }
  const answer = await handleMessage(msg as Parameters<typeof handleMessage>[0], ctx)
  return answer ? jsonRes(answer) : new Response(null, { status: 202 })
}

const worker = {
  fetch: (req: Request, env: Env) => handle(req, env),
}
export default worker
