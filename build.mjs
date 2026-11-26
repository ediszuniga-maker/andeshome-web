import { copyFile, mkdir } from "node:fs/promises";

const output = new URL("./dist/", import.meta.url);
await mkdir(output, { recursive: true });
await Promise.all(
  ["index.html", "style.css", "app.js"].map(file =>
    copyFile(new URL("./src/" + file, import.meta.url), new URL(file, output))
  )
);
console.log("Sitio generado en dist/");
