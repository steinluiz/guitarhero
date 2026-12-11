export async function serveStatic(
  request: Request,
  dist: URL,
): Promise<Response> {
  const notFound = () => new Response(null, { status: 404 });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const { pathname } = new URL(request.url);
  let path: string;
  try {
    path = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  } catch {
    return notFound();
  }
  const segments = path.slice(1).split("/");
  // A static URL may only name a file inside the build directory.
  if (
    segments.some(
      (part) =>
        !part ||
        part.startsWith(".") ||
        part.includes("\\") ||
        part.includes(String.fromCharCode(0)),
    )
  ) {
    return notFound();
  }
  // Bun resolves a filesystem URL here. Escape characters that would otherwise change its path.
  const file = Bun.file(
    new URL(segments.map(encodeURIComponent).join("/"), dist),
  );
  if (!(await file.exists())) return notFound();
  const immutable = /^\/assets\/[^/]+-[\w-]{8,}\.[\w.]+$/.test(path);
  return new Response(request.method === "HEAD" ? null : file, {
    headers: {
      "Content-Type": file.type,
      "Content-Length": String(file.size),
      "Cache-Control": immutable
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    },
  });
}
