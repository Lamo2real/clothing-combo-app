// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { navigate, useRoute } from "../../src/app/nav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
window.scrollTo = () => {};

describe("navigation", () => {
  it("follows the address and carries what the next screen needs", () => {
    let seen = "";
    function Where() {
      const route = useRoute();
      seen = `${route.path} ${route.state.mustInclude?.join() ?? ""}`;
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<Where />));
    expect(seen).toBe("/ ");
    act(() => navigate("/wardrobe"));
    expect([seen, location.pathname]).toEqual(["/wardrobe ", "/wardrobe"]);
    act(() => navigate("/", { mustInclude: ["a"] }));
    expect(seen).toBe("/ a");
    act(() => {
      history.replaceState(null, "", "/nowhere");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(seen).toBe("/ ");
    act(() => root.unmount());
  });
});
