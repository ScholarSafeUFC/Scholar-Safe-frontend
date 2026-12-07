import { defineConfig, loadEnv } from 'vite';

// Em desenvolvimento, o Vite repassa as rotas do backend (proxy). Assim o navegador
// fala com uma única origem: o cookie de sessão (httponly) funciona e não é preciso CORS.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.BACKEND_URL || 'http://localhost:8000';
  const proxied = ['/api', '/login', '/logout', '/docs', '/openapi.json'];

  return {
    server: {
      port: 5173,
      proxy: Object.fromEntries(proxied.map((p) => [p, { target, changeOrigin: true }])),
    },
    preview: {
      port: 4173,
      proxy: Object.fromEntries(proxied.map((p) => [p, { target, changeOrigin: true }])),
    },
  };
});
