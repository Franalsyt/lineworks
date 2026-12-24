// Bundles src/ into one self-contained file: dist/Lineworks.html
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const read = (path, encoding = "utf8") => readFile(new URL(path, root), encoding);

// Plain "three" and "three/webgpu" are two builds of one library; ship only the second.
const oneThree = {
  name: "one-three",
  setup(bundler) {
    bundler.onResolve({ filter: /^three$/ }, ({ importer, resolveDir, kind }) =>
      bundler.resolve("three/webgpu", { importer, resolveDir, kind }),
    );
  },
};

/** One script from a source file and everything it imports. */
async function bundle(entry) {
  const { outputFiles } = await build({
    absWorkingDir: new URL(".", root).pathname,
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2022",
    charset: "utf8",
    plugins: [oneThree],
    legalComments: "none", // licences are appended from THIRD_PARTY_NOTICES
    write: false,
  });
  return outputFiles[0].text;
}

const font = await read("src/assets/inter.woff2", "base64");
const parts = {
  "/* build:styles */": (await read("src/styles.css")).replace(
    "./assets/inter.woff2",
    `data:font/woff2;base64,${font}`,
  ),
  // The engine once more, as text: the page starts a worker from it. A closing tag would end it early.
  "/* build:engine */": (await bundle("src/engine/worker.js")).replaceAll("</script", "<\\/script"),
  "/* build:script */": await bundle("src/main.js"),
  "<!-- build:notices -->": `<!--\n${await read("THIRD_PARTY_NOTICES")}-->`,
};

let html = await read("src/index.html");
for (const [marker, content] of Object.entries(parts)) {
  if (html.split(marker).length !== 2) throw Error(`src/index.html needs exactly one ${marker}`);
  html = html.replace(marker, () => content);
}

await mkdir(new URL("dist/", root), { recursive: true });
await writeFile(new URL("dist/Lineworks.html", root), html);
console.log(`dist/Lineworks.html · ${Math.round(Buffer.byteLength(html) / 1024)} KB`);
