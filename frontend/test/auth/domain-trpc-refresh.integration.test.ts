import { afterEach, describe, expect, it, vi } from "vitest";
import { AUTH_REFRESH_UNAUTHORIZED_EVENT, createDomainTrpcFetch, renewAccessResult } from "@/lib/domain-trpc-fetch";

afterEach(() => vi.unstubAllGlobals());

describe("domain refresh boundary integration", () => {
  it("retries one protected read only after refresh succeeds", async () => {
    const calls: RequestInfo[] = [];
    const server = vi.fn(async (input: RequestInfo) => {
      calls.push(input);
      if (input === "/api/master/trpc/permission.mine") {
        return calls.filter((call) => call === input).length === 1 ? new Response(null, { status: 401 }) : new Response("ok", { status: 200 });
      }
      return new Response(null, { status: 204 });
    });

    const response = await createDomainTrpcFetch(server as typeof fetch)("/api/master/trpc/permission.mine", { method: "GET" });

    expect(response.status).toBe(200);
    expect(calls).toEqual(["/api/master/trpc/permission.mine", "/api/auth/refresh", "/api/master/trpc/permission.mine"]);
  });

  it("surfaces refresh 401 and does not retry the protected read", async () => {
    const server = vi.fn(async (input: RequestInfo) => input === "/api/auth/refresh"
      ? new Response(null, { status: 401 })
      : new Response(null, { status: 401 }));

    const response = await createDomainTrpcFetch(server as typeof fetch)("/api/master/trpc/notification.unreadCount", { method: "GET" });

    expect(response.status).toBe(401);
    expect(server).toHaveBeenCalledTimes(2);
    expect(server.mock.calls[1]?.[0]).toBe("/api/auth/refresh");
  });

  it("classifies refresh server/network failures as unavailable instead of an expired session", async () => {
    await expect(renewAccessResult(async () => new Response(null, { status: 503 }) as Response, false)).resolves.toBe("unavailable");
    await expect(renewAccessResult(async () => { throw new TypeError("network unavailable"); }, false)).resolves.toBe("unavailable");
  });

  it("routes the explicit license-required refresh response to the restricted license state", async () => {
    const server = vi.fn(async () => new Response(JSON.stringify({ error: { code: "LICENSE_REQUIRED" } }), {
      status: 403,
      headers: { "content-type": "application/json" },
    }));

    await expect(renewAccessResult(server as typeof fetch, false)).resolves.toBe("license-required");
  });

  it("does not treat an unrelated 403 as a license decision", async () => {
    const server = vi.fn(async () => new Response(JSON.stringify({ error: { code: "CSRF_INVALID" } }), {
      status: 403,
      headers: { "content-type": "application/json" },
    }));

    await expect(renewAccessResult(server as typeof fetch, false)).resolves.toBe("unavailable");
  });

  it("signals the app gate when a notification renewal is refused with 401", async () => {
    const browserEvents = new EventTarget();
    vi.stubGlobal("window", browserEvents);
    const received: Event[] = [];
    browserEvents.addEventListener(AUTH_REFRESH_UNAUTHORIZED_EVENT, (event) => received.push(event));

    await expect(renewAccessResult(async () => new Response(null, { status: 401 }) as Response)).resolves.toBe("unauthorized");

    expect(received).toHaveLength(1);
    expect(received[0]?.type).toBe(AUTH_REFRESH_UNAUTHORIZED_EVENT);
  });
});
