import { expect, test } from "bun:test";

test("workspace imports respect the package boundaries", () => {
  const result = Bun.spawnSync(
    [process.execPath, "scripts/check-boundaries.ts"],
    {
      cwd: `${import.meta.dir}/..`,
    },
  );
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
});
