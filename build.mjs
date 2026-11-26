import { access, copyFile, mkdir } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const output = new URL("./dist/", root);

async function exists(url) {
  try {
    await access(url);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

const fromRoot = await exists(new URL("index.html", root));
const source = fromRoot ? root : new URL("./src/", root);
const image = await exists(new URL("recepcion.webp", source))
  ? "recepcion.webp"
  : "recepción.webp";
const assets = [
  ["index.html", "index.html"],
  ["style.css", "style.css"],
  ["app.js", "app.js"],
  [image, "recepcion.webp"],
  ["retiro.webp", "retiro.webp"]
];

await mkdir(output, { recursive: true });
await Promise.all(assets.map(([file, name]) =>
  copyFile(new URL(file, source), new URL(name, output))
));
console.log("Sitio generado en dist/");
