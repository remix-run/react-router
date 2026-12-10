import { createMemoryHistory } from "../../lib/router/history";
import type { RouterFetchOptions } from "../../lib/router/router";
import { createRouter } from "../../lib/router/router";
import { cleanup, setup } from "./utils/data-router-setup";
import { createDeferred, createFormData, tick } from "./utils/utils";

function initializeTest(initialEntry = "/page") {
  return setup({
    routes: [
      {
        path: "",
        id: "root",
        loader: true,
        children: [
          {
            path: "/page",
            id: "page",
            loader: true,
            action: true,
          },
        ],
      },
    ],
    initialEntries: [initialEntry],
    hydrationData: {
      loaderData: { root: "ROOT 0", page: "PAGE 0" },
    },
  });
}

// Fetcher B's submission lands without loading anything
const emptyLandings: [string, RouterFetchOptions, () => unknown, unknown][] = [
  [
    "the action returns a 4xx",
    {},
    () => new Response("B REFUSED", { status: 400 }),
    "B REFUSED",
  ],
  [
    "the submission opts out with defaultShouldRevalidate: false",
    { defaultShouldRevalidate: false },
    () => "B ACTION",
    "B ACTION",
  ],
];

describe("fetcher revalidation that loads nothing", () => {
  afterEach(() => cleanup());

  it.each(emptyLandings)(
    "does not abort an earlier fetcher's revalidation when %s",
    async (_, bOpts, bActionResult, bData) => {
      let t = initializeTest();

      // A's action succeeds and its revalidation starts
      let A = await t.fetch("/page", "a", {
        formMethod: "post",
        formData: createFormData({}),
      });
      await A.actions.page.resolve("A ACTION");
      expect(A.loaders.root.stub).toHaveBeenCalledTimes(1);
      expect(A.loaders.page.stub).toHaveBeenCalledTimes(1);
      expect(t.fetchers.a.state).toBe("loading");

      // B lands while A's revalidation is pending, without loading anything
      let B = await t.fetch("/page", "b", {
        formMethod: "post",
        formData: createFormData({}),
        ...bOpts,
      });
      await B.actions.page.resolve(bActionResult());
      expect(B.loaders.root.stub).not.toHaveBeenCalled();
      expect(B.loaders.page.stub).not.toHaveBeenCalled();
      expect(t.fetchers.b).toMatchObject({ state: "idle", data: bData });

      // B brought no fresher data, so A's revalidation must keep running
      expect(A.loaders.root.signal.aborted).toBe(false);
      expect(A.loaders.page.signal.aborted).toBe(false);
      expect(t.fetchers.a.state).toBe("loading");

      await A.loaders.root.resolve("ROOT 1");
      await A.loaders.page.resolve("PAGE 1");
      expect(t.fetchers.a).toMatchObject({ state: "idle", data: "A ACTION" });
      expect(t.router.state).toMatchObject({
        navigation: { state: "idle" },
        loaderData: { root: "ROOT 1", page: "PAGE 1" },
        errors: null,
      });
      expect(t.router._internalFetchControllers.size).toBe(0);
    },
  );

  it.each(emptyLandings)(
    "does not complete a pending navigation when %s",
    async (_, bOpts, bActionResult) => {
      let t = initializeTest("/page?q=old");

      let A = await t.fetch("/page", "a", {
        formMethod: "post",
        formData: createFormData({}),
      });
      await A.actions.page.resolve("A ACTION");
      expect(A.loaders.page.stub).toHaveBeenCalledTimes(1);

      let N = await t.navigate("/page?q=new");
      expect(N.loaders.page.stub).toHaveBeenCalledTimes(1);

      let B = await t.fetch("/page", "b", {
        formMethod: "post",
        formData: createFormData({}),
        ...bOpts,
      });
      await B.actions.page.resolve(bActionResult());
      expect(B.loaders.page.stub).not.toHaveBeenCalled();

      // B loaded nothing for ?q=new, so the navigation keeps its own loaders
      expect(N.loaders.root.signal.aborted).toBe(false);
      expect(N.loaders.page.signal.aborted).toBe(false);
      expect(t.router.state.navigation.state).toBe("loading");

      await N.loaders.root.resolve("ROOT NEW");
      await N.loaders.page.resolve("PAGE NEW");
      expect(A.loaders.page.signal.aborted).toBe(true);
      expect(t.fetchers.a).toMatchObject({ state: "idle", data: "A ACTION" });

      // A's late ?q=old data must not land under ?q=new
      await A.loaders.root.resolve("ROOT OLD");
      await A.loaders.page.resolve("PAGE OLD");
      expect(t.router.state).toMatchObject({
        navigation: { state: "idle" },
        location: { search: "?q=new" },
        loaderData: { root: "ROOT NEW", page: "PAGE NEW" },
      });
    },
  );

  it("does not count a fetcher reload that a new fetcher.load aborted", async () => {
    let pageLoad = createDeferred();
    let pageSignal: AbortSignal | undefined;
    let cLoadCount = 0;
    let router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/page"] }),
      hydrationData: { loaderData: { root: "ROOT 0", page: "PAGE 0" } },
      routes: [
        {
          id: "root",
          path: "/",
          shouldRevalidate: () => false,
          children: [
            {
              id: "page",
              path: "page",
              loader: ({ request }) => {
                pageSignal = request.signal;
                return pageLoad.promise;
              },
              action: async ({ request }) =>
                (await request.formData()).get("by"),
              // B's submission reloads fetcher "c" only
              shouldRevalidate: ({ formData, defaultShouldRevalidate }) =>
                formData?.get("by") === "B" ? false : defaultShouldRevalidate,
            },
            {
              id: "c",
              path: "c",
              // Only the first load resolves, reloads stay pending
              loader: () =>
                cLoadCount++ === 0 ? "C 0" : new Promise(() => {}),
            },
          ],
        },
      ],
    }).initialize();
    router.fetch("c", "page", "/c");
    await tick();
    expect(cLoadCount).toBe(1);

    router.fetch("a", "page", "/page", {
      formMethod: "post",
      formData: createFormData({ by: "A" }),
    });
    await tick();
    router.fetch("b", "page", "/page", {
      formMethod: "post",
      formData: createFormData({ by: "B" }),
    });
    await tick();
    // Aborts B's reload of "c", so B lands with no data
    router.fetch("c", "page", "/c");
    await tick();
    expect(router.getFetcher("b").state).toBe("idle");

    expect(pageSignal?.aborted).toBe(false);
    expect(router.getFetcher("a").state).toBe("loading");
    await pageLoad.resolve("PAGE 1");
    await tick();
    expect(router.state.loaderData.page).toBe("PAGE 1");
    router.dispose();
  });
});
