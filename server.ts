import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import chatHandler from "./api/collector/chat.ts";
import { logCorsConfiguration } from "./lib/cors.js";

dotenv.config();

/**
 * Path resolution note
 * --------------------
 * This file is executed in two very different module systems:
 *   - dev  : `tsx server.ts` loads it as ESM (package.json sets "type": "module")
 *   - prod : `node dist/server.cjs` loads the esbuild bundle as CommonJS
 *
 * `import.meta.url` is ESM-only and `__dirname` is CJS-only, so neither can be
 * used unconditionally at the top level of this file. The previous version used
 * `import.meta.url`; esbuild replaces `import.meta` with an empty object when
 * bundling to CJS, so `fileURLToPath(import.meta.url)` received `undefined` and
 * threw `TypeError [ERR_INVALID_ARG_TYPE]` the instant the production bundle
 * was loaded. The server could never boot in production.
 *
 * `process.cwd()` works in both module systems, so it is used as the single
 * source of truth for locating `dist/`. The server is therefore expected to be
 * started from the project root (which is what `npm start` and Cloud Run's
 * default working directory both do).
 */
async function startServer() {
  const app = express();

  // Cloud Run and most PaaS providers inject the listen port as an env var.
  // Falling back to 3000 keeps `npm run dev` working with no env set.
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  // API Route: Collector Concierge Dialogue
  //
  // `app.all` rather than `app.post` so that the OPTIONS preflight and any
  // other method reach the handler. The handler answers OPTIONS itself (204
  // with the CORS headers) and rejects everything except POST with 405. Using
  // `app.post` would leave the preflight to the SPA fallback, which answers
  // with index.html and no CORS headers — the browser then reports a CORS
  // error instead of the real problem.
  app.all("/api/collector/chat", async (req, res) => {
    await chatHandler(req as any, res as any);
  });

  // Health check. Deliberately registered BEFORE the SPA fallback further down,
  // otherwise the catch-all `app.get("*")` would swallow this route and answer
  // with index.html instead of a real health payload.
  app.get("/healthz", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  // Vite integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Static production build. Images, audio and favicons live in `public/`
    // and are copied into `dist/` by Vite at build time, so a single static
    // mount on `dist/` serves the entire site.
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    // Log the CORS allowlist on boot so a misconfigured deployment is visible
    // in the logs rather than surfacing later as a browser CORS error.
    logCorsConfiguration();
    console.log(`Adelana Art Museum Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
