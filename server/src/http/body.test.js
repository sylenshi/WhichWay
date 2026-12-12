import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import test from "node:test";
import { BodyLimitError, BodyTimeoutError, readBody } from "./body.js";

function listen(server) {
  server.listen(0, "127.0.0.1");
  return once(server, "listening");
}

test("readBody closes the socket after a body exceeds the limit", async () => {
  let incoming;
  const server = http.createServer((req, res) => {
    incoming = req;
    readBody(req, 4).then(
      () => {
        res.writeHead(200);
        res.end("ok");
      },
      (error) => {
        assert.ok(error instanceof BodyLimitError);
        res.once("finish", () => error.close());
        res.once("close", () => error.close());
        res.writeHead(413, { "Content-Type": "text/plain" });
        res.end("no");
      },
    );
  });
  await listen(server);
  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        { hostname: "127.0.0.1", port: server.address().port, method: "POST", path: "/" },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode));
        },
      );
      req.on("error", reject);
      req.end("12345");
    });
    assert.equal(status, 413);
    if (!incoming.destroyed) await once(incoming, "close");
    assert.equal(incoming.destroyed, true);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("readBody closes a body that stops arriving", async () => {
  let incoming;
  const server = http.createServer((req, res) => {
    incoming = req;
    readBody(req, 1_000, 40).then(
      () => {
        res.writeHead(200);
        res.end("ok");
      },
      (error) => {
        assert.ok(error instanceof BodyTimeoutError);
        res.once("finish", () => error.close());
        res.once("close", () => error.close());
        res.writeHead(408, { "Content-Type": "text/plain" });
        res.end("stop");
      },
    );
  });
  await listen(server);
  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        { hostname: "127.0.0.1", port: server.address().port, method: "POST", path: "/" },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode));
        },
      );
      req.on("error", reject);
      req.write("hi");
    });
    assert.equal(status, 408);
    if (!incoming.destroyed) await once(incoming, "close");
    assert.equal(incoming.destroyed, true);
  } finally {
    server.close();
    await once(server, "close");
  }
});