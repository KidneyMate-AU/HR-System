// Hostinger compatibility build; normal Netlify builds remain unchanged.
import { readFile, writeFile, access } from "node:fs/promises";
import { dirname, resolve, relative } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { spawnSync } from "node:child_process";

for (const path of ["next.config.mjs", "next.config.hostinger.compat.mjs", "postcss.config.mjs", "tsconfig.hostinger.json"]) {
  try {
    await access(path);
    throw new Error("Refusing to overwrite existing " + path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
// Hostinger generates a wrapper which imports the original configuration using
// an extensionless *.next.config name. Resolve it without discarding the wrapper.
const converted = new Map();
async function convertConfig(input, output) {
  if (converted.has(input)) return converted.get(input);
  converted.set(input, output);
  let source = stripTypeScriptTypes(await readFile(input, "utf8"), { mode: "strip" });
  source = source.replaceAll('"next/constants"', '"next/constants.js"')
    .replaceAll("'next/constants'", "'next/constants.js'");
  const imports = [...source.matchAll(/(['"])(\.\/[^'"]+\.next\.config(?:\.[cm]?[jt]s)?)\1/g)];
  for (const match of imports) {
    const spec = match[2];
    let found;
    for (const suffix of ["", ".ts", ".js", ".mjs"]) {
      const candidate = resolve(dirname(input), spec + suffix);
      try { await access(candidate); found = candidate; break; }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    if (!found) throw new Error("Cannot resolve Hostinger config module " + spec);
    const target = found + ".compat.mjs";
    await convertConfig(found, target);
    const replacement = "./" + relative(dirname(output), target).replaceAll("\\", "/");
    source = source.replaceAll(match[0], JSON.stringify(replacement));
  }
  await writeFile(output, source, { flag: "wx" });
  return output;
}
await convertConfig(resolve("next.config.ts"), resolve("next.config.hostinger.compat.mjs"));
await writeFile("tsconfig.hostinger.json", JSON.stringify({
  extends: "./tsconfig.json", exclude: ["node_modules", "tests", "e2e"]
}, null, 2) + "\n", { flag: "wx" });
await writeFile("next.config.mjs", [
  'import original from "./next.config.hostinger.compat.mjs";',
  'export default async function config(phase, context) {',
  '  const base = typeof original === "function" ? await original(phase, context) : await original;',
  '  return { ...base, typescript: { ...base.typescript, tsconfigPath: "tsconfig.hostinger.json" } };',
  '}', ''
].join("\n"), { flag: "wx" });
await writeFile("postcss.config.mjs",
  'export default { plugins: { "@tailwindcss/postcss": {} } };\n', { flag: "wx" });
function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run("npm", ["install", "--no-save", "--package-lock=false", "@tailwindcss/postcss@4.3.3", "postcss@8"]);
run(process.execPath, ["node_modules/next/dist/bin/next", "build", "--webpack"]);
