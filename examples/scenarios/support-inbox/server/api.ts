import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'

type Source = 'rsc' | 'ssr' | 'browser' | 'unknown'
type LogEntry = {
  method: string
  path: string
  source: Source
  agent: string
  at: number
  status: number
}
type Message = { id: number; from: string; text: string }
type Ticket = {
  id: number
  subject: string
  customerId: string
  unread: boolean
  messages: Message[]
}
/** Applies to every request whose path is `path`. */
type Rule = {
  path: string
  delay?: number
  /** 'server' fails rsc and ssr requests only. A number fails that many requests. */
  fail?: 'always' | 'server' | number
}

const agents: Record<string, { id: string; name: string }> = {
  alice: { id: 'alice', name: 'Alice Anders' },
  bob: { id: 'bob', name: 'Bob Brandt' },
}

const makeTickets = (owner: string): Ticket[] =>
  [1, 2, 3].map((id) => ({
    id,
    subject: `${owner} ticket ${id}`,
    customerId: `c${id}`,
    unread: true,
    messages: [
      { id: 1, from: `customer c${id}`, text: `${owner} question ${id}` },
      { id: 2, from: 'system', text: `${owner} note ${id}` },
    ],
  }))

const makeData = () => ({
  alice: makeTickets('alice'),
  bob: makeTickets('bob'),
})

let data: Record<string, Ticket[]> = makeData()
let rules: Rule[] = []
let log: LogEntry[] = []

const readBody = async (req: IncomingMessage) => {
  let body = ''
  for await (const chunk of req) body += String(chunk)
  return body
}

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const getAgentId = (req: IncomingMessage) => {
  const header = req.headers['x-agent']
  if (typeof header === 'string') return header
  return /(?:^|;\s*)agent=(\w+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
}

const route = (method: string, path: string, agentId: string, body: string) => {
  const probe = /^\/probe\/([\w-]+)$/.exec(path)
  if (probe) return { status: 200, body: { key: probe[1] } }

  const agent = agents[agentId]
  const tickets = data[agentId]
  if (!agent || !tickets) {
    return { status: 401, body: { message: 'Not signed in' } }
  }
  if (path === '/me') return { status: 200, body: agent }
  if (path === '/inbox') {
    return {
      status: 200,
      body: tickets.map(({ id, subject, unread, messages }) => ({
        id,
        subject,
        unread,
        lastMessage: messages.at(-1)?.text ?? '',
      })),
    }
  }

  const ticketMatch = /^\/tickets\/(\d+)(\/replies)?$/.exec(path)
  const ticket = tickets.find((t) => t.id === Number(ticketMatch?.[1]))
  if (ticket) {
    if (method === 'POST') {
      const { text } = JSON.parse(body) as { text: string }
      ticket.messages.push({
        id: ticket.messages.length + 1,
        from: agent.name,
        text,
      })
      ticket.unread = false
    }
    return { status: 200, body: ticket }
  }

  const customer = /^\/customers\/(\w+)\/(history|satisfaction)$/.exec(path)
  if (customer?.[2] === 'history') {
    return {
      status: 200,
      body: [
        `${agentId} order A for ${customer[1]}`,
        `${agentId} order B for ${customer[1]}`,
      ],
    }
  }
  if (customer) return { status: 200, body: { score: 87 } }
  return { status: 404, body: { message: 'Not found' } }
}

const server = createServer(async (req, res) => {
  const method = req.method ?? 'GET'
  const path = new URL(req.url ?? '/', 'http://localhost').pathname
  const body = await readBody(req)

  if (path === '/__log') return send(res, 200, log)
  if (path === '/__clear-log') {
    log = []
    return send(res, 200, {})
  }
  if (path === '/__reset') {
    data = makeData()
    rules = body ? (JSON.parse(body) as Rule[]) : []
    log = []
    return send(res, 200, {})
  }

  const agent = getAgentId(req)
  const source = (req.headers['x-source'] as Source | undefined) ?? 'unknown'
  const entry: LogEntry = {
    method,
    path,
    source,
    agent,
    at: Date.now(),
    status: 0,
  }
  log.push(entry)

  const rule = rules.find((r) => r.path === path)
  if (rule?.delay) await sleep(rule.delay)
  let shouldFail = false
  if (rule?.fail === 'always') shouldFail = true
  else if (rule?.fail === 'server') shouldFail = source !== 'browser'
  else if (typeof rule?.fail === 'number' && rule.fail > 0) {
    rule.fail--
    shouldFail = true
  }

  const result = shouldFail
    ? { status: 503, body: { message: 'secret-upstream-detail' } }
    : route(method, path, agent, body)
  entry.status = result.status
  send(res, result.status, result.body)
})

server.listen(4330, () => console.log('Mock API on http://localhost:4330'))
