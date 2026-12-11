import { dirname, relative, resolve } from "node:path";

const restrictions = {
  "packages/engine": [],
  "packages/charts": [],
  "packages/protocol": ["zod"],
  "packages/highway": ["pixi.js"],
  "apps/server": ["@gh/engine", "@gh/charts", "@gh/protocol"],
};
const imports = new Bun.Transpiler({ loader: "tsx" });
let failed = false;

for (const [directory, allowed] of Object.entries(restrictions)) {
  for await (const path of new Bun.Glob(
    "**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs}",
  ).scan({
    cwd: directory,
    absolute: true,
  })) {
    const localPath = relative(directory, path);
    if (
      localPath
        .split("/")
        .some((part) => part === "node_modules" || part === "dist")
    )
      continue;
    if (localPath.endsWith(".test.ts")) continue;
    for (const { path: specifier } of imports.scanImports(
      await Bun.file(path).text(),
    )) {
      const resolved = relative(directory, resolve(dirname(path), specifier));
      const local = specifier.startsWith(".") && !resolved.startsWith("..");
      const permitted = allowed.some(
        (name) => specifier === name || specifier.startsWith(`${name}/`),
      );
      const serverBuiltin =
        directory === "apps/server" && /^(node:|bun:|bun$)/.test(specifier);
      if (!local && !permitted && !serverBuiltin) {
        console.error(
          `${directory}/${localPath}: forbidden runtime import ${specifier}`,
        );
        failed = true;
      }
    }
  }
}
if (failed) process.exitCode = 1;
