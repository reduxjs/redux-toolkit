import {
  ageSaved,
  changeSaved,
  expect,
  offlineReady,
  readSaved,
  savedNames,
  savedTitle,
  seen,
  STORAGE_KEY,
  test,
  waitForSave,
  watch,
} from "./helpers.ts";

const heading = "h1";

test("first visit: startup data needs no request", async ({ page, server }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Rye bread" })).toBeVisible();
  expect(await server.calls()).toEqual(["GET recipes"]);
  expect(await seen(page)).not.toContain("Loading profile");

  await page.getByRole("link", { name: "Lemon cake" }).click();
  await expect(page.locator(heading)).toHaveText("Lemon cake");
  expect(await server.calls()).toEqual(["GET recipes"]);
  expect(await seen(page)).not.toContain("Loading recipe\n");

  await waitForSave(page);
  expect(await savedNames(page)).toEqual([
    "getProfile()",
    "getRecipe(1)",
    "getRecipe(2)",
    "getRecipes()",
  ]);
});

test("reload online with recent data: no requests, no loading text", async ({
  page,
  server,
}) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await waitForSave(page);
  await page.reload();
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await page.waitForTimeout(300);
  expect(await server.calls()).toEqual(["GET recipes/3"]);
  expect(await seen(page)).not.toContain("Loading");
});

test("reload online with old data: shows it, then updates", async ({
  page,
  server,
}) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await waitForSave(page);
  await ageSaved(page, 3600);
  await server.changeRecipe({ id: 3, title: "Better rye bread" });
  await server.settings({ delay: { "GET /api/recipes/3": 300 } });

  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await expect(page.locator(heading)).toHaveText("Better rye bread");
  expect(await server.calls()).toEqual(["GET recipes/3", "GET recipes/3"]);
  expect(await seen(page)).not.toContain("Loading");
  await waitForSave(page);
  expect(await savedTitle(page, 3)).toBe("Better rye bread");
});

test("reload offline twice: saved recipes stay", async ({
  page,
  server,
  context,
}) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await offlineReady(page);
  await waitForSave(page);
  await ageSaved(page, 3600);
  await context.setOffline(true);

  for (const visit of ["first", "second"]) {
    await page.goto("/recipes/3");
    await expect(page.locator(heading), `${visit} offline visit`).toHaveText(
      "Rye bread",
    );
    await expect(page.getByRole("status")).toContainText("Offline");
    expect(await seen(page)).not.toContain("Loading");
    await waitForSave(page);
    expect(
      await savedNames(page),
      `after the ${visit} offline visit`,
    ).toContain("getRecipe(3)");
  }
  expect(await server.calls()).toEqual(["GET recipes/3"]);
});

test("reload while a refetch is running keeps the saved recipe", async ({
  page,
  server,
}) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await waitForSave(page);
  await ageSaved(page, 3600);
  await server.settings({ delay: { "GET /api/recipes/3": 10_000 } });

  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await waitForSave(page);
  expect(await savedNames(page)).toContain("getRecipe(3)");

  await page.reload();
  await expect(page.locator(heading)).toHaveText("Rye bread");
  expect(await seen(page)).not.toContain("Loading");
});

test("opening an unsaved recipe offline explains why it is missing", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Rye bread" })).toBeVisible();
  await offlineReady(page);
  await context.setOffline(true);
  await page.getByRole("link", { name: "Rye bread" }).click();
  await expect(
    page.getByText("This recipe is not saved for offline use"),
  ).toBeVisible();
});

test("coming back online refreshes the visible queries", async ({
  page,
  server,
  context,
}) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await offlineReady(page);
  await waitForSave(page);
  await ageSaved(page, 3600);
  await context.setOffline(true);
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await server.changeRecipe({ id: 3, title: "Better rye bread" });
  const before = (await server.calls()).length;

  await context.setOffline(false);
  await expect(page.locator(heading)).toHaveText("Better rye bread");
  await expect(page.getByRole("status")).toHaveCount(0);
  expect((await server.calls()).slice(before).sort()).toEqual([
    "GET profile",
    "GET recipes/3",
  ]);
  expect(await seen(page)).not.toContain("Loading");
});

test("rename, then reload", async ({ page, server }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Rye bread" }).click();
  await page.getByLabel("Title").fill("Dark rye bread");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.locator(heading)).toHaveText("Dark rye bread");
  await waitForSave(page);
  expect((await server.calls()).slice(-2)).toEqual([
    "PATCH recipes/3",
    "GET recipes/3",
  ]);
  await page.reload();
  await expect(page.locator(heading)).toHaveText("Dark rye bread");
  expect(await seen(page)).not.toContain("Rye bread");
  await page.getByRole("link", { name: "Recipes" }).click();
  await expect(
    page.getByRole("link", { name: "Dark rye bread" }),
  ).toBeVisible();
  expect(await seen(page)).not.toContain("Rye bread");
});

test("rename, then reload immediately", async ({ page }) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await waitForSave(page);
  await page.getByLabel("Title").fill("Dark rye bread");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.locator(heading)).toHaveText("Dark rye bread");
  await page.reload();
  await expect(page.locator(heading)).toHaveText("Dark rye bread");
  expect(await seen(page)).not.toContain("Rye bread");
});

test("favorite, then reload", async ({ page, server }) => {
  await server.settings({ delay: { "PATCH /api/recipes/3": 300 } });
  await page.goto("/recipes/3");
  const favorite = page.getByRole("button", { name: "Favorite" });
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  expect(await server.calls()).toEqual(["GET recipes/3", "PATCH recipes/3"]);
  await waitForSave(page);
  await page.reload();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
});

test("a favorite that fails is undone, also in storage", async ({
  page,
  server,
}) => {
  await server.settings({
    delay: { "PATCH /api/recipes/3": 1500 },
    fail: { "PATCH /api/recipes/3": 500 },
  });
  await page.goto("/recipes/3");
  const favorite = page.getByRole("button", { name: "Favorite" });
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  await waitForSave(page);
  await page.reload();
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
});

test("editing offline says that it was not saved", async ({
  page,
  context,
}) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await offlineReady(page);
  await context.setOffline(true);
  await page.getByLabel("Title").fill("Dark rye bread");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByRole("alert")).toHaveText("Your change was not saved");
  await expect(page.locator(heading)).toHaveText("Rye bread");
});

test("the code-split meal plan is still saved after a visit that never opens it", async ({
  page,
  context,
  server,
}) => {
  await page.goto("/meal-plan");
  await expect(page.getByText("Monday: Lemon cake")).toBeVisible();
  await offlineReady(page);
  await waitForSave(page);
  expect(await savedNames(page)).toContain("getMealPlan()");

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Rye bread" })).toBeVisible();
  await waitForSave(page);
  expect(await savedNames(page)).toContain("getMealPlan()");

  await context.setOffline(true);
  await page.goto("/");
  await page.getByRole("link", { name: "Meal plan" }).click();
  await expect(page.getByText("Monday: Lemon cake")).toBeVisible();
  expect(await seen(page)).not.toContain("Loading meal plan");
  expect(
    (await server.calls()).filter((call) => call.includes("meal")),
  ).toHaveLength(1);
});

test("newer startup data replaces saved data", async ({ page, server }) => {
  await page.goto("/recipes/1");
  await expect(page.locator(heading)).toHaveText("Lemon cake");
  await waitForSave(page);
  await server.changeRecipe({ id: 1, title: "Lime cake" });
  await page.goto("/recipes/1");
  await expect(page.locator(heading)).toHaveText("Lime cake");
  expect(await seen(page)).not.toContain("Lemon cake");
  expect(await server.calls()).toEqual([]);
});

test("newer saved data is kept when the page is an old copy", async ({
  page,
  server,
}) => {
  await server.settings({ cachePages: true });
  await page.goto("/recipes/1");
  await page.getByLabel("Title").fill("Lime cake");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.locator(heading)).toHaveText("Lime cake");
  await waitForSave(page);
  await page.reload();
  await expect(page.locator(heading)).toHaveText("Lime cake");
  expect(await seen(page)).not.toContain("Lemon cake");
});

// The documented result of leaving out `fulfilledTimeStamp`, not what a user wants
test("an old page without timestamps replaces a newer saved edit", async ({
  page,
  server,
}) => {
  await server.settings({ cachePages: true, startupTimestamps: false });
  await page.goto("/recipes/1");
  await page.getByLabel("Title").fill("Lime cake");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.locator(heading)).toHaveText("Lime cake");
  await waitForSave(page);
  expect(await savedTitle(page, 1)).toBe("Lime cake");
  const callsBefore = (await server.calls()).length;
  await page.reload();
  await expect(page.locator(heading)).toHaveText("Lemon cake");
  await waitForSave(page);
  expect(await savedTitle(page, 1)).toBe("Lemon cake");
  expect((await server.calls()).slice(callsBefore)).toEqual([]);
});

for (const [name, text] of Object.entries({
  "not JSON": '{"version":1,"quer',
  null: "null",
  "an empty object": "{}",
  "an array": "[]",
  "queries is a string": '{"version":1,"reducerPath":"api","queries":"x"}',
  "entries are null": '{"version":1,"reducerPath":"api","queries":[null]}',
  "an entry without data":
    '{"version":1,"reducerPath":"api","queries":[{"endpointName":"getRecipes","status":"fulfilled","fulfilledTimeStamp":9999999999999}]}',
  "wrong version": '{"version":99,"reducerPath":"api","queries":[]}',
  "wrong reducerPath": '{"version":1,"reducerPath":"old","queries":[]}',
})) {
  test(`bad saved data: ${name}`, async ({ page }) => {
    await page.goto("/");
    await waitForSave(page);
    await changeSaved(page, () => text);
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Rye bread" })).toBeVisible();
    await waitForSave(page);
    expect((await readSaved(page))?.version).toBe(1);
    expect(await savedNames(page)).toContain("getRecipes()");
  });
}

test("saved data from an older app version", async ({ page, server }) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await waitForSave(page);
  await page.goto("/recipes/4");
  await expect(page.locator(heading)).toHaveText("Pea risotto");
  await waitForSave(page);
  await changeSaved(page, (saved) => {
    const recipe = saved.queries.find((query) => query.originalArgs === 3);
    if (!recipe) throw new Error("Recipe 3 is not saved");
    // This version stored the ingredients as one string
    recipe.data = { id: 3, title: "Rye bread", ingredients: "flour, eggs" };
    saved.queries.unshift({
      endpointName: "getTips",
      status: "fulfilled",
      data: ["Use less salt"],
      fulfilledTimeStamp: Date.now(),
    });
  });

  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await expect(page.getByText("200 g flour")).toBeVisible();
  await page.getByRole("link", { name: "Recipes" }).click();
  await page.getByRole("link", { name: "Pea risotto" }).click();
  await expect(page.locator(heading)).toHaveText("Pea risotto");
  expect(
    (await server.calls()).filter((call) => call === "GET recipes/4"),
  ).toHaveLength(1);
});

test("two tabs: one tab does not remove what the other saved", async ({
  page,
  context,
  problems,
}) => {
  const other = await context.newPage();
  await watch(other, problems);
  await page.goto("/");
  await other.goto("/");
  await page.getByRole("link", { name: "Rye bread" }).click();
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await waitForSave(page);
  await other.getByRole("link", { name: "Pea risotto" }).click();
  await expect(other.locator(heading)).toHaveText("Pea risotto");
  await waitForSave(other);
  expect(await savedNames(page)).toEqual(
    expect.arrayContaining(["getRecipe(3)", "getRecipe(4)"]),
  );
});

test("two tabs: an old tab does not save an old title over an edit", async ({
  page,
  context,
  problems,
}) => {
  const other = await context.newPage();
  await watch(other, problems);
  await page.goto("/recipes/3");
  await other.goto("/recipes/3");
  await expect(other.locator(heading)).toHaveText("Rye bread");
  await waitForSave(other);
  await page.getByLabel("Title").fill("Dark rye bread");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.locator(heading)).toHaveText("Dark rye bread");
  await waitForSave(page);
  await other.getByRole("link", { name: "Recipes" }).click();
  await expect(other.getByRole("link", { name: "Pea risotto" })).toBeVisible();
  await waitForSave(other);
  expect(await savedTitle(page, 3)).toBe("Dark rye bread");
});

test("two tabs: signing out in one signs out the other", async ({
  page,
  context,
  problems,
}) => {
  const other = await context.newPage();
  await watch(other, problems);
  await page.goto("/recipes/3");
  await other.goto("/recipes/4");
  await expect(other.locator(heading)).toHaveText("Pea risotto");
  await waitForSave(other);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Sign in as Ana")).toBeVisible();
  await expect(other.getByText("Sign in as Ana")).toBeVisible();
  await waitForSave(other);
  const text = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(text).not.toMatch(/bread|risotto|"Ana"/);
});

test("signing out clears everything, even with a request running", async ({
  page,
  server,
  context,
}) => {
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await offlineReady(page);
  await waitForSave(page);
  await server.settings({ delay: { "GET /api/recipes/4": 800 } });
  await page.getByRole("link", { name: "Recipes" }).click();
  await page.getByRole("link", { name: "Pea risotto" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Sign in as Ana")).toBeVisible();
  await page.waitForTimeout(2500);

  const text = await page.evaluate(async () => {
    const parts = [JSON.stringify({ ...localStorage })];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname.startsWith("/assets/")) continue;
        parts.push((await (await cache.match(request))?.text()) ?? "");
      }
    }
    return parts.join("\n");
  });
  expect(text).not.toMatch(/Rye bread|Lemon cake|risotto|"Ana"/);

  await page.reload();
  await expect(page.getByText("Sign in as Ana")).toBeVisible();
  await context.setOffline(true);
  await page.goto("/recipes/3");
  await expect(page.getByText(/sign in/i).first()).toBeVisible();
  expect(await seen(page)).not.toContain("Rye bread");

  await context.setOffline(false);
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in as Ben" }).click();
  await expect(page.getByRole("link", { name: "Fish tacos" })).toBeVisible();
  await page.getByRole("link", { name: "Corn bread" }).click();
  await expect(page.locator(heading)).toHaveText("Corn bread");
  expect(await seen(page)).not.toMatch(
    /Rye bread|Lemon cake|as Ana\n?.*Recipes/,
  );
});

test("unread and closed recipes are still saved after an hour", async ({
  page,
  context,
}) => {
  await page.clock.install();
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
  await offlineReady(page);
  await page.clock.runFor(1500);
  await page.goto("/recipes/4");
  await expect(page.locator(heading)).toHaveText("Pea risotto");
  await page.getByRole("link", { name: "Recipes" }).click();
  await expect(page.getByRole("link", { name: "Rye bread" })).toBeVisible();
  await page.clock.runFor(3600_000);
  await page.clock.runFor(1500);
  expect(await savedNames(page)).toEqual(
    expect.arrayContaining(["getRecipe(3)", "getRecipe(4)"]),
  );
  await context.setOffline(true);
  await page.goto("/recipes/3");
  await expect(page.locator(heading)).toHaveText("Rye bread");
});

test("storage key is the only thing in localStorage", async ({ page }) => {
  await page.goto("/");
  await waitForSave(page);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([
    STORAGE_KEY,
  ]);
});
