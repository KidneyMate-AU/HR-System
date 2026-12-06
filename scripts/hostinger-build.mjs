// Hostinger compatibility build; normal Netlify builds remain unchanged.
import { readFile, writeFile, access } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { spawnSync } from "node:child_process";

for (const path of ["next.config.mjs", ".babelrc.json", "postcss.config.mjs"]) {
  try {
    await access(path);
    throw new Error(`Refusing to overwrite existing ${path}`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const source = await readFile("next.config.ts", "utf8");
const config = stripTypeScriptTypes(source, { mode: "strip" })
  .replace('from "next/constants"', 'from "next/constants.js"');
await writeFile("next.config.mjs", config, { flag: "wx" });
await writeFile(".babelrc.json", JSON.stringify({ presets: ["next/babel"] }) + "\n", { flag: "wx" });
await writeFile("postcss.config.mjs",
  'export default { plugins: { "@tailwindcss/postcss": {} } };\n', { flag: "wx" });

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run("npm", ["install", "--no-save", "--package-lock=false", "@tailwindcss/postcss@4.3.3", "postcss@8"]);
run(process.execPath, ["node_modules/next/dist/bin/next", "build", "--webpack"]);
