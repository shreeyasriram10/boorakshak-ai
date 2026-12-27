import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Runs the files in api/ during `npm run dev`, the way Vercel does in production. */
const localApi = (): Plugin => ({
  name: 'local-api', apply: 'serve',
  configureServer(server) {
    process.env.STORE_DIR ??= '.data';
    server.middlewares.use(async (req, res, next) => {
      const name = /^\/api\/([a-z]+)(?:\?|$)/.exec(req.url ?? '')?.[1]; if (!name) return next();
      try {
        const mod = await server.ssrLoadModule(`/api/${name}.ts`); const run = mod[req.method ?? 'GET'];
        if (!run) { res.statusCode = 405; return res.end(); }
        const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
        const r: Response = await run(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined }));
        res.statusCode = r.status; r.headers.forEach((v, k) => res.setHeader(k, v)); res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) { server.config.logger.error(String(e)); res.statusCode = 500; res.end('{"error":"See the terminal"}'); }
    });
  },
});

export default defineConfig({ plugins: [react(), localApi()], server: { port: 5173 } });
