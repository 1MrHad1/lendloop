import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("demo/dist", { recursive: true, force: true });
mkdirSync("demo/dist", { recursive: true });

await build({
  entryPoints: ["demo/src/sandbox.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: true,
  outfile: "demo/dist/sandbox.js",
});

cpSync("demo/index.html", "demo/dist/index.html");
cpSync("demo/sandbox.css", "demo/dist/sandbox.css");

console.log("Sandbox built to demo/dist");
