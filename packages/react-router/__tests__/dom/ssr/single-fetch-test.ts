import { singleFetchUrl } from "../../../lib/dom/ssr/single-fetch";

describe("singleFetchUrl", () => {
  it("uses the configured server origin", () => {
    expect(
      singleFetchUrl(
        "/dashboard?index",
        "data",
        "https://api.example.com/",
      ).toString(),
    ).toBe("https://api.example.com/dashboard.data?index");
  });

  it("uses the request origin when no server origin is configured", () => {
    expect(
      singleFetchUrl("https://app.example.com/dashboard", "data").toString(),
    ).toBe("https://app.example.com/dashboard.data");
  });
  it.each(["data", "rsc"] as const)(
    "drops stale route filters from .%s requests",
    (extension) => {
      let page = new URL(
        "https://app.example.com/page?_routes=one&tab=a&_routes=two&tab=b",
      );
      let url = singleFetchUrl(page, extension);
      expect(url.pathname).toBe(`/page.${extension}`);
      expect([...url.searchParams]).toEqual([
        ["tab", "a"],
        ["tab", "b"],
      ]);
      expect(page.searchParams.getAll("_routes")).toEqual(["one", "two"]);
    },
  );
});
