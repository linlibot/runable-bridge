import { createGatewayApp } from './server.js';
import { StoreManager } from './store.js';

async function main() {
  const cmd = process.argv[2] || 'serve';

  if (cmd === 'print-credentials') {
    const store = new StoreManager();
    await store.init();
    const cfg = store.getConfig();
    console.log(JSON.stringify({ gatewayApiKey: cfg.gatewayApiKey, adminPassword: cfg.adminPassword }, null, 2));
    return;
  }

  if (cmd === 'serve') {
    const app = await createGatewayApp();
    const { host, port } = await app.start();
    const cfg = app.store.getConfig();
    console.log(`runable-bridge listening on http://${host}:${port}`);
    console.log(`Admin Console: http://${host}:${port}/admin`);
    console.log(`Gateway Key Prefix: ${cfg.gatewayApiKey.slice(0, 8)}...`);
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
