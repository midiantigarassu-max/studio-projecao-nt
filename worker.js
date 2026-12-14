// Worker do link da recepção: /api/* vai para a API (functions/api/[[rota]].js);
// o resto são os arquivos do app (pasta recepcao), servidos pelo próprio Cloudflare.
// Secrets (Settings › Variables and Secrets): CHAVE_PC.  Banco D1: binding "DB" (wrangler.toml).
import { onRequest } from './functions/api/[[rota]].js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return onRequest({ request, env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    return env.ASSETS.fetch(request);
  },
};
