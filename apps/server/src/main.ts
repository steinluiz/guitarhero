import { startServer } from "./transport/server.ts";

const { server, adminToken } = await startServer();
console.log(`Server: ${server.url}`);
if (adminToken)
  console.log(
    `Catalog: open /admin.html#${adminToken} on the site (in dev, http://localhost:5173/admin.html#${adminToken})`,
  );
