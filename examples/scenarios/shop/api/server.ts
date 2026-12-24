import { createServer, type ServerResponse } from 'node:http'

const PORT = Number(process.env.API_PORT ?? 4341)
const PAGE_SIZE = 8
const CATEGORIES = ['kettles', 'mugs', 'teas']

type Rule = {
  method?: string
  /** The exact path, including the query string. */
  path: string
  delay?: number
  status?: number
  /** How many requests the rule applies to. Unlimited if left out. */
  times?: number
}

type LogEntry = {
  from: 'server' | 'browser'
  method: string
  url: string
  visitor: string
  at: number
}

type CartItem = { productId: string; quantity: number }

const products = CATEGORIES.flatMap((category) =>
  Array.from({ length: 24 }, (_, i) => ({
    id: `${category}-${i + 1}`,
    category,
    name: `${category} no. ${i + 1}`,
    price: 10 + i,
    stock: 20,
  })),
)

const log: LogEntry[] = []
const rules = new Map<string, Rule[]>()
const carts = new Map<string, CartItem[]>()
const streams = new Map<string, Set<{ res: ServerResponse; visitor: string }>>()

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function setStock(id: string, stock: number) {
  const product = products.find((p) => p.id === id)
  if (!product) return
  product.stock = stock
  for (const { res } of streams.get(id) ?? []) {
    res.write(`data: ${JSON.stringify({ stock })}\n\n`)
  }
}

function takeRule(visitor: string, method: string, url: string) {
  const rule = rules
    .get(visitor)
    ?.find(
      (r) => (r.method ?? 'GET') === method && url === r.path && r.times !== 0,
    )
  if (rule?.times) rule.times--
  return rule
}

const server = createServer(async (req, res) => {
  const { origin, cookie = '' } = req.headers
  const method = req.method ?? 'GET'
  const rawUrl = req.url ?? '/'
  const url = new URL(rawUrl, 'http://localhost')
  const visitor = /(?:^|;\s*)visitor=([^;]+)/.exec(cookie)?.[1] ?? 'guest'

  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Headers', 'content-type')
  }
  if (method === 'OPTIONS') return void res.writeHead(204).end()

  const json = (body: unknown, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  let body = ''
  for await (const chunk of req) body += chunk

  if (url.pathname === '/__test/health') return json({ ok: true })
  if (url.pathname === '/__test/log') {
    const who = url.searchParams.get('visitor')
    return json(log.filter((entry) => entry.visitor === who))
  }
  if (url.pathname === '/__test/rules') {
    rules.set(url.searchParams.get('visitor') ?? '', JSON.parse(body))
    return json({ ok: true })
  }
  if (url.pathname === '/__test/stock') {
    const { id, stock } = JSON.parse(body)
    setStock(id, stock)
    return json({ ok: true })
  }
  if (url.pathname === '/__test/streams') {
    const who = url.searchParams.get('visitor')
    const open = [...streams.values()].flatMap((set) => [...set])
    return json(open.filter((stream) => stream.visitor === who).length)
  }

  log.push({
    from: origin ? 'browser' : 'server',
    method,
    url: rawUrl,
    visitor,
    at: Date.now(),
  })

  const rule = takeRule(visitor, method, rawUrl)
  if (rule?.delay) await sleep(rule.delay)
  if (rule?.status) {
    return json({ detail: 'SECRET-db-host-10.0.0.7' }, rule.status)
  }

  if (url.pathname === '/products') {
    const category = url.searchParams.get('category')
    const page = Number(url.searchParams.get('page') ?? 1)
    const all = products.filter((p) => p.category === category)
    if (all.length === 0) return json({ detail: 'No such category' }, 404)
    const items = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    return json({
      items,
      nextPage: page * PAGE_SIZE < all.length ? page + 1 : null,
    })
  }

  const match =
    /^\/products\/([^/]+)(?:\/(reviews|related|stock-stream))?$/.exec(
      url.pathname,
    )
  if (match) {
    const [, id, part] = match
    const product = products.find((p) => p.id === id)
    if (!product) return json({ detail: 'No such product' }, 404)
    if (part === 'reviews') {
      return json([
        { id: 1, author: 'Ada', text: `Good value: ${product.name}` },
        { id: 2, author: 'Lin', text: `I use ${product.name} every day` },
      ])
    }
    if (part === 'related') {
      return json(
        products
          .filter((p) => p.category === product.category && p.id !== id)
          .slice(-3),
      )
    }
    if (part === 'stock-stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      })
      res.write(': open\n\n')
      const stream = { res, visitor }
      const set = streams.get(id) ?? new Set()
      streams.set(id, set.add(stream))
      req.socket.on('close', () => set.delete(stream))
      res.on('close', () => set.delete(stream))
      return
    }
    return json(product)
  }

  const cart = carts.get(visitor) ?? []
  if (url.pathname === '/cart') return json({ owner: visitor, items: cart })
  if (url.pathname === '/cart/items' && method === 'POST') {
    const { productId } = JSON.parse(body) as { productId: string }
    const product = products.find((p) => p.id === productId)
    if (!product || product.stock < 1) return json({ detail: 'Sold out' }, 409)
    const existing = cart.find((item) => item.productId === productId)
    if (existing) existing.quantity++
    else cart.push({ productId, quantity: 1 })
    carts.set(visitor, cart)
    setStock(productId, product.stock - 1)
    return json({ owner: visitor, items: cart })
  }

  json({ detail: 'Not found' }, 404)
})

server.listen(PORT, () => console.log(`Shop API on http://localhost:${PORT}`))
