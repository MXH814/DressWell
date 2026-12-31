import { createServer } from 'vite';

// The client uses the existing HTTPS gateway. No cloud operations are performed here.
const gateway = 'https://br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com';
const health = new URL('/api/v1/health/ready', gateway);
try {
  const response = await fetch(health, {signal: AbortSignal.timeout(12000), redirect: 'error'});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const result = await response.json();
  if (!result.success || result.data?.status !== 'ready') throw new Error('服务尚未就绪');
} catch (error) {
  console.error('团队网关暂时不可用（' + error.message + '）。请确认 AIDAP 已启动后再试。');
  process.exit(1);
}
const server = await createServer({
  configFile: false,
  envFile: false,
  // Pin the image request to the same branch as the API proxy.
  define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(gateway) },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: { '/api/v1': { target: gateway, changeOrigin: true } },
  },
});
await server.listen();
console.log('已连接团队服务。请用团队环境中的账号登录。');
server.printUrls();
