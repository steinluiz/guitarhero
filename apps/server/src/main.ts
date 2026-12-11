const webDist = new URL("../../web/dist/", import.meta.url);

Bun.serve({
  port: Number(Bun.env.PORT ?? 8080),
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") return new Response("ok");
    if (pathname === "/ws") return new Response(null, { status: 501 });

    if (pathname === "/" || /^\/assets\/[\w.-]+$/.test(pathname)) {
      const file = Bun.file(
        new URL(pathname === "/" ? "index.html" : pathname.slice(1), webDist),
      );
      if (await file.exists()) return new Response(file);
    }
    return new Response(null, { status: 404 });
  },
});
