// BTD Newsletter Studio — combined static + API server.
// Static files from /web, plus POST /api/generate that streams a draft from Claude.
// Usage: npm start  (or: npm run serve for backwards compat)
// Requires: ANTHROPIC_API_KEY env var for /api/generate. Static files work without it.

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WEB = join(ROOT, "web");
const PORT = Number(process.env.PORT ?? 3000);
const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5";
const MAX_TOKENS = Number(process.env.MAX_TOKENS ?? 2500);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const anthropic = process.env.ANTHROPIC_API_KEY
  ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  : null;

// ---- Simple per-IP rate limit ---------------------------------------------
const buckets = new Map();
const WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_PER_WINDOW = Number(process.env.RATE_LIMIT_PER_HOUR ?? 30);

function getIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",")[0].trim();
  return req.socket.remoteAddress ?? "unknown";
}

function rateLimited(ip) {
  const now = Date.now();
  const bucket = buckets.get(ip) ?? { count: 0, resetAt: now + WINDOW_MS };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + WINDOW_MS;
  }
  bucket.count++;
  buckets.set(ip, bucket);
  return bucket.count > MAX_PER_WINDOW;
}

// ---- Helpers --------------------------------------------------------------
async function readBody(req, limit = 5_000_000) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error("Payload too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

// ---- API: POST /api/generate ---------------------------------------------
async function handleGenerate(req, res) {
  if (!anthropic) {
    return sendJson(res, 500, {
      error:
        "Server is missing ANTHROPIC_API_KEY. Set it in Render → Environment, or use 'Copy prompt' to run manually.",
    });
  }

  const ip = getIp(req);
  if (rateLimited(ip)) {
    return sendJson(res, 429, {
      error: `Rate limit: max ${MAX_PER_WINDOW} drafts per hour from this IP.`,
    });
  }

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (err) {
    return sendJson(res, 400, { error: `Invalid request body: ${err.message}` });
  }

  const { system, user } = body ?? {};
  if (typeof system !== "string" || typeof user !== "string") {
    return sendJson(res, 400, { error: "Missing 'system' or 'user' string." });
  }
  if (system.length + user.length > 900_000) {
    return sendJson(res, 413, { error: "Prompt exceeds 900 KB." });
  }

  // SSE headers
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  res.write(`: connected\n\n`);

  const send = (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  let closed = false;
  req.on("close", () => {
    closed = true;
  });

  try {
    const stream = anthropic.messages.stream({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system,
      messages: [{ role: "user", content: user }],
    });

    for await (const event of stream) {
      if (closed) break;
      if (
        event.type === "content_block_delta" &&
        event.delta?.type === "text_delta" &&
        event.delta.text
      ) {
        send("delta", { text: event.delta.text });
      }
    }

    if (!closed) {
      const final = await stream.finalMessage().catch(() => null);
      send("done", {
        stopReason: final?.stop_reason ?? null,
        usage: final?.usage ?? null,
      });
      res.end();
    }
  } catch (err) {
    console.error("[generate] error:", err?.message ?? err);
    if (!closed) {
      send("error", { error: err?.message ?? "Generation failed" });
      res.end();
    }
  }
}

// ---- Static files ---------------------------------------------------------
async function handleStatic(req, res) {
  let urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (urlPath === "/") urlPath = "/index.html";
  const filePath = join(WEB, urlPath);
  if (!filePath.startsWith(WEB)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  const info = await stat(filePath).catch(() => null);
  if (!info || !info.isFile()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const type = TYPES[extname(filePath)] ?? "application/octet-stream";
  const body = await readFile(filePath);
  res.writeHead(200, {
    "content-type": type,
    "cache-control": extname(filePath) === ".html" ? "no-store" : "public, max-age=300",
  });
  res.end(body);
}

// ---- Router ---------------------------------------------------------------
const server = createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/generate") {
      return await handleGenerate(req, res);
    }
    if (req.method === "GET" && req.url === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        apiConfigured: Boolean(anthropic),
        model: MODEL,
      });
    }
    if (req.method === "GET" || req.method === "HEAD") {
      return await handleStatic(req, res);
    }
    res.writeHead(405);
    res.end("Method not allowed");
  } catch (err) {
    console.error("[server] error:", err);
    if (!res.headersSent) {
      res.writeHead(500);
      res.end("Server error");
    }
  }
});

server.listen(PORT, () => {
  console.log(`\n  BTD Newsletter Studio`);
  console.log(`  \x1b[36mhttp://localhost:${PORT}\x1b[0m`);
  console.log(
    `  anthropic: ${anthropic ? `\x1b[32mconfigured\x1b[0m (${MODEL})` : "\x1b[33mnot configured — /api/generate disabled\x1b[0m"}\n`
  );
});
