import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type {
  AuditEntry,
  Environment,
  Flag,
  Rule,
  Segment,
  Usage,
} from '../src/types.ts'

export interface RequestLogEntry {
  method: string
  url: string
  start: number
  end: number | null
  status: number | null
}

/** `match` is a regular expression tested against `"METHOD /url"`. */
export interface MockConfig {
  delays?: { match: string; ms: number }[]
  failures?: { match: string; times: number; status?: number }[]
}

const DEFAULT_DELAY = 150
const environments: Environment[] = ['production', 'staging', 'development']

const seeds = [
  ['checkout-v2', 'New checkout', true],
  ['dark-mode', 'Dark mode', true],
  ['fast-search', 'Fast search index', false],
  ['invoice-pdf', 'PDF invoices', true],
  ['new-onboarding', 'New onboarding', false],
  ['team-billing', 'Team billing', false],
] as const

function createState() {
  const flags: Flag[] = environments.flatMap((env, envIndex) =>
    seeds
      .filter(([key]) => !(env === 'production' && key === 'team-billing'))
      .map(([key, name, enabled], index) => ({
        env,
        key,
        name,
        description: `${name} in ${env}`,
        enabled: envIndex === 0 ? enabled : (index + envIndex) % 2 === 0,
        rulesetId: `rs-${env}-${key}`,
      })),
  )
  const audit: AuditEntry[] = environments.map((env, index) => ({
    id: index + 1,
    env,
    message: `${env} environment created`,
  }))
  return { flags, audit, nextAuditId: environments.length + 1 }
}

let state = createState()
let config: Required<MockConfig> = { delays: [], failures: [] }
let log: RequestLogEntry[] = []
let flaky = true

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function addAudit(env: Environment, message: string) {
  state.audit.unshift({ id: state.nextAuditId++, env, message })
}

function handleGet(url: URL): unknown {
  const [, , , env, resource, id, sub] = url.pathname.split('/') as [
    string,
    string,
    string,
    Environment,
    string,
    string | undefined,
    string | undefined,
  ]
  if (resource === 'flags' && !id) {
    const search = (url.searchParams.get('search') ?? '').toLowerCase()
    return state.flags.filter(
      (flag) => flag.env === env && flag.name.toLowerCase().includes(search),
    )
  }
  if (resource === 'flags' && sub === 'usage') {
    const usage: Usage = { evaluations: 1200, enabledPercent: 64 }
    return usage
  }
  if (resource === 'flags') {
    const flag = state.flags.find((f) => f.env === env && f.key === id)
    if (!flag) throw new HttpError(404, `No flag "${id}" in ${env}`)
    return flag
  }
  if (resource === 'rulesets') {
    if (!id?.startsWith(`rs-${env}-`)) {
      throw new HttpError(404, `No ruleset "${id}" in ${env}`)
    }
    const rules: Rule[] = [
      { id: `${id}-1`, segmentKey: 'beta', percent: 100 },
      { id: `${id}-2`, segmentKey: 'everyone', percent: 20 },
    ]
    return rules
  }
  if (resource === 'segments') {
    const segments: Segment[] = [
      { key: 'beta', name: `Beta testers (${env})` },
      { key: 'everyone', name: `Everyone (${env})` },
    ]
    return segments
  }
  if (resource === 'audit') {
    return state.audit.filter((entry) => entry.env === env)
  }
  throw new HttpError(404, 'Unknown route')
}

function handlePatch(url: URL, patch: Partial<Flag>): Flag {
  const [, , , env, , key] = url.pathname.split('/')
  const flag = state.flags.find((f) => f.env === env && f.key === key)
  if (!flag) throw new HttpError(404, `No flag "${key}" in ${env}`)
  Object.assign(flag, patch)
  addAudit(flag.env, `${flag.name}: ${JSON.stringify(patch)}`)
  return { ...flag }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function readJson(req: IncomingMessage): Promise<unknown> {
  let body = ''
  for await (const chunk of req) body += String(chunk)
  return body ? JSON.parse(body) : {}
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

async function handleControl(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  if (url.pathname === '/__mock/log') return send(res, 200, log)
  if (url.pathname === '/__mock/clear-log') log = []
  if (url.pathname === '/__mock/audit') {
    const entry = (await readJson(req)) as { env: Environment; message: string }
    addAudit(entry.env, entry.message)
  }
  if (url.pathname === '/__mock/config') {
    config = {
      delays: [],
      failures: [],
      ...((await readJson(req)) as MockConfig),
    }
  }
  if (url.pathname === '/__mock/reset') {
    state = createState()
    config = { delays: [], failures: [] }
    log = []
    flaky = false
  }
  send(res, 200, {})
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL) {
  const line = `${req.method} ${url.pathname}${url.search}`
  const patch =
    req.method === 'PATCH' ? ((await readJson(req)) as Partial<Flag>) : null
  const entry: RequestLogEntry = {
    method: req.method ?? 'GET',
    url: `${url.pathname}${url.search}`,
    start: Date.now(),
    end: null,
    status: null,
  }
  log.push(entry)

  const delay = config.delays.find((d) => new RegExp(d.match).test(line))
  const failure = config.failures.find(
    (f) => f.times > 0 && new RegExp(f.match).test(line),
  )
  if (failure) failure.times--
  const failsRandomly =
    flaky && line.includes('/usage') && Math.random() < 0.4

  let status = 200
  let body: unknown
  try {
    if (failure || failsRandomly) {
      throw new HttpError(failure?.status ?? 500, 'Simulated failure')
    }
    // Reads are answered from the state at arrival, like a slow response.
    if (!patch) body = structuredClone(handleGet(url))
    await sleep(delay?.ms ?? DEFAULT_DELAY)
    if (patch) body = handlePatch(url, patch)
  } catch (error) {
    if (!(error instanceof HttpError)) throw error
    await sleep(delay?.ms ?? DEFAULT_DELAY)
    status = error.status
    body = { message: error.message }
  }
  entry.end = Date.now()
  entry.status = status
  send(res, status, body)
}

export function mockApi(): Plugin {
  const middleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: (error?: unknown) => void,
  ) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname.startsWith('/__mock/')) {
      handleControl(req, res, url).catch(next)
    } else if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url).catch(next)
    } else {
      next()
    }
  }
  return {
    name: 'mock-api',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}