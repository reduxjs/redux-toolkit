import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'

const port = Number(process.env.API_PORT ?? 4350)

type Rule = { delay?: number; status?: number; times?: number }
type LogEntry = {
  side: 'server' | 'browser'
  method: string
  path: string
  user: string | null
  status: number
  at: number
}

const makeStations = () => ({
  'alder-point': {
    id: 'alder-point',
    name: 'Alder Point',
    elevation: 12,
    notice: 'Open all winter',
  },
  'bear-lake': {
    id: 'bear-lake',
    name: 'Bear Lake',
    elevation: 1840,
    notice: 'Road closed until May',
  },
  'frost-ridge': {
    id: 'frost-ridge',
    name: 'Frost Ridge',
    elevation: 2610,
    notice: 'Sensor being replaced',
  },
  'gull-rock': {
    id: 'gull-rock',
    name: 'Gull Rock',
    elevation: 3,
    notice: 'Boat access only',
  },
})

const makeSaved = () => ({
  alice: [{ stationId: 'alder-point', note: 'alice-private-note' }],
  bob: [{ stationId: 'bear-lake', note: 'bob-private-note' }],
})

type UserId = keyof ReturnType<typeof makeSaved>
const names: Record<UserId, string> = { alice: 'Alice Ames', bob: 'Bob Birch' }
const isUser = (value: unknown): value is UserId =>
  value === 'alice' || value === 'bob'

let stations: Record<
  string,
  ReturnType<typeof makeStations>['alder-point']
> = makeStations()
let saved = makeSaved()
let rules: Record<string, Rule> = {}
let readings: Record<string, number> = {}
let log: LogEntry[] = []

const readBody = async (req: IncomingMessage): Promise<unknown> => {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) : {}
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const getUser = (req: IncomingMessage) => {
  const session = /(?:^|;\s*)session=session-(\w+)/.exec(
    req.headers.cookie ?? '',
  )?.[1]
  return isUser(session) ? session : null
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`)
  const method = req.method ?? 'GET'

  // Any page on localhost may call this server, because the tests use two ports
  const origin = req.headers.origin
  if (origin && new URL(origin).hostname === 'localhost') {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('access-control-allow-credentials', 'true')
    res.setHeader('access-control-allow-headers', 'content-type')
    res.setHeader('access-control-allow-methods', 'GET, POST, DELETE')
  }

  const send = (status: number, body: unknown) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify(body))
  }

  if (method === 'OPTIONS') return send(200, null)

  if (url.pathname === '/__health') return send(200, 'ok')
  if (url.pathname === '/__log') return send(200, log)
  if (url.pathname === '/__clear-log') {
    log = []
    return send(200, null)
  }
  if (url.pathname === '/__reset') {
    stations = makeStations()
    saved = makeSaved()
    rules = {}
    readings = {}
    log = []
    return send(200, null)
  }
  if (url.pathname === '/__rules') {
    rules = (await readBody(req)) as Record<string, Rule>
    return send(200, null)
  }
  if (url.pathname === '/__notice') {
    const { id, notice } = (await readBody(req)) as {
      id: string
      notice: string
    }
    stations[id].notice = notice
    return send(200, null)
  }

  const user = getUser(req)
  const entry: LogEntry = {
    side: (req.headers['user-agent'] ?? '').startsWith('Mozilla')
      ? 'browser'
      : 'server',
    method,
    path: url.pathname + url.search,
    user,
    status: 0,
    at: Date.now(),
  }
  log.push(entry)
  const reply = (status: number, body: unknown) => {
    entry.status = status
    send(status, body)
  }

  // The answer is worked out before the delay, like a slow network
  const answer = await route(method, url, user, req)
  const rule = rules[`${method} ${url.pathname}`]
  if (rule?.delay) await sleep(rule.delay)
  if (rule?.status && (rule.times === undefined || rule.times-- > 0)) {
    return reply(rule.status, {
      message: 'connection to db-internal-7.example refused',
    })
  }
  if (answer.cookie !== undefined) res.setHeader('set-cookie', answer.cookie)
  reply(answer.status, answer.body)
}

async function route(
  method: string,
  url: URL,
  user: UserId | null,
  req: IncomingMessage,
): Promise<{ status: number; body: unknown; cookie?: string }> {
  const [, resource, id] = url.pathname.split('/')
  const ok = (body: unknown) => ({ status: 200, body })

  switch (`${method} /${resource}`) {
    case 'GET /stations': {
      if (!id) {
        return ok(Object.values(stations).map(({ id, name }) => ({ id, name })))
      }
      const station = stations[id]
      return station
        ? ok({ ...station })
        : { status: 404, body: { message: 'No such station' } }
    }
    case 'GET /readings': {
      if (!stations[id]) return { status: 404, body: null }
      readings[id] = (readings[id] ?? 0) + 1
      return ok({
        stationId: id,
        sequence: readings[id],
        temperature: 10 + readings[id] / 10,
      })
    }
    case 'GET /log': {
      const cursor = url.searchParams.get('cursor')
      const page = cursor ? Number(cursor) : 1
      return ok({ lines: [`Log page ${page}`], next: String(page + 1) })
    }
    case 'GET /me':
      return ok(user && { id: user, name: names[user] })
    case 'POST /sign-in': {
      const { user } = (await readBody(req)) as { user: unknown }
      return isUser(user)
        ? {
            status: 200,
            body: null,
            cookie: `session=session-${user}; Path=/; HttpOnly; SameSite=Lax`,
          }
        : { status: 400, body: null }
    }
    case 'POST /sign-out':
      return { status: 200, body: null, cookie: 'session=; Path=/; Max-Age=0' }
  }

  if (resource === 'saved') {
    if (!user) return { status: 401, body: { message: 'Sign in first' } }
    if (method === 'POST') {
      saved[user].push({ stationId: id, note: `${user}-new-note` })
    } else if (method === 'DELETE') {
      saved[user] = saved[user].filter((item) => item.stationId !== id)
    }
    return ok([...saved[user]])
  }
  return { status: 404, body: null }
}

createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    console.error(error)
    res.statusCode = 500
    res.end()
  })
}).listen(port, () => console.log(`Weather API on http://localhost:${port}`))
