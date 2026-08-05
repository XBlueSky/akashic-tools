import { defineConfig } from "tsup";

export default defineConfig({
  entry: { "akashic-docs-packer": "src/cli.ts" },
  format: ["cjs"],
  outDir: "dist",
  clean: true,
  bundle: true,
  splitting: false,
  sourcemap: false,
  noExternal: [/.*/],
  platform: "node",
  target: "node22",
  minify: false,
  dts: false,
});
