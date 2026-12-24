import { expect, test, type Page } from "@playwright/test";

const DEV = "http://localhost:4361";
const PRODUCTION = "http://localhost:4362";

function consoleOf(page: Page) {
  const messages: string[] = [];
  page.on("console", (message) => {
    if (["warning", "error"].includes(message.type())) {
      messages.push(`${message.type()}: ${message.text().split("\n")[0]}`);
    }
  });
  return messages;
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => "setup" in window);
}

test.describe("how long restored entries stay", () => {
  for (const [name, retainFor, keepUnusedDataFor, checks] of [
    ["defaults", undefined, 60, { 59: true, 61: false }],
    ["retainFor 600", 600, 60, { 599: true, 601: false }],
    [
      "retainFor 40 days",
      40 * 86400,
      60,
      { [24 * 86400]: true, [25 * 86400]: false },
    ],
    ["retainFor Infinity", Infinity, 60, { [60 * 86400]: true }],
  ] as const) {
    test(name, async ({ page }) => {
      await page.clock.install();
      await open(page, PRODUCTION);
      await page.evaluate(
        ([retainFor, keepUnusedDataFor]) => {
          const lab = window.setup({ keepUnusedDataFor });
          Object.assign(window, { lab });
          lab.store.dispatch(
            lab.api.util.hydrate(
              {
                version: 1,
                reducerPath: "api",
                queries: [1, 2].map((id) => ({
                  endpointName: "getNote" as const,
                  originalArgs: id,
                  status: "fulfilled" as const,
                  data: { id, title: "saved" },
                  fulfilledTimeStamp: Date.now(),
                })),
              },
              { retainFor },
            ),
          );
          // Note 2 is read for a moment and then closed
          const reader = lab.store.dispatch(
            lab.api.endpoints.getNote.initiate(2),
          );
          reader.unsubscribe();
        },
        [retainFor, keepUnusedDataFor] as const,
      );
      let now = 0;
      for (const [seconds, kept] of Object.entries(checks)) {
        await page.clock.fastForward((Number(seconds) - now) * 1000);
        now = Number(seconds);
        const keys = await page.evaluate(() =>
          (window as unknown as { lab: { keys(): string[] } }).lab.keys(),
        );
        expect(keys, `after ${seconds} seconds`).toEqual(
          kept ? ["getNote(1)", "getNote(2)"] : [],
        );
      }
    });
  }
});

test.describe("data without a timestamp", () => {
  const run = (
    page: Page,
    order: "saved first" | "page first",
    stamped: boolean,
  ) =>
    page.evaluate(
      ([order, stamped]) => {
        const { api, store, entry } = window.setup();
        const makePayload = (title: string, age: number | undefined) => ({
          version: 1 as const,
          reducerPath: "api" as const,
          queries: [
            {
              endpointName: "getNote" as const,
              originalArgs: 1,
              status: "fulfilled" as const,
              data: { id: 1, title },
              ...(age !== undefined && {
                fulfilledTimeStamp: Date.now() - age,
              }),
            },
          ],
        });
        const saved = makePayload("saved, newer", 60_000);
        const fromPage = makePayload(
          "page, older",
          stamped ? 3600_000 : undefined,
        );
        const payloads =
          order === "saved first" ? [saved, fromPage] : [fromPage, saved];
        payloads.forEach((payload) =>
          store.dispatch(api.util.hydrate(payload)),
        );
        const first = entry().data?.title;
        store.dispatch(
          api.util.updateQueryData("getNote", 1, (draft) => {
            draft.title = "edited";
          }),
        );
        store.dispatch(api.util.hydrate(fromPage));
        return { first, afterEdit: entry().data?.title };
      },
      [order, stamped] as const,
    );

  for (const order of ["saved first", "page first"] as const) {
    test(`with a timestamp, ${order}: newer data and edits stay`, async ({
      page,
    }) => {
      await open(page, PRODUCTION);
      expect(await run(page, order, true)).toEqual({
        first: "saved, newer",
        afterEdit: "edited",
      });
    });
    test(`without a timestamp, ${order}: the page always wins`, async ({
      page,
    }) => {
      await open(page, PRODUCTION);
      const result = await run(page, order, false);
      expect(result.first).toBe("page, older");
      console.log(
        `hydrated again after an edit, ${order}: ${result.afterEdit}`,
      );
    });
  }
});

const good = { id: 1, title: "saved" };
const entry = {
  endpointName: "getNote",
  originalArgs: 1,
  status: "fulfilled",
  data: good,
  fulfilledTimeStamp: 1,
};
const payload = { version: 1, reducerPath: "api", queries: [entry] };

const badPayloads: Record<string, { payload: unknown; schema?: boolean }> = {
  "no payload": { payload: null },
  "wrong version": { payload: { ...payload, version: 2 } },
  "wrong reducerPath": { payload: { ...payload, reducerPath: "old" } },
  "no queries": { payload: { version: 1, reducerPath: "api" } },
  "null entry": { payload: { ...payload, queries: [null] } },
  "entry without data": {
    payload: { ...payload, queries: [{ ...entry, data: undefined }] },
  },
  "entry with no data field": {
    payload: {
      ...payload,
      queries: [
        { endpointName: "getNote", originalArgs: 1, status: "fulfilled" },
      ],
    },
  },
  "removed endpoint": {
    payload: { ...payload, queries: [{ ...entry, endpointName: "getTips" }] },
  },
  "wrong argument type": {
    payload: { ...payload, queries: [{ ...entry, originalArgs: "1" }] },
  },
  "wrong data shape, no schema": {
    payload: { ...payload, queries: [{ ...entry, data: "old shape" }] },
  },
  "wrong data shape, schema": {
    payload: { ...payload, queries: [{ ...entry, data: "old shape" }] },
    schema: true,
  },
};

for (const [mode, url] of [
  ["development", DEV],
  ["production", PRODUCTION],
]) {
  test(`bad payloads in ${mode}`, async ({ page }) => {
    const messages = consoleOf(page);
    await open(page, url);
    for (const [name, { payload, schema }] of Object.entries(badPayloads)) {
      messages.length = 0;
      const result = await page.evaluate(
        async ({ payload, schema }) => {
          const { api, store, entry, keys } = window.setup({ schema });
          let thrown = "";
          try {
            store.dispatch(api.util.hydrate(payload as never));
          } catch (error) {
            thrown = String(error);
          }
          const atOnce = entry().status;
          await new Promise((resolve) => setTimeout(resolve, 50));
          const { status, data, error } = entry();
          return {
            thrown,
            atOnce,
            status,
            data,
            error:
              error instanceof Object && "message" in error
                ? error.message
                : undefined,
            keys: keys(),
          };
        },
        { payload, schema },
      );
      console.log(
        `[${mode}] ${name}: ${JSON.stringify(result)}\n    ${messages.join("\n    ") || "(no message)"}`,
      );
      expect(result.thrown).toBe("");
    }
  });
}

test("an endpoint injected later needs a second hydrate", async ({ page }) => {
  const messages = consoleOf(page);
  await open(page, DEV);
  const result = await page.evaluate(() => {
    const { api, store, inject, keys } = window.setup();
    const payload = {
      version: 1,
      reducerPath: "api",
      queries: [
        {
          endpointName: "getLate",
          status: "fulfilled",
          data: "x",
          fulfilledTimeStamp: 1,
        },
      ],
    } as never;
    store.dispatch(api.util.hydrate(payload));
    const before = keys();
    const lost = store.dispatch(api.util.dehydrate()).queries.length === 0;
    inject();
    const afterInject = keys();
    store.dispatch(api.util.hydrate(payload));
    return { before, lost, afterInject, afterSecond: keys() };
  });
  expect(result).toEqual({
    before: [],
    lost: true,
    afterInject: [],
    afterSecond: ["getLate(undefined)"],
  });
  expect(messages).toHaveLength(1);
});

test("newer data that fails its schema, for an entry that is already good", async ({
  page,
}) => {
  await open(page, PRODUCTION);
  const result = await page.evaluate(async (payload) => {
    const { api, store, entry, requests } = window.setup({ schema: true });
    await store.dispatch(api.endpoints.getNote.initiate(1));
    const newer = structuredClone(payload);
    newer.queries[0].data = "old shape" as never;
    newer.queries[0].fulfilledTimeStamp = Date.now() + 1000;
    store.dispatch(api.util.hydrate(newer as never));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { status: entry().status, data: entry().data, requests };
  }, payload);
  console.log(
    `invalid newer data over a good entry: ${JSON.stringify(result)}`,
  );
});

for (const mode of ["fail", "hang"] as const) {
  test(`good data, then a refetch that ${mode}s`, async ({ page }) => {
    await open(page, PRODUCTION);
    const result = await page.evaluate(async (mode) => {
      const { api, store, entry, network } = window.setup();
      await store.dispatch(api.endpoints.getNote.initiate(1));
      network.mode = mode;
      void store.dispatch(
        api.endpoints.getNote.initiate(1, { forceRefetch: true }),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));

      const save = (options?: Parameters<typeof api.util.dehydrate>[0]) => {
        const text = JSON.stringify(
          store.dispatch(api.util.dehydrate(options)),
        );
        const next = window.setup();
        next.store.dispatch(next.api.util.hydrate(JSON.parse(text)));
        const { status, data } = next.entry();
        return { saved: JSON.parse(text).queries, restored: { status, data } };
      };
      const { status, data, fulfilledTimeStamp } = entry();
      return {
        inStore: { status, data, hasFulfilledTimeStamp: !!fulfilledTimeStamp },
        fulfilledOnly: save({
          shouldDehydrateQuery: (query) => query.status === "fulfilled",
        }),
        defaults: save(),
        withPending: save({ includePending: true }),
      };
    }, mode);
    expect(result.inStore).toEqual({
      status: mode === "fail" ? "rejected" : "pending",
      data: { id: 1, title: "from request" },
      hasFulfilledTimeStamp: true,
    });
    expect(result.fulfilledOnly.saved).toEqual([]);
    console.log(`${mode}: ${JSON.stringify(result, null, 1)}`);
  });
}

test("cost of one save", async ({ page }) => {
  await open(page, PRODUCTION);
  for (const count of [50, 500, 2000]) {
    const result = await page
      .evaluate((count) => {
        const { api, store } = window.setup();
        const text = "Mix everything and bake for 30 minutes. ".repeat(50);
        store.dispatch(
          api.util.hydrate({
            version: 1,
            reducerPath: "api",
            queries: Array.from({ length: count }, (_, id) => ({
              endpointName: "getNote" as const,
              originalArgs: id,
              status: "fulfilled" as const,
              data: { id, title: text },
              fulfilledTimeStamp: 1,
            })),
          }),
        );
        const times: number[] = [];
        let size = 0;
        for (let run = 0; run < 11; run++) {
          const start = performance.now();
          const saved = JSON.stringify(store.dispatch(api.util.dehydrate()));
          JSON.parse(saved);
          localStorage.setItem("cost", saved);
          times.push(performance.now() - start);
          size = saved.length;
        }
        localStorage.removeItem("cost");
        return {
          kB: Math.round(size / 1000),
          ms: times.sort((a, b) => a - b)[5],
        };
      }, count)
      .catch((error: Error) => error.message.split("\n")[0]);
    console.log(`${count} recipes of 2 kB: ${JSON.stringify(result)}`);
  }
});
