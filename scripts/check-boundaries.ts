import { dirname, relative, resolve, sep } from "node:path";

const restrictions = {
  "packages/engine": [],
  "packages/charts": [],
  "packages/protocol": ["zod"],
  "packages/highway": ["pixi.js"],
};
const server = "apps/server";
const imports = new Bun.Transpiler({ loader: "tsx" });
let failed = false;

function matchesPackage(specifier: string, name: string): boolean {
  return specifier === name || specifier.startsWith(`${name}/`);
}

for (const directory of [...Object.keys(restrictions), server]) {
  const sources = new Bun.Glob("**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs}").scan({
    cwd: directory,
    absolute: true,
  });
  for await (const path of sources) {
    const localPath = relative(directory, path);
    if (
      localPath
        .split(sep)
        .some((part) => part === "node_modules" || part === "dist")
    )
      continue;
    if (localPath.endsWith(".test.ts")) continue;

    // scanImports omits type-only imports. Biome checks their module names.
    for (const { path: specifier } of imports.scanImports(
      await Bun.file(path).text(),
    )) {
      const resolved = resolve(dirname(path), specifier);
      const isRelative =
        specifier.startsWith("./") || specifier.startsWith("../");
      let forbidden: boolean;
      if (directory === server) {
        forbidden =
          ["react", "react-dom", "@gh/highway"].some((name) =>
            matchesPackage(specifier, name),
          ) ||
          (isRelative &&
            resolved.startsWith(`${resolve("packages/highway")}${sep}`));
      } else {
        const local =
          isRelative && resolved.startsWith(`${resolve(directory)}${sep}`);
        const allowed = restrictions[directory as keyof typeof restrictions];
        forbidden =
          !local && !allowed.some((name) => matchesPackage(specifier, name));
      }
      if (forbidden) {
        console.error(
          `${directory}/${localPath}: forbidden runtime import ${specifier}`,
        );
        failed = true;
      }
    }
  }
}

if (failed) process.exitCode = 1;
