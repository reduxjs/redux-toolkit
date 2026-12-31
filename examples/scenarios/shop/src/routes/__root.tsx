import type { ReactNode } from 'react'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from '@tanstack/react-router'
import { api } from '../store/api'
import type { AppStore } from '../store/store'

export const Route = createRootRouteWithContext<{ store: AppStore }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Shop' },
    ],
    links: [{ rel: 'icon', href: 'data:,' }],
  }),
  loader: async ({ context }) => {
    await context.store.dispatch(
      api.endpoints.getCart.initiate(undefined, { subscribe: false }),
    )
  },
  component: RootComponent,
  notFoundComponent: () => <p>Page not found</p>,
})

function RootComponent() {
  return (
    <RootDocument>
      <header>
        <Link to="/">Shop</Link> <CartSummary />
      </header>
      <main>
        <Outlet />
      </main>
    </RootDocument>
  )
}

// Plain useQuery: the loader waited for it, and a broken cart must not take down the page
function CartSummary() {
  const { data: cart } = api.useGetCartQuery()
  if (!cart) return <span data-testid="cart">Cart unavailable</span>
  const count = cart.items.reduce((sum, item) => sum + item.quantity, 0)
  return (
    <span data-testid="cart">{`${cart.owner}'s cart: ${count} items`}</span>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body style={{ fontFamily: 'sans-serif', margin: '1rem' }}>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
