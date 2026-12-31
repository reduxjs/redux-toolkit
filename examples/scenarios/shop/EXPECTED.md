# Expected behavior

Written before the app code. The tests check this file. If a test and this file disagree, the
reason goes in `FINDINGS.md`; the expectation is not edited to match the result.

"Server" means a request the mock API received from the TanStack Start process. "Browser" means one
that carried an `Origin` header, which only a browser sends here. Counts are per visitor.

A category has 24 products, 8 per page. The root loader waits for the cart, so every first page load
includes one server request for `/cart`.

## Always

- No console errors, no hydration mismatch, no uncaught errors, unless a flow says otherwise.
- A request the server made is not repeated by the browser.
- Text from a failed API response (`SECRET-...`) is never in the HTML.
- One visitor's response never contains another visitor's name or cart.

## 1. First visit to a category

- Server: `/cart` 1, `/products?page=1` 1. Browser: 0.
- First HTML: the 8 products of page one, the visitor's name and cart count.
- The user never sees a loading state.

## 2. Loading more products

- Each click on "Load more": 1 browser request, for the next page only.
- Loaded products stay on screen. After page 3 there are 24 products and no button.
- Page one is never requested again.

## 3. First visit to a product

The loader waits for the product, starts the reviews without waiting, and does not know about the
related products. A component starts those during render.

- Server: `/cart` 1, product 1, reviews 1, related 1. Browser: 0 of these.
- First HTML chunk: product name, price, stock, "Loading reviews". No review text.
- Reviews arrive later in the same response. The product is readable before that.
- The same is true when the reviews take 0 ms, 50 ms and 1500 ms, and when the browser's JavaScript
  arrives after the whole response.
- Related products: 0 browser requests **only if** the adapter sends queries that start after the
  snapshot. With the setup from the docs, 1 browser request, because the docs say such a query is not
  in the payload.

## 4. Preloading on hover

- Hovering a product link: 1 browser request for the product, 1 for its reviews.
- Clicking after they finish: 0 more for either. The product shows with no loading state.
- The document is not loaded again.

## 5. Live stock

- A product loaded on the server opens exactly 1 stock stream from the browser and 0 from the server.
- A stock change on the API appears on the page with no extra product request.
- After leaving the product, the stream closes once the cache entry is removed.
- With default `hydrate` options: 0 streams, and the stock on screen never changes.

## 6. Add to cart

- The count in the header rises before the API answers.
- Browser: 1 `POST /cart/items`, then 1 `GET /cart` from tag invalidation. Nothing else.
- If the API rejects it, the count goes back.

## 7. Product that doesn't exist, or fails

- Missing product: HTTP 404, "Product not found" in the HTML, 0 browser requests.
- API returns 500: HTTP 500, an error message and a retry button in the HTML, 0 browser requests.
- One click on retry: 1 browser product request, then the product. Reviews are not requested again.

## 8. Reviews fail after the page started streaming

- The product stays on screen. The reviews area shows an error and a retry button.
- 1 server request, 0 browser requests before the retry. One click: 1 browser request, then reviews.

## 9. Leaving a category and coming back

- Load 3 pages, open a product, press Back: 24 products, 0 list requests, scroll position restored.

## 10. Two visitors at once

- 20 interleaved loads as two visitors: each response has only its own visitor's name and cart.

## 11. A newer one-page payload for a three-page list

- Default options: the list becomes 8 products, as the docs say.
- With the documented `shouldReplaceEntry`: the list keeps 24 products.
