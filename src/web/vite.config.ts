import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { type Plugin, defineConfig } from "vite";

// The web app. From the repository root: npm run web (development server),
// npm run web:build (static files in dist/web). It has two pages: index.html,
// which turns speech and text into a model, and nest.html, the NestJS viewer.

/**
 * API keys live in the page, so the built page may load only its own scripts and
 * talk only to the APIs it uses. Left out in development, where Vite's own
 * inline scripts and websocket need more.
 */
const contentSecurityPolicy = (connect: string): string =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'", // CodeMirror adds its styles at runtime; React Flow places nodes with inline styles
    "img-src 'self' data:",
    `connect-src ${connect}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");

/** The NestJS viewer holds no keys and calls no API: it only reads models from where it is served. */
const CONNECT = {
  "/index.html": "https://api.anthropic.com wss://stt-rt.soniox.com wss://api.deepgram.com",
  "/nest.html": "'self'",
} as const;

function contentSecurityPolicyTag(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: (_html, context) => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: contentSecurityPolicy(CONNECT[context.path as keyof typeof CONNECT] ?? "'none'") },
        injectTo: "head-prepend",
      },
    ],
  };
}

/**
 * Lets the NestJS viewer open application models that live outside this
 * repository, on the development and preview servers only: the built page has no such folder. A model describes somebody's application, so
 * it stays in that application's own project (its `.shchn` folder) and is never
 * copied here. Name the folder in SHCHN_NEST_DIR, or link it at out/nest, which
 * git ignores. The viewer then lists its `*.model.yaml` files.
 */
function nestModels(): Plugin {
  const page = fileURLToPath(new URL(".", import.meta.url));
  const folder = process.env.SHCHN_NEST_DIR ? resolve(process.env.SHCHN_NEST_DIR) : resolve(page, "../../out/nest");
  const isModel = (name: string): boolean => /^[\w.-]+\.model\.ya?ml$/.test(name);
  const serve = (request: IncomingMessage, response: ServerResponse): void => {
    const name = decodeURIComponent((request.url ?? "/").split("?")[0]?.slice(1) ?? "");
    if (name === "index.json") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(existsSync(folder) ? readdirSync(folder).filter(isModel).sort() : []));
    } else if (isModel(name) && existsSync(join(folder, name))) {
      response.setHeader("Content-Type", "text/yaml; charset=utf-8");
      response.end(readFileSync(join(folder, name)));
    } else {
      response.statusCode = 404;
      response.end();
    }
  };
  return {
    name: "nest-models",
    configureServer: (server) => void server.middlewares.use("/nest-models", serve),
    configurePreviewServer: (server) => void server.middlewares.use("/nest-models", serve),
  };
}

export default defineConfig({
  plugins: [react(), contentSecurityPolicyTag(), nestModels()],
  server: { port: 5173, strictPort: true },
  worker: { format: "es" },
  build: {
    outDir: fileURLToPath(new URL("../../dist/web", import.meta.url)),
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        nest: fileURLToPath(new URL("./nest.html", import.meta.url)),
      },
    },
    // The page is React and CodeMirror (~170 kB gzipped); the worker carries the Anthropic SDK.
    chunkSizeWarningLimit: 800,
  },
});
