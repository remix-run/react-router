import { createMemoryRouter } from "../../../index";
import {
  decodeRoutesParam,
  encodeRoutesParam,
  getTurboStreamSingleFetchDataStrategy,
  singleFetchUrl,
} from "../../../lib/dom/ssr/single-fetch";
import { createRequestHandler } from "../../../lib/server-runtime/server";
import { mockServerBuild } from "../../server-runtime/utils";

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

describe("_routes param", () => {
  let ids = ["routes/a", "routes/a,b", "routes/100%", "routes/a%2Cb", ","];

  it("decodes to the encoded route ids", () => {
    expect(decodeRoutesParam(encodeRoutesParam(ids))).toEqual(ids);
  });

  it("leaves other route ids as they are", () => {
    expect(encodeRoutesParam(["root", "routes/$id.edit"])).toBe(
      "root,routes/$id.edit",
    );
  });

  it.each(ids)("loads a route with the id %p on the server", async (id) => {
    let requests: string[] = [];
    let handler = createRequestHandler(
      mockServerBuild({
        root: { path: "", default: {}, loader: () => "root" },
        [id]: {
          parentId: "root",
          path: "item/:id",
          default: {},
          loader: ({ params }) => `item ${params.id}`,
        },
      }),
      "production",
    );
    let route = { hasLoader: true, hasClientLoader: false };
    let router: ReturnType<typeof createMemoryRouter>;
    router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: (_, singleFetch) => (singleFetch as Function)(),
          // Opt out so that the request needs a `_routes` param
          shouldRevalidate: () => false,
          children: [
            {
              id,
              path: "item/:id",
              loader: (_, singleFetch) => (singleFetch as Function)(),
            },
          ],
        },
      ],
      {
        initialEntries: ["/item/1"],
        hydrationData: { loaderData: { root: "root", [id]: "item 1" } },
        dataStrategy: getTurboStreamSingleFetchDataStrategy(
          () => router,
          { routes: { root: route, [id]: route } } as any,
          {},
          true,
          (request) => {
            let url = new URL(request.url);
            requests.push(url.pathname + url.search);
            return handler(
              new Request(`http://localhost${url.pathname}${url.search}`),
            );
          },
        ),
      },
    );

    await router.navigate("/item/2");

    expect(requests).toEqual([
      `/item/2.data?${new URLSearchParams({ _routes: encodeRoutesParam([id]) })}`,
    ]);
    expect(router.state.errors).toBe(null);
    expect(router.state.loaderData).toEqual({ root: "root", [id]: "item 2" });
  });
});
