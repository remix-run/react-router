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
        "https://app.example.com/page?_routes=one&tab=a%20b&%5Froutes=two&raw=%FF&flag",
      );
      let url = singleFetchUrl(page, extension);
      expect(url.pathname).toBe(`/page.${extension}`);
      expect(url.search).toBe("?tab=a%20b&raw=%FF&flag");
      expect(page.searchParams.getAll("_routes")).toEqual(["one", "two"]);

      expect(
        singleFetchUrl(
          "https://app.example.com/page?_routes=one&?tab=a&?_routes=keep",
          extension,
        ).search,
      ).toBe("??tab=a&?_routes=keep");
    },
  );
});
