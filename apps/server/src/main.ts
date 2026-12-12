import { startServer } from "./transport/server.ts";

const { server, adminToken } = await startServer();
console.log(`Sala: ${server.url}`);
if (adminToken)
  console.log(
    `Catálogo: abra /admin.html#${adminToken} no site (em dev, http://localhost:5173/admin.html#${adminToken})`,
  );
