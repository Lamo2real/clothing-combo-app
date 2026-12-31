import { describe, expect, it } from "vitest";
import { pack, unpack } from "../../src/data/db";

describe("storing photos where Blobs are refused", () => {
  it("keeps the bytes and the type, and gives a Blob back", async () => {
    const record = { id: "a", sides: [{ side: "front", blob: new Blob(["jeans"], { type: "image/jpeg" }), sent: false }] };
    const packed = (await pack(record)) as { sides: { blob: unknown }[] };
    expect(packed.sides[0]!.blob).not.toBeInstanceOf(Blob);
    const back = unpack(structuredClone(packed)) as typeof record;
    expect(back.sides[0]!.blob.type).toBe("image/jpeg");
    expect(await back.sides[0]!.blob.text()).toBe("jeans");
    expect(back.sides[0]).toMatchObject({ side: "front", sent: false });
  });
});
