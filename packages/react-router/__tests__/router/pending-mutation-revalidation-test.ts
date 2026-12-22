import { cleanup, setup } from "./utils/data-router-setup";
import { createFormData } from "./utils/utils";

describe("pending mutation revalidation", () => {
  afterEach(() => cleanup());

  it.each([
    ["navigation", true],
    ["navigation", false],
    ["fetcher", true],
    ["fetcher", false],
  ])(
    "reloads shared data when an older %s completes while the mutation action is pending: %s",
    async (staleLoad, actionPending) => {
      let t = setup({
        routes: [
          {
            id: "root",
            path: "/",
            loader: true,
            action: true,
            children: [
              { id: "b", path: "b" },
              { id: "c", path: "c", loader: true },
              { id: "d", path: "d", loader: true },
            ],
          },
        ],
        hydrationData: { loaderData: { root: "ROOT BEFORE MUTATION" } },
      });

      // A's mutation stays pending while B starts reading the old root data.
      let A = await t.fetch("/", "mutation", {
        formMethod: "post",
        formData: createFormData({}),
      });
      let B =
        staleLoad === "navigation"
          ? await t.navigate("/b")
          : await t.fetch("/", "older-revalidation", {
              formMethod: "post",
              formData: createFormData({}),
            });
      if (staleLoad === "fetcher") {
        await B.actions.root.resolve("ACTION B");
      }
      expect(B.loaders.root.stub).toHaveBeenCalledTimes(1);
      expect(A.fetcher.state).toBe("submitting");

      // B's older response may land before or after A succeeds. Either way,
      // its completion must not lose A's outstanding mutation invalidation.
      if (actionPending) {
        await B.loaders.root.resolve("ROOT BEFORE MUTATION");
      }
      await A.actions.root.resolve("ACTION A");
      expect(A.loaders.root.stub).toHaveBeenCalledTimes(1);
      expect(A.fetcher.state).toBe("loading");
      if (!actionPending) {
        await B.loaders.root.resolve("ROOT BEFORE MUTATION");
      }
      expect(t.router.state.navigation.state).toBe("idle");
      expect(t.router.state.loaderData.root).toBe("ROOT BEFORE MUTATION");
      expect(A.loaders.root.signal.aborted).toBe(false);

      // C must reload the shared root before it supersedes A's fresh reload.
      let C = await t.navigate("/c");
      await C.loaders.root.resolve("ROOT AFTER MUTATION");
      await C.loaders.c.resolve("C");
      expect(t.router.state).toMatchObject({
        navigation: { state: "idle" },
        location: { pathname: "/c" },
        loaderData: { root: "ROOT AFTER MUTATION", c: "C" },
      });
      expect(C.loaders.root.stub).toHaveBeenCalledTimes(1);
      expect(A.loaders.root.signal.aborted).toBe(true);
      expect(A.fetcher).toMatchObject({ state: "idle", data: "ACTION A" });

      // A's aborted reload must not overwrite C, and the invalidation can now
      // clear: another sibling navigation should reuse C's fresh root data.
      await A.loaders.root.resolve("ROOT FROM ABORTED REVALIDATION");
      let D = await t.navigate("/d");
      expect(D.loaders.root.stub).not.toHaveBeenCalled();
      await D.loaders.d.resolve("D");
      expect(t.router.state).toMatchObject({
        navigation: { state: "idle" },
        location: { pathname: "/d" },
        loaderData: { root: "ROOT AFTER MUTATION", d: "D" },
      });
      expect(A.fetcher).toMatchObject({ state: "idle", data: "ACTION A" });
    },
  );

  it.each(["action", "navigation"])(
    "does not abort a newer fetcher load when an older %s reload is aborted",
    async (reloadType) => {
      let t = setup({
        routes: [
          {
            id: "root",
            path: "/",
            loader: true,
            action: true,
            children: [
              { id: "b", path: "b", loader: true },
              { id: "resource", path: "resource", loader: true },
            ],
          },
        ],
        hydrationData: { loaderData: { root: "ROOT" } },
      });
      let initial = await t.fetch("/resource", "resource");
      await initial.loaders.resource.resolve("RESOURCE 0");

      let submission = {
        formMethod: "post" as const,
        formData: createFormData({}),
      };
      let A =
        reloadType === "action"
          ? await t.fetch("/", "mutation-a", submission)
          : await t.navigate("/", submission, ["resource"]);
      if (reloadType === "action") {
        t.shimHelper(A.loaders, "fetch", "loader", "resource");
      }
      await A.actions.root.resolve("ACTION A");

      // B supersedes A's resource request, but A's route loader stays pending.
      let B =
        reloadType === "action"
          ? await t.navigate("/b", undefined, ["resource"])
          : await t.fetch("/", "mutation-b", submission);
      if (reloadType === "navigation") {
        t.shimHelper(B.loaders, "fetch", "loader", "resource");
        await B.actions.root.resolve("ACTION B");
      }
      expect(A.loaders.resource.signal.aborted).toBe(true);
      expect(A.loaders.root.signal.aborted).toBe(false);

      // C replaces B's resource request and must survive B aborting A.
      let C = await t.fetch("/resource", "resource");
      expect(B.loaders.resource.signal.aborted).toBe(true);
      await B.loaders.root.resolve("ROOT FROM B");
      if (reloadType === "action") {
        await B.loaders.b.resolve("B");
      }
      expect(A.loaders.root.signal.aborted).toBe(true);
      expect(C.loaders.resource.signal.aborted).toBe(false);

      await C.loaders.resource.resolve("RESOURCE FROM C");
      // Late results from the aborted reloads must not overwrite C's data.
      await A.loaders.root.resolve("ROOT FROM A");
      await A.loaders.resource.resolve("RESOURCE FROM A");
      await B.loaders.resource.resolve("RESOURCE FROM B");
      expect(t.fetchers.resource).toMatchObject({
        state: "idle",
        data: "RESOURCE FROM C",
      });
      expect(t.router.state).toMatchObject({
        navigation: { state: "idle" },
        location: { pathname: reloadType === "action" ? "/b" : "/" },
        loaderData: { root: "ROOT FROM B" },
        errors: null,
      });
      expect(t.router._internalFetchControllers.size).toBe(0);
    },
  );

  it.each(["action", "navigation"])(
    "preserves newer fetcher data when an older %s reload cleans up",
    async (cleanupType) => {
      let t = setup({
        routes: [
          {
            id: "root",
            path: "/",
            loader: true,
            action: true,
            children: [
              { id: "b", path: "b", loader: true },
              { id: "c", path: "c", loader: true },
              { id: "resource", path: "resource", loader: true },
            ],
          },
        ],
        hydrationData: { loaderData: { root: "ROOT" } },
      });
      let initial = await t.fetch("/resource", "resource");
      await initial.loaders.resource.resolve("RESOURCE 0");

      let A = await t.fetch("/", "mutation", {
        formMethod: "post",
        formData: createFormData({}),
      });
      t.shimHelper(A.loaders, "fetch", "loader", "b");
      t.shimHelper(A.loaders, "fetch", "loader", "resource");
      let B = await t.navigate("/b", { defaultShouldRevalidate: false });
      await A.actions.root.resolve("ACTION");
      expect(A.loaders.resource.stub).toHaveBeenCalledTimes(1);
      await B.loaders.b.resolve("B");

      // Retained mutation invalidation makes C revalidate the resource while
      // A's older reload is still pending.
      let C = await t.navigate("/c", undefined, ["resource"]);
      expect(C.loaders.resource.stub).toHaveBeenCalledTimes(1);
      await A.loaders.root.resolve("ROOT AFTER MUTATION");
      await A.loaders.b.resolve("B AFTER MUTATION");
      await A.loaders.resource.resolve("RESOURCE FROM A");
      expect(t.fetchers.mutation).toMatchObject({
        state: "idle",
        data: "ACTION",
      });
      expect(t.router.state.navigation.state).toBe("loading");

      // A's cleanup must leave C's controller available so this explicit load
      // can abort C's older resource request.
      let D = await t.fetch("/resource", "resource");
      let superseded = C.loaders.resource;
      if (cleanupType === "action") {
        await D.loaders.resource.resolve("RESOURCE 2");
      }
      await C.loaders.root.resolve("ROOT AFTER MUTATION");
      await C.loaders.c.resolve("C");
      await C.loaders.resource.resolve("RESOURCE 1");

      if (cleanupType === "navigation") {
        // If D is still pending when C completes, C's cleanup must preserve
        // D's controller so a subsequent explicit load can abort it in turn.
        let E = await t.fetch("/resource", "resource");
        await E.loaders.resource.resolve("RESOURCE 3");
        await D.loaders.resource.resolve("RESOURCE 2");
        superseded = D.loaders.resource;
      }

      expect(t.fetchers.resource).toMatchObject({
        state: "idle",
        data: cleanupType === "action" ? "RESOURCE 2" : "RESOURCE 3",
      });
      expect(superseded.signal.aborted).toBe(true);
      expect(t.router.state).toMatchObject({
        navigation: { state: "idle" },
        location: { pathname: "/c" },
        loaderData: { root: "ROOT AFTER MUTATION", c: "C" },
        errors: null,
      });
      expect(t.router._internalFetchControllers.size).toBe(0);
    },
  );

  it("reloads reused routes after a navigation action when a fetcher reload lands during it", async () => {
    let t = setup({
      routes: [
        {
          id: "root",
          path: "/",
          loader: true,
          children: [{ id: "a", path: "a", loader: true, action: true }],
        },
      ],
      hydrationData: { loaderData: { root: "ROOT 0" } },
    });

    // A fetcher mutation succeeds and starts reloading root
    let A = await t.fetch("/a", "mutation", {
      formMethod: "post",
      formData: createFormData({}),
    });
    await A.actions.a.resolve("ACTION A");
    expect(A.loaders.root.stub).toHaveBeenCalledTimes(1);

    // A form submission to a different URL starts while that reload is pending
    let B = await t.navigate("/a", {
      formMethod: "post",
      formData: createFormData({}),
    });
    expect(t.router.state.navigation.state).toBe("submitting");

    // The fetcher's reload lands while B's action is still running
    await A.loaders.root.resolve("ROOT 1");
    expect(t.router.state.navigation.state).toBe("submitting");

    // B's action succeeds, so the root loader must run again
    await B.actions.a.resolve("ACTION B");
    expect(B.loaders.root.stub).toHaveBeenCalledTimes(1);
    await B.loaders.root.resolve("ROOT 2");
    await B.loaders.a.resolve("A");
    expect(t.router.state).toMatchObject({
      navigation: { state: "idle" },
      location: { pathname: "/a" },
      loaderData: { root: "ROOT 2", a: "A" },
    });
  });
});
