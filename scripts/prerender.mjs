import { readFile, rm, writeFile } from "node:fs/promises";

const { render } = await import("../.ssr/entry-server.js");
const html = await readFile("dist/index.html", "utf8");
const marker = "<!--app-->";
if (html.split(marker).length !== 2) throw new Error("app marker not found exactly once in dist/index.html");
await writeFile("dist/index.html", html.replace(marker, () => render()));
await rm(".ssr", { recursive: true, force: true });
