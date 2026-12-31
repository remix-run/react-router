/**
 * https://github.com/remix-run/react-router/issues/15549
 *
 * A navigation skips the layout loader (`shouldRevalidate: false`) and reuses
 * its current data. While the destination's child loader is pending, a
 * background fetcher revalidation fails at an ancestor boundary, which removes
 * the layout data from `state.loaderData`. The navigation must not commit an
 * idle destination with the reused layout data missing, while still respecting
 * intentional removals (failed loaders during partial hydration and RSC
 * `_elementSkipped` deletions via `_internalSetStateDoNotUseOrYouWillBreakYourApp`).
 */
import { createMemoryHistory } from "../../lib/router/history";
import { type Router, createRouter } from "../../lib/router/router";
import { redirect } from "../../lib/router/utils";
import { createDeferred, createFormData, tick } from "./utils/utils";

let router: Router;

afterEach(() => {
  router.dispose();
  // @ts-expect-error
  router = null;
});

function setup() {
  let mutateDfd = createDeferred();
  let saveDfd = createDeferred();
  let staleRootDfd = createDeferred();
  let childDfds = [createDeferred(), createDeferred(), createDeferred()];
  let childCalls = 0;
  let layoutLoader = jest.fn(() => "LAYOUT");

  router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
    routes: [
      {
        id: "root",
        path: "/",
        hasErrorBoundary: true,
        loader: ({ request }) =>
          new URL(request.url).pathname === "/save"
            ? staleRootDfd.promise
            : "ROOT",
        children: [
          {
            id: "layout",
            path: "layout",
            loader: layoutLoader,
            shouldRevalidate: () => false,
            children: [
              {
                id: "child",
                path: ":id",
                loader: () => childDfds[childCalls++].promise,
              },
            ],
          },
          {
            id: "save",
            path: "save",
            action: async () => {
              await saveDfd.promise;
              return redirect("/layout/next");
            },
          },
          {
            id: "mutate",
            path: "mutate",
            action: () => mutateDfd.promise,
          },
        ],
      },
    ],
    hydrationData: {
      loaderData: { root: "ROOT", layout: "LAYOUT", child: "START" },
    },
  });
  router.initialize();

  return {
    mutateDfd,
    saveDfd,
    staleRootDfd,
    childDfd: childDfds[0],
    fetcherChildDfd: childDfds[1],
    nextChildDfd: childDfds[2],
    layoutLoader,
  };
}

describe("reused loader data during concurrent fetcher revalidation", () => {
  it("does not lose reused layout data when a background revalidation errors at an ancestor", async () => {
    let t = setup();
    let incompleteIdleStates: unknown[] = [];
    router.subscribe((state) => {
      if (
        state.navigation.state === "idle" &&
        state.location.pathname === "/layout/next" &&
        state.errors == null &&
        state.loaderData.layout === undefined
      ) {
        incompleteIdleStates.push(state.loaderData);
      }
    });

    // Background fetcher submission is pending...
    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    // ...while a navigation submission starts
    let navPromise = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });

    // The fetcher action completes and revalidates against the /save matches
    await t.mutateDfd.resolve({ ok: true });
    // The navigation action redirects to /layout/next, which reuses layout
    // data (shouldRevalidate: false) and waits on the child loader
    await t.saveDfd.resolve();
    await tick();
    expect(router.state.navigation.state).toBe("loading");
    expect(router.state.navigation.location?.pathname).toBe("/layout/next");

    // The stale background revalidation fails at the root boundary, which
    // drops data for routes below it (including the reused layout data)
    await t.staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;
    expect(router.state.errors?.root).toEqual(
      new Error("background root failed"),
    );

    // The navigation completes
    await t.childDfd.resolve("NEXT");
    await navPromise;

    expect(incompleteIdleStates).toEqual([]);
    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/next");
    expect(router.state.errors).toBe(null);
    expect(t.layoutLoader).not.toHaveBeenCalled();
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
      child: "NEXT",
    });
  });

  it("handles null-prototype loaderData across _internalSetStateDoNotUseOrYouWillBreakYourApp and background fetcher error", async () => {
    let t = setup();

    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let navPromise = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });

    await t.mutateDfd.resolve({ ok: true });
    await t.saveDfd.resolve();
    await tick();

    // Update loaderData with a null-prototype object (e.g. decoded via turbo-stream)
    // while navigation is pending — must not throw in `_internalSetState...`
    router._internalSetStateDoNotUseOrYouWillBreakYourApp({
      loaderData: Object.assign(Object.create(null), {
        root: "ROOT",
        layout: "LAYOUT_NULL_PROTO",
        child: "START",
      }),
    });

    // Background revalidation fails at root and prunes layout
    await t.staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;
    expect("layout" in router.state.loaderData).toBe(false);

    // Navigation commits and restores layout from the snapshot
    await t.childDfd.resolve("NEXT");
    await navPromise;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.errors).toBe(null);
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT_NULL_PROTO",
      child: "NEXT",
    });
  });

  it("does not restore reused data below a navigation error boundary", async () => {
    let t = setup();
    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let navPromise = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await t.mutateDfd.resolve({ ok: true });
    await t.saveDfd.resolve();
    await tick();
    await t.staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;

    // The destination child loader fails and bubbles to the root boundary
    await t.childDfd.reject(new Error("child failed"));
    await navPromise;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/next");
    expect(router.state.errors).toEqual({ root: new Error("child failed") });
    expect(router.state.loaderData).toEqual({ root: "ROOT" });
  });

  it("preserves reused data on a nested error boundary when a child loader fails", async () => {
    let mutateDfd = createDeferred();
    let saveDfd = createDeferred();
    let staleRootDfd = createDeferred();
    let childDfd = createDeferred();

    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: ({ request }) =>
            new URL(request.url).pathname === "/save"
              ? staleRootDfd.promise
              : "ROOT",
          children: [
            {
              id: "layout",
              path: "layout",
              hasErrorBoundary: true,
              ErrorBoundary: () => null,
              loader: () => "LAYOUT",
              shouldRevalidate: () => false,
              children: [
                {
                  id: "child",
                  path: ":id",
                  loader: () => childDfd.promise,
                },
              ],
            },
            {
              id: "save",
              path: "save",
              action: async () => {
                await saveDfd.promise;
                return redirect("/layout/next");
              },
            },
            {
              id: "mutate",
              path: "mutate",
              action: () => mutateDfd.promise,
            },
          ],
        },
      ],
      hydrationData: {
        loaderData: { root: "ROOT", layout: "LAYOUT", child: "START" },
      },
    });
    router.initialize();

    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let navPromise = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });

    await mutateDfd.resolve({ ok: true });
    await saveDfd.resolve();
    await tick();

    // Background root error prunes layout data collaterally (layout itself did not fail)
    await staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;
    expect(router.state.loaderData.layout).toBeUndefined();

    // Destination child fails and bubbles to layout's ErrorBoundary
    await childDfd.reject(new Error("child failed"));
    await navPromise;

    expect(router.state.errors).toEqual({ layout: new Error("child failed") });
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
    });
  });

  it("does not lose reused layout data when a newer fetcher revalidation completes the navigation", async () => {
    let t = setup();
    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let navPromise = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await t.mutateDfd.resolve({ ok: true });
    await t.saveDfd.resolve();
    await tick();
    expect(router.state.navigation.location?.pathname).toBe("/layout/next");

    // A newer fetcher submission revalidates against /layout/next, also
    // reusing the layout data and waiting on the child loader
    let newerFetcherPromise = router.fetch("bg2", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await tick();

    // The stale background revalidation fails at the root boundary and drops
    // the reused layout data
    await t.staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;
    expect(router.state.loaderData.layout).toBeUndefined();

    // The newer fetcher revalidation completes the navigation on its behalf
    await t.fetcherChildDfd.resolve("NEXT");
    await newerFetcherPromise;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/next");
    expect(router.state.errors).toBe(null);
    expect(t.layoutLoader).not.toHaveBeenCalled();
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
      child: "NEXT",
    });

    await t.childDfd.resolve("ABORTED");
    await navPromise;
    expect(router.state.loaderData.child).toBe("NEXT");
  });

  it("does not lose layout data a dataStrategy chooses to reuse", async () => {
    let mutateDfd = createDeferred();
    let saveDfd = createDeferred();
    let staleRootDfd = createDeferred();
    let childDfd = createDeferred();
    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: ({ request }) =>
            new URL(request.url).pathname === "/save"
              ? staleRootDfd.promise
              : "ROOT",
          children: [
            {
              id: "layout",
              path: "layout",
              hasErrorBoundary: true,
              ErrorBoundary: () => null,
              loader: () => {
                throw new Error("layout fetch failed");
              },
              children: [
                { id: "child", path: ":id", loader: () => childDfd.promise },
              ],
            },
            {
              id: "save",
              path: "save",
              action: async () => {
                await saveDfd.promise;
                return redirect("/layout/next");
              },
            },
            {
              id: "mutate",
              path: "mutate",
              action: () => mutateDfd.promise,
            },
          ],
        },
      ],
      hydrationData: {
        loaderData: { root: "ROOT", layout: "LAYOUT", child: "START" },
      },
      // The strategy, not `shouldRevalidate`, opts the layout out of reloading
      async dataStrategy({ matches }) {
        let toLoad = matches.filter((m) =>
          m.shouldCallHandler(m.route.id === "layout" ? false : undefined),
        );
        let results = await Promise.all(toLoad.map((m) => m.resolve()));
        return Object.fromEntries(
          toLoad.map((m, i) => [m.route.id, results[i]]),
        );
      },
    });
    router.initialize();

    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let navPromise = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await mutateDfd.resolve({ ok: true });
    await saveDfd.resolve();
    await tick();

    // A background revalidation error at the root drops the layout data, then
    // a layout fetcher error sets the layout's boundary
    await staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;
    await router.fetch("layout-fetcher", "layout", "/layout");
    expect(Object.keys(router.state.errors!)).toEqual(["layout"]);
    expect(router.state.loaderData.layout).toBeUndefined();

    await childDfd.resolve("NEXT");
    await navPromise;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/next");
    expect(router.state.errors).toBe(null);
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
      child: "NEXT",
    });
  });

  it("preserves reused layout data across multiple concurrent failing fetchers and aborted navigations", async () => {
    let mutate1Dfd = createDeferred();
    let mutate2Dfd = createDeferred();
    let saveDfd = createDeferred();
    let staleRoot1Dfd = createDeferred();
    let staleRoot2Dfd = createDeferred();
    let staleRootCalls = 0;
    let child1Dfd = createDeferred();
    let child2Dfd = createDeferred();
    let childCalls = 0;
    let layoutLoader = jest.fn(() => "LAYOUT");

    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: ({ request }) => {
            if (new URL(request.url).pathname === "/save") {
              return staleRootCalls++ === 0
                ? staleRoot1Dfd.promise
                : staleRoot2Dfd.promise;
            }
            return "ROOT";
          },
          children: [
            {
              id: "layout",
              path: "layout",
              loader: layoutLoader,
              shouldRevalidate: () => false,
              children: [
                {
                  id: "child",
                  path: ":id",
                  loader: () =>
                    childCalls++ === 0 ? child1Dfd.promise : child2Dfd.promise,
                },
              ],
            },
            {
              id: "save",
              path: "save",
              action: async () => {
                await saveDfd.promise;
                return redirect("/layout/first");
              },
            },
            {
              id: "mutate1",
              path: "mutate1",
              action: () => mutate1Dfd.promise,
            },
            {
              id: "mutate2",
              path: "mutate2",
              action: () => mutate2Dfd.promise,
            },
          ],
        },
      ],
      hydrationData: {
        loaderData: { root: "ROOT", layout: "LAYOUT", child: "START" },
      },
    });
    router.initialize();

    let bg1 = router.fetch("bg1", "layout", "/mutate1", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let bg2 = router.fetch("bg2", "layout", "/mutate2", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let nav1 = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });

    await mutate1Dfd.resolve({ ok: true });
    await mutate2Dfd.resolve({ ok: true });
    await saveDfd.resolve();
    await tick();

    // Abort nav1 by starting nav2 to /layout/second
    let nav2 = router.navigate("/layout/second");
    await tick();

    // Both stale background fetchers fail at the root boundary
    await staleRoot1Dfd.reject(new Error("bg1 root failed"));
    await bg1;
    await staleRoot2Dfd.reject(new Error("bg2 root failed"));
    await bg2;
    expect(router.state.loaderData.layout).toBeUndefined();

    await child2Dfd.resolve("SECOND");
    await nav2;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/second");
    expect(router.state.errors).toBe(null);
    expect(layoutLoader).not.toHaveBeenCalled();
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
      child: "SECOND",
    });

    // Settling the aborted navigation's loader must not clobber committed state
    await child1Dfd.resolve("FIRST");
    await nav1;
    expect(router.state.location.pathname).toBe("/layout/second");
    expect(router.state.loaderData.child).toBe("SECOND");
  });

  it("does not restore stale loaderData onto a route whose loader failed during partial hydration", async () => {
    let mutateDfd = createDeferred();
    let staleRootDfd = createDeferred();
    let hydrationChildDfd = createDeferred();
    let rootCalls = 0;
    let rootLoader = jest.fn(() =>
      rootCalls++ === 0 ? staleRootDfd.promise : "ROOT_FRESH",
    );
    let layoutLoader = jest.fn(() => "LAYOUT_FRESH");
    let childCalls = 0;

    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: rootLoader,
          shouldRevalidate: ({ formAction }) => formAction === "/mutate",
          children: [
            {
              id: "layout",
              path: "layout",
              loader: layoutLoader,
              shouldRevalidate: () => false,
              children: [
                {
                  id: "child",
                  path: ":id",
                  loader: () =>
                    childCalls++ === 0
                      ? hydrationChildDfd.promise
                      : `CHILD_${childCalls}`,
                },
              ],
            },
            {
              id: "mutate",
              path: "mutate",
              action: () => mutateDfd.promise,
            },
          ],
        },
      ],
      hydrationData: { loaderData: { root: "ROOT", layout: "LAYOUT" } },
    });
    router.initialize();
    await tick();

    // A fetcher revalidation fails at the root while the child is hydrating
    let fetcherPromise = router.fetch("bg", "root", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await mutateDfd.resolve({ ok: true });
    await staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;
    expect(router.state.errors?.root).toEqual(
      new Error("background root failed"),
    );

    // Hydration carries the root error forward; neither root (whose loader
    // failed) nor layout (below the root error boundary) may be restored
    await hydrationChildDfd.resolve("CHILD");
    await tick();
    expect(router.state.initialized).toBe(true);
    expect(router.state.errors?.root).toEqual(
      new Error("background root failed"),
    );
    expect("root" in router.state.loaderData).toBe(false);
    expect("layout" in router.state.loaderData).toBe(false);
    expect(router.state.loaderData.root).toBeUndefined();
    expect(router.state.loaderData.layout).toBeUndefined();

    // Because root's loaderData stayed removed, the next navigation calls
    // root's loader again even though root's shouldRevalidate returns false
    await router.navigate("/layout/next");
    expect(rootLoader).toHaveBeenCalledTimes(2);
    expect(layoutLoader).toHaveBeenCalledTimes(1);
    expect(router.state.errors).toBe(null);
    expect(router.state.loaderData).toEqual({
      root: "ROOT_FRESH",
      layout: "LAYOUT_FRESH",
      child: "CHILD_3",
    });
  });

  it("does not restore failed ancestor loaderData during partial hydration even if a later fetcher replaces state.errors", async () => {
    let mutateDfd = createDeferred();
    let staleRootDfd = createDeferred();
    let hydrationChildDfd = createDeferred();
    let rootCalls = 0;
    let rootLoader = jest.fn(() =>
      rootCalls++ === 0 ? staleRootDfd.promise : "ROOT_FRESH",
    );
    let childCalls = 0;

    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: rootLoader,
          shouldRevalidate: ({ formAction }) => formAction === "/mutate",
          children: [
            {
              id: "layout",
              path: "layout",
              hasErrorBoundary: true,
              ErrorBoundary: () => null,
              loader: () => {
                throw new Error("layout fetch failed");
              },
              shouldRevalidate: () => false,
              children: [
                {
                  id: "child",
                  path: ":id",
                  loader: () =>
                    childCalls++ === 0 ? hydrationChildDfd.promise : "FETCHER",
                },
              ],
            },
            {
              id: "mutate",
              path: "mutate",
              action: () => mutateDfd.promise,
            },
          ],
        },
      ],
      hydrationData: { loaderData: { root: "ROOT", layout: "LAYOUT" } },
    });
    router.initialize();
    await tick();

    // First fetcher fails root's loader directly (ResetLoaderDataSymbol)
    let fetcherPromise = router.fetch("bg", "root", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await mutateDfd.resolve({ ok: true });
    await staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;

    // A second fetcher fails at layout's boundary, replacing state.errors
    await router.fetch("layout-fetcher", "layout", "/layout");
    expect(Object.keys(router.state.errors!)).toEqual(["layout"]);
    expect("root" in router.state.loaderData).toBe(false);

    // Hydration finishes: neither failed root nor pruned layout may be restored
    await hydrationChildDfd.resolve("CHILD");
    await tick();
    expect(router.state.initialized).toBe(true);
    expect("root" in router.state.loaderData).toBe(false);
    expect("layout" in router.state.loaderData).toBe(false);
    expect(router.state.loaderData.root).toBeUndefined();
    expect(router.state.loaderData.layout).toBeUndefined();
  });

  it("does not restore loaderData intentionally removed via _internalSetStateDoNotUseOrYouWillBreakYourApp during a pending navigation", async () => {
    let t = setup();

    // Start a navigation to /layout/next that skips layout (shouldRevalidate: false)
    let navPromise = router.navigate("/layout/next");
    await tick();
    expect(router.state.navigation.state).toBe("loading");
    expect(router.state.navigation.location?.pathname).toBe("/layout/next");

    // Simulate RSC `createCallServer` deliberately deleting a route's loaderData
    // when `match._elementSkipped` is true so a later navigation fetches a fresh
    // server Component element.
    let nextLoaderData = { ...router.state.loaderData };
    delete nextLoaderData.layout;
    router._internalSetStateDoNotUseOrYouWillBreakYourApp({
      loaderData: nextLoaderData,
      errors: null,
    });
    expect("layout" in router.state.loaderData).toBe(false);

    // Complete the pending navigation: layout must remain absent
    await t.childDfd.resolve("NEXT");
    await navPromise;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/next");
    expect("layout" in router.state.loaderData).toBe(false);
    expect(router.state.loaderData.layout).toBeUndefined();

    // A subsequent navigation sees the missing key and calls layout's loader
    let nextNav = router.navigate("/layout/after");
    await tick();
    await t.fetcherChildDfd.resolve("AFTER");
    await nextNav;

    expect(t.layoutLoader).toHaveBeenCalledTimes(1);
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
      child: "AFTER",
    });
  });

  it("does not restore loaderData intentionally removed via _internalSetStateDoNotUseOrYouWillBreakYourApp during a newer fetcher takeover", async () => {
    let t = setup();

    let navPromise = router.navigate("/layout/next");
    await tick();

    // Newer fetcher revalidation starts against /layout/next (takeover candidate)
    let newerFetcherPromise = router.fetch("bg2", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await t.mutateDfd.resolve({ ok: true });
    await tick();

    // Simulate RSC `_elementSkipped` removing layout's loaderData while the
    // takeover revalidation is in flight
    let nextLoaderData = { ...router.state.loaderData };
    delete nextLoaderData.layout;
    router._internalSetStateDoNotUseOrYouWillBreakYourApp({
      loaderData: nextLoaderData,
      errors: null,
    });

    // Newer fetcher completes the navigation on its behalf: layout stays absent
    await t.fetcherChildDfd.resolve("NEXT");
    await newerFetcherPromise;
    await t.childDfd.resolve("ABORTED");
    await navPromise;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/next");
    expect("layout" in router.state.loaderData).toBe(false);
    expect(router.state.loaderData.layout).toBeUndefined();

    // Subsequent navigation calls layout's loader to fetch a fresh element
    let nextNav = router.navigate("/layout/after");
    await tick();
    await t.nextChildDfd.resolve("AFTER");
    await nextNav;

    expect(t.layoutLoader).toHaveBeenCalledTimes(1);
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
      child: "AFTER",
    });
  });

  it("does not lose reused layout data when a stale background revalidation fails the layout loader itself", async () => {
    let mutateDfd = createDeferred();
    let staleLayoutDfd = createDeferred();
    let navChildDfd = createDeferred();
    let childCalls = 0;
    let layoutLoader = jest.fn(() => staleLayoutDfd.promise);

    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: () => "ROOT",
          children: [
            {
              id: "layout",
              path: "layout",
              hasErrorBoundary: true,
              ErrorBoundary: () => null,
              loader: layoutLoader,
              shouldRevalidate: ({ formAction }) => formAction === "/mutate",
              children: [
                {
                  id: "child",
                  path: ":id",
                  loader: () =>
                    childCalls++ === 0 ? "FETCHER_CHILD" : navChildDfd.promise,
                },
              ],
            },
            {
              id: "mutate",
              path: "mutate",
              action: () => mutateDfd.promise,
            },
          ],
        },
      ],
      hydrationData: {
        loaderData: { root: "ROOT", layout: "LAYOUT", child: "START" },
      },
    });
    router.initialize();

    // Background fetcher submits to /mutate and starts revalidating /layout/start
    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await mutateDfd.resolve({ ok: true });
    await tick();

    // Navigation starts to /layout/next, reusing layout (formAction !== "/mutate")
    let navPromise = router.navigate("/layout/next");
    await tick();
    expect(router.state.navigation.state).toBe("loading");

    // Stale background fetcher fails layout's own loader (ResetLoaderDataSymbol)
    await staleLayoutDfd.reject(new Error("background layout failed"));
    await fetcherPromise;
    expect(router.state.errors).toEqual({
      layout: new Error("background layout failed"),
    });
    expect("layout" in router.state.loaderData).toBe(false);

    // Navigation completes cleanly with errors: null; reused layout data survives
    await navChildDfd.resolve("NEXT");
    await navPromise;

    expect(router.state.navigation.state).toBe("idle");
    expect(router.state.location.pathname).toBe("/layout/next");
    expect(router.state.errors).toBe(null);
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
      child: "NEXT",
    });
  });

  it("preserves fresher loaderData updated via _internalSetStateDoNotUseOrYouWillBreakYourApp if a later background fetcher error drops it", async () => {
    let t = setup();

    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    let navPromise = router.navigate("/save", {
      formMethod: "post",
      formData: createFormData({}),
    });

    await t.mutateDfd.resolve({ ok: true });
    await t.saveDfd.resolve();
    await tick();

    // RSC updates layout's loaderData with a fresher value while navigation is pending
    router._internalSetStateDoNotUseOrYouWillBreakYourApp({
      loaderData: {
        ...router.state.loaderData,
        layout: "LAYOUT_FROM_RSC",
      },
    });

    // Then the stale background revalidation fails at root and prunes layout
    await t.staleRootDfd.reject(new Error("background root failed"));
    await fetcherPromise;
    expect("layout" in router.state.loaderData).toBe(false);

    // Navigation commits and restores the fresher RSC value, not the older snapshot
    await t.childDfd.resolve("NEXT");
    await navPromise;

    expect(router.state.errors).toBe(null);
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT_FROM_RSC",
      child: "NEXT",
    });
  });

  it("preserves reused layout data on layout's ErrorBoundary when a stale background fetcher fails layout and the destination child throws", async () => {
    let mutateDfd = createDeferred();
    let staleLayoutDfd = createDeferred();
    let navChildDfd = createDeferred();
    let childCalls = 0;

    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: () => "ROOT",
          children: [
            {
              id: "layout",
              path: "layout",
              hasErrorBoundary: true,
              ErrorBoundary: () => null,
              loader: () => staleLayoutDfd.promise,
              shouldRevalidate: ({ formAction }) => formAction === "/mutate",
              children: [
                {
                  id: "child",
                  path: ":id",
                  loader: () =>
                    childCalls++ === 0 ? "FETCHER_CHILD" : navChildDfd.promise,
                },
              ],
            },
            {
              id: "mutate",
              path: "mutate",
              action: () => mutateDfd.promise,
            },
          ],
        },
      ],
      hydrationData: {
        loaderData: { root: "ROOT", layout: "LAYOUT", child: "START" },
      },
    });
    router.initialize();

    let fetcherPromise = router.fetch("bg", "layout", "/mutate", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await mutateDfd.resolve({ ok: true });
    await tick();

    // Navigation skips layout (reusing "LAYOUT") and waits on child
    let navPromise = router.navigate("/layout/next");
    await tick();

    // Stale background fetcher fails layout's loader
    await staleLayoutDfd.reject(new Error("background layout failed"));
    await fetcherPromise;
    expect("layout" in router.state.loaderData).toBe(false);

    // Destination child throws and bubbles to layout's ErrorBoundary;
    // layout keeps the reused data selected by this navigation
    await navChildDfd.reject(new Error("child failed"));
    await navPromise;

    expect(router.state.errors).toEqual({ layout: new Error("child failed") });
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      layout: "LAYOUT",
    });
  });

  it("does not restore layout data when the navigation's own layout loader throws", async () => {
    let navLayoutDfd = createDeferred();

    router = createRouter({
      history: createMemoryHistory({ initialEntries: ["/layout/start"] }),
      routes: [
        {
          id: "root",
          path: "/",
          hasErrorBoundary: true,
          loader: () => "ROOT",
          children: [
            {
              id: "layout",
              path: "layout",
              hasErrorBoundary: true,
              ErrorBoundary: () => null,
              loader: () => navLayoutDfd.promise,
              shouldRevalidate: () => true,
              children: [
                {
                  id: "child",
                  path: ":id",
                  loader: () => "NEXT",
                },
              ],
            },
          ],
        },
      ],
      hydrationData: {
        loaderData: { root: "ROOT", layout: "LAYOUT", child: "START" },
      },
    });
    router.initialize();

    let navPromise = router.navigate("/layout/next");
    await tick();

    await navLayoutDfd.reject(new Error("nav layout failed"));
    await navPromise;

    expect(router.state.errors).toEqual({
      layout: new Error("nav layout failed"),
    });
    expect("layout" in router.state.loaderData).toBe(false);
    expect(router.state.loaderData).toEqual({
      root: "ROOT",
      child: "NEXT",
    });
  });
});
