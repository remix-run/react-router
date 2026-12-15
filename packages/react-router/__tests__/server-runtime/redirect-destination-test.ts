import { getRedirectDestination } from "../../lib/server-runtime/urls";

const currentUrl = new URL("https://remix.run/some/page");

describe("getRedirectDestination", () => {
  test.each([
    ["/target?x=1#hash", "/target?x=1#hash"],
    ["target", "/some/target"],
    ["https://remix.run/target", "/target"],
    ["https://remix.run:443/target", "/target"],
    ["/.//remix.run/target", "/.//remix.run/target"],
    ["https://remix.run//remix.run/target", "/.//remix.run/target"],
    ["https://other.example/target", "https://other.example/target"],
    ["//other.example/target", "//other.example/target"],
    ["mailto:hello@example.com", "mailto:hello@example.com"],
  ])("resolves %s to %s", (location, expected) => {
    expect(getRedirectDestination(location, currentUrl)).toBe(expected);
  });

  test.each(["'//other.example/target", '"//other.example/target'])(
    "keeps %s on the document origin",
    (location) => {
      let destination = getRedirectDestination(location, currentUrl);
      expect(destination.startsWith("/")).toBe(true);
      expect(new URL(destination, currentUrl).origin).toBe(currentUrl.origin);
    },
  );

  test.each([
    "javascript:alert(1)",
    "about:blank",
    "JaVa\tsCrIpT:void(0)",
    "\\\\other.example/target",
    "/\\other.example/target",
    " //other.example/target",
  ])("rejects %s", (location) => {
    expect(() => getRedirectDestination(location, currentUrl)).toThrow();
  });
});
