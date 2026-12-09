import { createHash } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createMasterRoutes } from "../../src/internal/master-routes";
import { errorResponse } from "../../src/platform/http";

/** INV-20261209-001: `POST /stock/lots` accepts the edited document's `heldIds` and passes them to the candidate read. */
describe("UT-INV-20261209-001 stock lots route heldIds", () => {
  const token = "t".repeat(40);
  const logger = { error: () => undefined, warn: () => undefined, info: () => undefined } as never;
  const queries: unknown[][] = [];
  const db = { $queryRaw: async (...args: unknown[]) => { queries.push(args); return []; } } as never;
  const app = new Hono();
  app.route("/", createMasterRoutes({ db, logger, tokenDigest: createHash("sha256").update(token, "utf8").digest() }));
  app.onError((error, c) => errorResponse(c as never, error, logger));
  const post = (body: unknown) => app.request("/stock/lots", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const KEY = "OLac9c62be451163595fc8533f5012d848";

  it("accepts lotKeys alone and with heldIds (a v7 uuid)", async () => {
    const plain = await post({ lotKeys: [KEY] });
    expect(plain.status, await plain.clone().text()).toBe(200);
    const held = await post({ lotKeys: [KEY], heldIds: ["01a23ff5-ec6e-706c-a223-7e6dbc795c8f"] });
    expect(held.status, await held.clone().text()).toBe(200);
  });
  it("refuses a non-uuid held id and more than 200", async () => {
    expect((await post({ lotKeys: [KEY], heldIds: ["x"] })).status).toBe(422);
    expect((await post({ lotKeys: [KEY], heldIds: Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`) })).status).toBe(422);
  });
});
