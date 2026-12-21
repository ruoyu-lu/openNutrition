// The Model Context Protocol over "Streamable HTTP", stateless: every POST carries one JSON-RPC
// message (or a batch) and gets its answer as plain JSON. No sessions, no server-sent events:
// a Cloudflare Worker keeps nothing between requests, and these tools need nothing more.
import type { Api, Env } from './api'
import { describeError, TOOLS, type Tool } from './tools'

export const SERVER_INFO = { name: 'opennutrition', title: 'openNutrition', version: '0.1.0' }
/** newest first; a client asking for one of these gets it, any other gets the newest */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']

export const INSTRUCTIONS = [
  'openNutrition is the user\'s own food diary. Use these tools to log what they ate and to answer questions about their nutrition.',
  'Logging: work out what was eaten and how much (grams when you can; a portion like "1 banana" is fine when the food lists it), find each food with search_foods or recent_foods, then call log_meal with food_id, amount and unit.',
  'Never invent nutrient values: they come from the database. If no food fits, say so and ask; only with the user\'s numbers or consent use log_custom_food.',
  'When unsure of the match or the portion, use log_meal with dry_run first and confirm. After logging, tell the user briefly what was logged and what is left for the day.',
  'Meals: breakfast, lunch, dinner, snacks. Dates default to today in the user\'s time zone. The user may write in Chinese: answer in their language.',
].join('\n')

type Id = string | number | null
interface Rpc {
  jsonrpc?: string
  id?: Id
  method?: unknown
  params?: Record<string, unknown>
}

const ok = (id: Id, result: unknown) => ({ jsonrpc: '2.0', id, result })
const fail = (id: Id, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })

export function listTools(tools: Tool[] = TOOLS) {
  return tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, ...(annotations ? { annotations } : {}) }))
}

/** One JSON-RPC message in, its answer out (null for a notification, which gets none). */
export async function handleMessage(msg: Rpc, ctx: { api: Api; env: Env }, tools: Tool[] = TOOLS): Promise<object | null> {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return fail(null, -32600, 'Invalid request')
  const isNotification = !('id' in msg) || msg.id === undefined
  const id: Id = isNotification ? null : (msg.id as Id)
  if (typeof msg.method !== 'string') return isNotification ? null : fail(id, -32600, 'Invalid request')
  if (isNotification) return null // notifications/initialized, cancelled, ...: nothing to answer

  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : ''
      return ok(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, { tools: listTools(tools) })
    case 'tools/call': {
      const name = msg.params?.name
      const tool = tools.find((t) => t.name === name)
      if (!tool) return fail(id, -32602, `Unknown tool: ${String(name)}`)
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
      if (typeof args !== 'object' || Array.isArray(args)) return fail(id, -32602, 'arguments must be an object')
      try {
        const out = await tool.run(args, ctx)
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: out, isError: false })
      } catch (e) {
        // a tool that fails tells the model why, as a result it can read and act on
        return ok(id, { content: [{ type: 'text', text: describeError(e) }], isError: true })
      }
    }
    case 'resources/list':
      return ok(id, { resources: [] })
    case 'prompts/list':
      return ok(id, { prompts: [] })
    default:
      return fail(id, -32601, `Method not found: ${msg.method}`)
  }
}
