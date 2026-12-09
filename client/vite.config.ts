import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import { geocodeDevFallback } from "./dev-geocode-plugin.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function rewriteRemoteSessionCookies(proxy: {
  on(
    event: "proxyRes",
    listener: (proxyRes: { headers: { [key: string]: string | string[] | undefined } }) => void,
  ): void;
}) {
  proxy.on("proxyRes", (proxyRes) => {
    const setCookie = proxyRes.headers["set-cookie"];
    if (!Array.isArray(setCookie) || !setCookie.length) return;
    proxyRes.headers["set-cookie"] = setCookie.map((cookie) =>
      cookie.replace(/;\s*Secure/gi, "").replace(/;\s*Domain=[^;]+/gi, ""),
    );
  });
}

type ProxyLike = {
  on(event: "error", listener: (err: Error, req: unknown, res: { writeHead: (code: number, headers: Record<string, string>) => void; end: (body: string) => void; headersSent?: boolean }) => void): void;
  on(event: "proxyRes", listener: (proxyRes: { headers: { [key: string]: string | string[] | undefined } }) => void): void;
};

function configureApiProxy(proxy: ProxyLike, remoteApi: string | undefined) {
  proxy.on("error", (err, _req, res) => {
    if (res.headersSent) return;
    const message = remoteApi
      ? `Could not reach remote API at ${remoteApi}. Check the host or use local API (unset DEV_API_ORIGIN).`
      : "Local API is not running. Start the full stack from the repo root: npm run dev";
    console.error("[vite] /api proxy error:", err.message);
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: message }));
  });
  if (remoteApi) rewriteRemoteSessionCookies(proxy);
}

export default defineConfig(({ mode }) => {
  loadEnv(mode, repoRoot, "");
  // Only proxy remotely when DEV_API_ORIGIN is set on the process (npm run dev:test).
  // A value only in .env is ignored so `npm run dev` always uses the local API on :3847.
  const remoteApi = process.env.DEV_API_ORIGIN?.trim();
  const proxyTarget = remoteApi || "http://127.0.0.1:3847";
  const proxyCommon: ProxyOptions = {
    target: proxyTarget,
    changeOrigin: true,
    cookieDomainRewrite: "",
    secure: proxyTarget.startsWith("https"),
    configure: (proxy) => configureApiProxy(proxy as ProxyLike, remoteApi),
  };

  return {
    plugins: [react(), tailwindcss(), ...(remoteApi ? [geocodeDevFallback()] : [])],
    server: {
      host: true,
      port: 3848,
      proxy: {
        "/api": proxyCommon,
        "/media": proxyCommon,
      },
    },
  };
});
