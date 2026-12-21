// A thin client for the openNutrition REST API, with the person's own "assistant" token.
// Every nutrient value comes from there: this worker never makes one up.

export interface Env {
  /** where your openNutrition server is, e.g. https://nutrition.example.com (no trailing slash needed) */
  OPENNUTRITION_URL: string
  /** a personal access token with the "assistant" scope (Settings, Data, Access tokens); a secret */
  OPENNUTRITION_TOKEN: string
  /** the key Claude has to present to this worker; a secret, long and random */
  MCP_ACCESS_KEY: string
  /** your time zone, for "today" (IANA name, e.g. Asia/Shanghai); UTC when left out */
  TIMEZONE?: string
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export interface Api {
  get<T>(path: string): Promise<T>
  send<T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>
}

export function makeApi(env: Env, fetchFn: Fetch = fetch): Api {
  const base = env.OPENNUTRITION_URL.replace(/\/+$/, '')
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { authorization: `Bearer ${env.OPENNUTRITION_TOKEN}`, accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetchFn(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await res.text()
    let data: unknown = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }
    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string } } | null)?.error
      throw new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? `openNutrition answered ${res.status}`)
    }
    return data as T
  }
  return {
    get: (path) => request('GET', path),
    send: (method, path, body) => request(method, path, body),
  }
}

/** Today in the person's time zone, as YYYY-MM-DD. */
export function today(tz: string | undefined, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch {
    return now.toISOString().slice(0, 10)
  }
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
