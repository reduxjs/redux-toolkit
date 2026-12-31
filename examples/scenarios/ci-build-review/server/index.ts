import { readFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import type { BuildDetails, BuildStatus } from '../src/types.ts'

interface Rule {
  /** Regular expression tested against "METHOD /path?query" */
  match: string
  delay?: number
  status?: number
  /** How many requests the rule applies to. Unlimited when left out. */
  times?: number
}

interface LogEntry {
  method: string
  url: string
  start: number
  end: number | null
  status: number | null
}

const PORT = 4310
const DIST = join(import.meta.dirname, '..', 'dist')
const PAGE_SIZE = 20
const DELETED_BUILD = 'b-1003'
const BRANCHES = ['main', 'feature/login', 'fix/cache']
const STATUSES: BuildStatus[] = ['passed', 'failed', 'passed', 'running']
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
}

const createBuilds = (): BuildDetails[] =>
  Array.from({ length: 90 }, (_, index) => ({
    id: `b-${1000 + index}`,
    title: `Change ${index} to the ${index % 2 ? 'cart' : 'search'} page`,
    branch: BRANCHES[index % BRANCHES.length],
    status: STATUSES[index % STATUSES.length],
    attempt: 1,
    commit: (0xabc000 + index * 37).toString(16),
    author: ['ana', 'ben', 'chris'][index % 3],
    durationSeconds: 60 + index,
  }))

let builds = createBuilds()
let rules: Rule[] = []
let log: LogEntry[] = []

const sendJson = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

const defaultDelay = (path: string) => {
  if (path.endsWith('/tests')) return 900
  if (path.endsWith('/log')) return 300
  return 150
}

const handleApi = (
  method: string,
  url: URL,
): { status: number; body: unknown } => {
  const parts = url.pathname.split('/').slice(2)

  if (parts.length === 1) {
    const status = url.searchParams.get('status')
    const branch = url.searchParams.get('branch')
    const q = url.searchParams.get('q')?.toLowerCase()
    const cursor = Number(url.searchParams.get('cursor') ?? 0)
    const matching = builds.filter(
      (build) =>
        (!status || build.status === status) &&
        (!branch || build.branch === branch) &&
        (!q || build.title.toLowerCase().includes(q)),
    )
    const end = cursor + PAGE_SIZE
    return {
      status: 200,
      body: {
        builds: matching
          .slice(cursor, end)
          .map(({ id, title, branch, status, attempt }) => ({
            id,
            title,
            branch,
            status,
            attempt,
          })),
        nextCursor: end < matching.length ? end : null,
      },
    }
  }

  const build = builds.find((candidate) => candidate.id === parts[1])
  if (!build || build.id === DELETED_BUILD) {
    return { status: 404, body: { message: 'Build not found' } }
  }

  if (method === 'POST' && parts[2] === 'rerun') {
    build.status = 'running'
    build.attempt += 1
    return { status: 200, body: { id: build.id } }
  }
  if (parts[2] === 'tests') {
    const failed = build.status === 'failed' ? 2 : 0
    return {
      status: 200,
      body: {
        buildId: build.id,
        attempt: build.attempt,
        passed: 120 - failed,
        failed,
        failures: Array.from({ length: failed }, (_, index) => ({
          name: `checkout test ${index + 1}`,
          message: 'Expected 200, received 500',
        })),
      },
    }
  }
  if (parts[2] === 'log') {
    return {
      status: 200,
      body: {
        buildId: build.id,
        lines: ['install', 'compile', 'test'].map(
          (step) => `[${build.id} #${build.attempt}] ${step}`,
        ),
      },
    }
  }
  return { status: 200, body: build }
}

const readBody = async (req: AsyncIterable<Buffer>) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks).toString()
}

const sendFile = async (res: ServerResponse, pathname: string) => {
  const path = extname(pathname) ? pathname : '/index.html'
  try {
    const content = await readFile(join(DIST, normalize(path)))
    res.writeHead(200, { 'content-type': CONTENT_TYPES[extname(path)] ?? '' })
    res.end(content)
  } catch {
    res.writeHead(404).end('Not found. Run "pnpm build" first.')
  }
}

createServer(async (req, res) => {
  const method = req.method ?? 'GET'
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)

  if (url.pathname === '/__control') {
    const body: { reset?: boolean; rules?: Rule[] } = JSON.parse(
      await readBody(req),
    )
    if (body.reset) {
      builds = createBuilds()
      log = []
    }
    rules = body.rules ?? []
    return sendJson(res, 200, { ok: true })
  }
  if (url.pathname === '/__log') return sendJson(res, 200, log)
  if (!url.pathname.startsWith('/api/')) return sendFile(res, url.pathname)

  const target = `${method} ${url.pathname}${url.search}`
  const rule = rules.find(
    (candidate) =>
      new RegExp(candidate.match).test(target) && candidate.times !== 0,
  )
  if (rule?.times) rule.times -= 1

  const entry: LogEntry = {
    method,
    url: `${url.pathname}${url.search}`,
    start: performance.now(),
    end: null,
    status: null,
  }
  log.push(entry)
  await new Promise((resolve) =>
    setTimeout(resolve, rule?.delay ?? defaultDelay(url.pathname)),
  )
  const result = rule?.status
    ? { status: rule.status, body: { message: 'Injected failure' } }
    : handleApi(method, url)
  entry.end = performance.now()
  entry.status = result.status
  sendJson(res, result.status, result.body)
}).listen(PORT, () => console.log(`Listening on http://localhost:${PORT}`))
