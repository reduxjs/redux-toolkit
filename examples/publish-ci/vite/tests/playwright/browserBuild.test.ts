import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import path from 'node:path'

/**
 * Loads RTK's `.browser.mjs` files through an import map, with no bundler and
 * no `process` global, the way a plain `<script type="module">` page would.
 */

const root = process.cwd()

/** URL of a CommonJS file, which the server wraps as an ES module. */
function commonJSUrl(id: string, from = path.join(root, 'package.json')) {
  const file = createRequire(from).resolve(id)
  return `/cjs/${path.relative(root, file).split(path.sep).join('/')}`
}

const imports = {
  '@reduxjs/toolkit':
    '/node_modules/@reduxjs/toolkit/dist/redux-toolkit.browser.mjs',
  '@reduxjs/toolkit/react':
    '/node_modules/@reduxjs/toolkit/dist/react/redux-toolkit-react.browser.mjs',
  '@reduxjs/toolkit/query':
    '/node_modules/@reduxjs/toolkit/dist/query/rtk-query.browser.mjs',
  '@reduxjs/toolkit/query/react':
    '/node_modules/@reduxjs/toolkit/dist/query/react/rtk-query-react.browser.mjs',
  '@standard-schema/utils': '/node_modules/@standard-schema/utils/dist/index.js',
  immer: '/node_modules/immer/dist/immer.production.mjs',
  redux: '/node_modules/redux/dist/redux.browser.mjs',
  'redux-thunk': '/node_modules/redux-thunk/dist/redux-thunk.mjs',
  reselect: '/node_modules/reselect/dist/reselect.browser.mjs',
  'react-redux': '/node_modules/react-redux/dist/react-redux.browser.mjs',
  // These packages only publish CommonJS.
  react: commonJSUrl('react'),
  'react-dom/client': commonJSUrl('react-dom/client'),
  'use-sync-external-store/with-selector.js': commonJSUrl(
    'use-sync-external-store/with-selector.js',
  ),
}

const html = `<!doctype html>
<script type="importmap">${JSON.stringify({ imports })}</script>
<div id="root"></div>`

/**
 * `process` is a parameter of the wrapper function, so React can read
 * `NODE_ENV` while the page still has no `process` global.
 */
async function wrapCommonJS(file: string) {
  const source = await readFile(file, 'utf8')
  const dependencies = [
    ...new Set(
      [...source.matchAll(/\brequire\(["']([^"']+)["']\)/g)].map((m) => m[1]),
    ),
  ]
  const exportNames = Object.keys(createRequire(file)(file)).filter((name) =>
    /^[A-Za-z_$][\w$]*$/.test(name),
  )

  return `
${dependencies.map((id, i) => `import d${i} from '${commonJSUrl(id, file)}'`).join('\n')}
const dependencies = { ${dependencies.map((id, i) => `'${id}': d${i}`).join(', ')} }
const module = { exports: {} }
;(function (module, exports, require, process) {
${source}
})(module, module.exports, (id) => dependencies[id], { env: { NODE_ENV: 'production' } })
export default module.exports
${exportNames.map((name, i) => `const e${i} = module.exports.${name}\nexport { e${i} as ${name} }`).join('\n')}
`
}

let server: Server
let url: string

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url!, 'http://localhost')
    try {
      if (pathname === '/') {
        res.setHeader('content-type', 'text/html')
        res.end(html)
        return
      }
      const body = pathname.startsWith('/cjs/')
        ? await wrapCommonJS(path.join(root, pathname.slice('/cjs/'.length)))
        : await readFile(path.join(root, pathname))
      res.setHeader('content-type', 'text/javascript')
      res.end(body)
    } catch {
      res.statusCode = 404
      res.end()
    }
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})

test.afterAll(() => {
  server.close()
})

test.beforeEach(async ({ page }) => {
  await page.goto(url)
  expect(await page.evaluate(() => typeof process)).toBe('undefined')
})

test('@reduxjs/toolkit creates a store and handles an action', async ({
  page,
}) => {
  const state = await page.evaluate(async () => {
    const { configureStore, createSlice } = await import('@reduxjs/toolkit')

    const counterSlice = createSlice({
      name: 'counter',
      initialState: { value: 0 },
      reducers: {
        incremented: (state) => {
          state.value += 1
        },
      },
    })
    const store = configureStore({
      reducer: { counter: counterSlice.reducer },
    })
    store.dispatch(counterSlice.actions.incremented())
    return store.getState()
  })

  expect(state).toEqual({ counter: { value: 1 } })
})

test('@reduxjs/toolkit/query runs a queryFn endpoint', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { configureStore } = await import('@reduxjs/toolkit')
    const { createApi, fakeBaseQuery } = await import('@reduxjs/toolkit/query')

    const api = createApi({
      baseQuery: fakeBaseQuery(),
      endpoints: (build) => ({
        double: build.query<number, number>({
          queryFn: (n) => ({ data: n * 2 }),
        }),
      }),
    })
    const store = configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware().concat(api.middleware),
    })
    await store.dispatch(api.endpoints.double.initiate(21))
    const { status, data } = api.endpoints.double.select(21)(store.getState())
    return { status, data }
  })

  expect(result).toEqual({ status: 'fulfilled', data: 42 })
})

test('the React entry points render a query hook', async ({ page }) => {
  const dynamicMiddlewareHook = await page.evaluate(async () => {
    const { configureStore } = await import('@reduxjs/toolkit')
    const { createDynamicMiddleware } = await import('@reduxjs/toolkit/react')
    const { createApi, fakeBaseQuery } = await import(
      '@reduxjs/toolkit/query/react'
    )
    const { createElement } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { Provider } = await import('react-redux')

    const dynamicMiddleware = createDynamicMiddleware()
    const api = createApi({
      baseQuery: fakeBaseQuery(),
      endpoints: (build) => ({
        double: build.query<number, number>({
          queryFn: (n) => ({ data: n * 2 }),
        }),
      }),
    })
    const store = configureStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware().concat(
          api.middleware,
          dynamicMiddleware.middleware,
        ),
    })

    function Double() {
      const { data } = api.useDoubleQuery(21)
      return createElement('p', null, data ?? 'loading')
    }
    createRoot(document.getElementById('root')!).render(
      createElement(Provider, { store, children: createElement(Double) }),
    )

    return typeof dynamicMiddleware.createDispatchWithMiddlewareHook
  })

  expect(dynamicMiddlewareHook).toBe('function')
  await expect(page.locator('#root')).toHaveText('42')
})