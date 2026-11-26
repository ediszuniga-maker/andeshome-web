import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const routes = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/style.css", ["style.css", "text/css"]],
  ["/app.js", ["app.js", "text/javascript"]]
]);

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  const page = routes.get(request.url.split("?")[0]);
  if (!page) {
    response.writeHead(404).end();
    return;
  }

  const [file, type] = page;
  try {
    const content = await readFile(new URL("./src/" + file, import.meta.url));
    response.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch {
    response.writeHead(500).end();
  }
});

server.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () => {
  console.log("http://127.0.0.1:" + server.address().port);
});
