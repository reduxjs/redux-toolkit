import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { extname, join } from "node:path";
import { makeUsers, type User } from "./data.ts";

const root = join(import.meta.dirname, "..");
const dist = join(root, process.env.APP_DIST ?? "dist");
const port = Number(process.argv[2] ?? 4360);

type Settings = {
  /** Milliseconds to wait, by "METHOD /path" */
  delay: Record<string, number>;
  /** Status to answer with, by "METHOD /path" */
  fail: Record<string, number>;
  /** Leave the load time out of the startup data */
  startupTimestamps: boolean;
  /** Keep sending the first page built for each user, as a page cache would */
  cachePages: boolean;
};

const defaultSettings: Settings = {
  delay: {},
  fail: {},
  startupTimestamps: true,
  cachePages: false,
};

let settings = defaultSettings;
let users = makeUsers();
let log: { method: string; path: string; status: number }[] = [];
let pageCache = new Map<string, string>();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readBody(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text ? JSON.parse(text) : {};
}

function send(
  response: ServerResponse,
  status: number,
  body: string | Buffer,
  type = "application/json",
  headers: Record<string, string> = {},
) {
  response.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    ...headers,
  });
  response.end(body);
}

const template = () => readFileSync(join(dist, "index.html"), "utf8");

/** What a Rails, Django or PHP view would print. It knows nothing about RTK. */
function startupData(user: User | undefined) {
  const loadedAt = settings.startupTimestamps
    ? { fulfilledTimeStamp: Date.now() }
    : {};
  return JSON.stringify({
    version: 1,
    reducerPath: "api",
    queries: [
      {
        endpointName: "getProfile",
        status: "fulfilled",
        data: user ? { id: user.id, name: user.name } : null,
        ...loadedAt,
      },
      ...(user?.recipes.slice(0, 2) ?? []).map((recipe) => ({
        endpointName: "getRecipe",
        originalArgs: recipe.id,
        status: "fulfilled",
        data: recipe,
        ...loadedAt,
      })),
    ],
  }).replaceAll("<", "\\u003c");
}

function page(user: User | undefined) {
  const key = String(user?.id);
  const cached = settings.cachePages ? pageCache.get(key) : undefined;
  const html =
    cached ?? template().replace("%STARTUP_DATA%", () => startupData(user));
  pageCache.set(key, html);
  return html;
}

function serviceWorker() {
  const files = readdirSync(join(dist, "assets")).map(
    (file) => `/assets/${file}`,
  );
  const version = createHash("sha256")
    .update(template() + files.join())
    .digest("hex")
    .slice(0, 8);
  return readFileSync(join(root, "server/service-worker.js"), "utf8")
    .replace("%VERSION%", version)
    .replace('"%FILES%"', JSON.stringify(files));
}

async function answerApi(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  user: User | undefined,
) {
  const route = `${request.method} ${path}`;
  const entry = { method: request.method ?? "", path, status: 0 };
  log.push(entry);
  const reply = (status: number, body: unknown, headers = {}) => {
    entry.status = status;
    send(response, status, JSON.stringify(body), undefined, headers);
  };

  const body = await readBody(request);
  // Read before the delay, so a slow answer holds the older data
  const recipeId = Number(path.match(/^\/api\/recipes\/(\d+)$/)?.[1]);
  const recipe = user?.recipes.find(({ id }) => id === recipeId);
  const snapshot = structuredClone({ user, recipe });
  if (settings.delay[route]) await wait(settings.delay[route]);
  if (settings.fail[route])
    return reply(settings.fail[route], { error: "failed" });

  if (route === "POST /api/sign-in") {
    const found = users.find(({ name }) => name === body.name);
    if (!found) return reply(401, { error: "unknown user" });
    return reply(
      200,
      { id: found.id, name: found.name },
      { "set-cookie": `user=${found.id}; Path=/; HttpOnly` },
    );
  }
  if (route === "POST /api/sign-out") {
    return reply(200, null, { "set-cookie": "user=; Path=/; Max-Age=0" });
  }
  if (route === "GET /api/profile") {
    return reply(200, user ? { id: user.id, name: user.name } : null);
  }
  if (!user) return reply(401, { error: "signed out" });
  if (route === "GET /api/recipes") {
    return reply(
      200,
      snapshot.user?.recipes.map(({ id, title, favorite }) => ({
        id,
        title,
        favorite,
      })),
    );
  }
  if (route === "GET /api/meal-plan") return reply(200, user.mealPlan);
  if (recipe && request.method === "GET") return reply(200, snapshot.recipe);
  if (recipe && request.method === "PATCH") {
    return reply(200, Object.assign(recipe, body));
  }
  return reply(404, { error: "not found" });
}

const types: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
};

createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const userId = request.headers.cookie?.match(/user=(\d+)/)?.[1];
  const user = users.find(({ id }) => id === Number(userId));

  if (path.startsWith("/api/")) return answerApi(request, response, path, user);

  // Only for the tests
  if (path === "/test/settings") {
    settings = { ...settings, ...(await readBody(request)) };
    return send(response, 200, "{}");
  }
  if (path === "/test/reset") {
    settings = defaultSettings;
    users = makeUsers();
    log = [];
    pageCache = new Map();
    return send(response, 200, "{}");
  }
  if (path === "/test/recipe") {
    const change = await readBody(request);
    const target = users[0].recipes.find(({ id }) => id === change.id);
    Object.assign(target ?? {}, change);
    return send(response, 200, "{}");
  }
  if (path === "/test/log") return send(response, 200, JSON.stringify(log));

  if (path === "/sw.js")
    return send(response, 200, serviceWorker(), "text/javascript");
  if (path === "/offline-shell") {
    return send(
      response,
      200,
      template().replace("%STARTUP_DATA%", ""),
      "text/html",
    );
  }
  if (path.startsWith("/assets/")) {
    const file = join(dist, path);
    if (!file.startsWith(join(dist, "assets")) || !existsSync(file)) {
      return send(response, 404, "not found", "text/plain");
    }
    return send(response, 200, readFileSync(file), types[extname(file)], {
      "cache-control": "public, max-age=31536000, immutable",
    });
  }
  return send(response, 200, page(user), "text/html");
}).listen(port, () => console.log(`http://localhost:${port}`));
