import { describe, expect, it, vi } from "vitest";
import { httpApi } from "../../src/data/http";

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

describe("API client", () => {
  it("sends the token and renews it once on 401", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(204));
    const token = vi.fn(async (fresh?: boolean) => (fresh ? "new" : "old"));
    await httpApi(token, vi.fn(), fetcher).deleteWear("2026-12-31");
    expect(fetcher.mock.calls.map((c) => [c[0], (c[1]!.headers as Record<string, string>).authorization])).toEqual([
      ["/v1/wear/2026-12-31", "Bearer old"],
      ["/v1/wear/2026-12-31", "Bearer new"],
    ]);
  });

  it("carries the current garment of a 409 and the plain message", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      json(409, { error: { code: "stale", message: "This item changed.", requestId: "r" }, garment: { id: "a", version: 7 } }),
    );
    const failure = httpApi(async () => "t", vi.fn(), fetcher).patchGarment("a", { version: 1 });
    await expect(failure).rejects.toMatchObject({ status: 409, code: "stale", message: "This item changed.", garment: { version: 7 } });
  });

  it("announces a sign-in that has ended", async () => {
    const signedOut = vi.fn();
    await expect(httpApi(async () => null, signedOut, vi.fn()).me()).rejects.toMatchObject({ status: 401 });
    expect(signedOut).toHaveBeenCalled();
  });

  it("encodes outfit keys and sends one decimal of a place", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => json(204));
    const api = httpApi(async () => "t", vi.fn(), fetcher);
    await api.putMark("a+b", { opinion: "liked" });
    await api.weather(59.32938, 18.06871);
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(["/v1/outfits/marks/a%2Bb", "/v1/weather?lat=59.3&lon=18.1"]);
  });

  it("sends an outfit only when saving it", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => json(204));
    const api = httpApi(async () => "t", vi.fn(), fetcher);
    // A worn outfit read back on another phone has no sentence; a like must not carry it along.
    const outfit = { key: "a+b", pieceIds: ["a", "b"], score: 100, reason: "" };
    await api.putMark("a+b", { opinion: null, outfit });
    await api.putMark("a+b", { saved: true, outfit });
    await api.putMark("a+b", { saved: false, outfit });
    expect(fetcher.mock.calls.map((c) => JSON.parse(c[1]!.body as string))).toEqual([
      { opinion: null }, { saved: true, outfit }, { saved: false },
    ]);
  });
});
