import { expect, it, vi } from "vitest";

const handler = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start/server-entry", () => ({ default: { fetch: handler } }));

const post = (path: string, body: BodyInit, headers: HeadersInit = {}) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers,
    body,
    duplex: "half",
  } as RequestInit);

it("refuses oversized server-function bodies, also when no size is declared", async () => {
  const server = (await import("./server")).default;
  const chunk = new Uint8Array(100_000);
  let sent = 0;
  const endless = new ReadableStream({
    pull(controller) {
      sent++;
      controller.enqueue(chunk);
    },
  });
  expect((await server.fetch(post("/_serverFn/x", endless), {}, {})).status).toBe(413);
  expect(sent).toBeLessThan(12);
  const encoded = post("/%5FserverFn/x", new Uint8Array(600_000));
  expect((await server.fetch(encoded, {}, {})).status).toBe(413);
  const declared = post("/_serverFn/x", "x", { "content-length": "500000000" });
  expect((await server.fetch(declared, {}, {})).status).toBe(413);
  expect(handler).not.toHaveBeenCalled();
});

it("passes ordinary requests on with the visitor's address", async () => {
  const server = (await import("./server")).default;
  handler.mockImplementation(async (request: Request & { ip?: string }) =>
    Response.json({ body: await request.text(), ip: request.ip }),
  );
  const request = Object.assign(post("/_serverFn/x", "hello"), { ip: "203.0.113.5" });
  const response = await server.fetch(request, {}, {});
  expect(await response.json()).toEqual({ body: "hello", ip: "203.0.113.5" });
  expect(response.headers.get("cache-control")).toBe("no-store");
});
