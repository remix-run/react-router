import * as React from "react";
import * as TestRenderer from "react-test-renderer";
import { MemoryRouter, Outlet, Routes, Route } from "react-router";
import { flattenAndRankRoutes } from "../lib/router/utils";

describe("nested routes with no path", () => {
  it("matches them depth-first", () => {
    let renderer: TestRenderer.ReactTestRenderer;
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route element={<First />}>
              <Route element={<Second />}>
                <Route path="/" element={<Third />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>,
      );
    });

    expect(renderer.toJSON()).toMatchInlineSnapshot(`
      <div>
        First 
        <div>
          Second 
          <div>
            Third
          </div>
        </div>
      </div>
    `);
  });

  function First() {
    return (
      <div>
        First <Outlet />
      </div>
    );
  }

  function Second() {
    return (
      <div>
        Second <Outlet />
      </div>
    );
  }

  function Third() {
    return <div>Third</div>;
  }
});

describe("nested /", () => {
  it("matches them depth-first", () => {
    let renderer: TestRenderer.ReactTestRenderer;
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<First />}>
              <Route path="/" element={<Second />}>
                <Route path="/" element={<Third />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>,
      );
    });

    expect(renderer.toJSON()).toMatchInlineSnapshot(`
      <div>
        First 
        <div>
          Second 
          <div>
            Third
          </div>
        </div>
      </div>
    `);
  });

  function First() {
    return (
      <div>
        First <Outlet />
      </div>
    );
  }

  function Second() {
    return (
      <div>
        Second <Outlet />
      </div>
    );
  }

  function Third() {
    return <div>Third</div>;
  }
});

describe("routes with identical paths", () => {
  it("matches them in order", () => {
    let renderer: TestRenderer.ReactTestRenderer;
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <MemoryRouter initialEntries={["/home"]}>
          <Routes>
            <Route path="/home" element={<First />} />
            <Route path="/home" element={<Second />} />
          </Routes>
        </MemoryRouter>,
      );
    });

    expect(renderer.toJSON()).toMatchInlineSnapshot(`
      <div>
        First
      </div>
    `);
  });

  function First() {
    return <div>First</div>;
  }

  function Second() {
    return <div>Second</div>;
  }
});

describe("flattenAndRankRoutes equal-score ordering", () => {
  // Regression coverage for #16042: equal-score branches must keep a
  // deterministic, transitive order. The previous childrenIndex comparator
  // returned 0 for non-siblings, which is not a strict weak ordering.
  it("keeps earlier-declared siblings with identical paths first", () => {
    let branches = flattenAndRankRoutes([
      {
        path: "/home",
        children: [
          { path: "a", id: "first" },
          { path: "a", id: "second" },
        ],
      },
      { path: "/other", children: [{ path: "a", id: "non-sibling" }] },
    ]);
    let ids = branches.map(
      (branch) => branch.routesMeta[branch.routesMeta.length - 1].route.id,
    );
    expect(ids.indexOf("first")).toBeLessThan(ids.indexOf("second"));
  });

  it("keeps deeper nested branches before their parents at equal score", () => {
    let branches = flattenAndRankRoutes([
      {
        path: "/",
        id: "parent",
        children: [
          {
            path: "/",
            id: "child",
            children: [{ path: "/", id: "grandchild" }],
          },
        ],
      },
    ]);
    expect(
      branches.map(
        (branch) => branch.routesMeta[branch.routesMeta.length - 1].route.id,
      ),
    ).toEqual(["grandchild", "child", "parent"]);
  });

  it("keeps a required optional-segment parent before the omitted-variant child at equal score", () => {
    let branches = flattenAndRankRoutes([
      {
        path: "/:lang?",
        id: "language",
        children: [{ path: ":slug", id: "page" }],
      },
    ]);
    let equalScore = branches.filter(
      (branch) => branch.path === "/:lang" || branch.path === "/:slug",
    );
    expect(equalScore.map((branch) => branch.path)).toEqual([
      "/:lang",
      "/:slug",
    ]);
  });
});
