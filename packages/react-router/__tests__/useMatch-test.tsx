import * as React from "react";
import * as TestRenderer from "react-test-renderer";
import type { PathMatch, PathPattern } from "react-router";
import { MemoryRouter, Routes, Route, useMatch } from "react-router";

function ShowMatch({ pattern }: { pattern: string }) {
  return <pre>{JSON.stringify(useMatch(pattern), null, 2)}</pre>;
}

describe("useMatch", () => {
  describe("when the path matches the current URL", () => {
    it("returns the match", () => {
      let renderer: TestRenderer.ReactTestRenderer;
      TestRenderer.act(() => {
        renderer = TestRenderer.create(
          <MemoryRouter initialEntries={["/home"]}>
            <Routes>
              <Route path="/" element={<ShowMatch pattern="home" />}>
                <Route path="/home" element={<h1>Home</h1>} />
              </Route>
            </Routes>
          </MemoryRouter>,
        );
      });

      expect(renderer.toJSON()).toMatchInlineSnapshot(`
        <pre>
          {
          "params": {},
          "pathname": "/home",
          "pathnameBase": "/home",
          "pattern": {
            "path": "home",
            "caseSensitive": false,
            "end": true
          }
        }
        </pre>
      `);
    });
  });

  describe("when the current URL ends with a slash", () => {
    it("returns the match.pathname with the trailing slash", () => {
      let renderer: TestRenderer.ReactTestRenderer;
      TestRenderer.act(() => {
        renderer = TestRenderer.create(
          <MemoryRouter initialEntries={["/home/"]}>
            <Routes>
              <Route path="/" element={<ShowMatch pattern="home" />}>
                <Route path="/home" element={<h1>Home</h1>} />
              </Route>
            </Routes>
          </MemoryRouter>,
        );
      });

      expect(renderer.toJSON()).toMatchInlineSnapshot(`
        <pre>
          {
          "params": {},
          "pathname": "/home/",
          "pathnameBase": "/home",
          "pattern": {
            "path": "home",
            "caseSensitive": false,
            "end": true
          }
        }
        </pre>
      `);
    });
  });

  describe("when the path does not match the current URL", () => {
    it("returns null", () => {
      let renderer: TestRenderer.ReactTestRenderer;
      TestRenderer.act(() => {
        renderer = TestRenderer.create(
          <MemoryRouter initialEntries={["/home"]}>
            <Routes>
              <Route path="/" element={<ShowMatch pattern="about" />}>
                <Route path="/home" element={<h1>Home</h1>} />
              </Route>
            </Routes>
          </MemoryRouter>,
        );
      });

      expect(renderer.toJSON()).toMatchInlineSnapshot(`
        <pre>
          null
        </pre>
      `);
    });
  });

  describe("when re-rendered with the same URL", () => {
    it("memoizes equivalent inline patterns until a matching option changes", () => {
      let match: PathMatch<string> | null;
      function Page({ pattern }: { pattern: string | PathPattern }) {
        match = useMatch(
          typeof pattern === "string" ? pattern : { ...pattern },
        );
        return null;
      }

      let renderer: TestRenderer.ReactTestRenderer;
      function render(pattern: string | PathPattern) {
        let app = (
          <MemoryRouter initialEntries={["/Home/details"]}>
            <Page pattern={pattern} />
          </MemoryRouter>
        );
        TestRenderer.act(() => {
          if (renderer) {
            renderer.update(app);
          } else {
            renderer = TestRenderer.create(app);
          }
        });
        return match;
      }

      let pattern = { path: "/home", end: false };
      let first = render(pattern);
      expect(first?.pathname).toBe("/Home");
      expect(render(pattern)).toBe(first);
      expect(render({ ...pattern, caseSensitive: true })).toBeNull();
      let exact = { path: "/Home", caseSensitive: true, end: false };
      expect(render(exact)?.pathname).toBe("/Home");
      expect(render({ ...exact, end: true })).toBeNull();

      let path = "/Home/details";
      expect(render({ path })?.pattern).toStrictEqual({ path });
      expect(render(path)?.pattern).toStrictEqual({
        path,
        caseSensitive: false,
        end: true,
      });
    });

    it("returns the memoized match", () => {
      let path = "/home";
      let match: PathMatch<string>;
      let firstMatch: PathMatch<string>;

      function HomePage() {
        match = useMatch(path);

        if (!firstMatch) {
          firstMatch = match;
        }

        return null;
      }

      let renderer: TestRenderer.ReactTestRenderer;
      TestRenderer.act(() => {
        renderer = TestRenderer.create(
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={path} element={<HomePage />} />
            </Routes>
          </MemoryRouter>,
        );
      });

      TestRenderer.act(() => {
        renderer.update(
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={path} element={<HomePage />} />
            </Routes>
          </MemoryRouter>,
        );
      });

      expect(match).toBe(firstMatch);
    });
  });
});
