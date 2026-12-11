import { startServer } from "./transport/server.ts";

const { server } = await startServer();
console.log(`Sala: ${server.url}`);
