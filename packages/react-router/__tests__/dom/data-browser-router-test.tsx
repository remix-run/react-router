import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import type {
  ActionFunctionArgs,
  DataStrategyResult,
  ErrorResponse,
  Fetcher,
  Location,
  Navigation,
  RouteObject,
} from "../../index";
import {
  Await,
  UNSAFE_DataRouterStateContext as DataRouterStateContext,
  UNSAFE_NavigationContext as NavigationContext,
  Form,
  Link,
  Outlet,
  Route,
  RouterProvider,
  Routes,
  createBrowserRouter,
  createHashRouter,
  isRouteErrorResponse,
  matchRoutes,
  redirect,
  useActionData,
  useAsyncError,
  useFetcher,
  useFetchers,
  useFormAction,
  useLoaderData,
  useLocation,
  useNavigate,
  useNavigation,
  useRouteError,
  useSearchParams,
  useSubmit,
  useViewTransitionState,
} from "../../index";
import { RouterProvider as DOMRouterProvider } from "../../lib/dom-export/dom-router-provider";
import { createDeferred, tick } from "../router/utils/utils";
import getHtml from "../utils/getHtml";
import getWindow from "../utils/getWindow";

testDomRouter("<DataBrowserRouter>", createBrowserRouter, (url) =>
  getWindow(url, false),
);

testDomRouter("<DataHashRouter>", createHashRouter, (url) =>
  getWindow(url, true),
);

function testDomRouter(
  name: string,
  createTestRouter: typeof createBrowserRouter | typeof createHashRouter,
  getWindow: (initialUrl: string, isHash?: boolean) => Window,
) {
  // Utility to assert location info based on the type of router
  function assertLocation(
    testWindow: Window,
    pathname: string,
    search?: string,
  ) {
    if (name === "<DataHashRouter>") {
      expect(testWindow.location.hash).toEqual("#" + pathname + (search || ""));
    } else {
      expect(testWindow.location.pathname).toEqual(pathname);
      if (search) {
        expect(testWindow.location.search).toEqual(search);
      }
    }
  }

  describe(`Router: ${name}`, () => {
    let consoleWarn: jest.SpyInstance;
    let consoleError: jest.SpyInstance;

    beforeEach(() => {
      consoleWarn = jest.spyOn(console, "warn").mockImplementation(() => {});
      consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      window.__staticRouterHydrationData = undefined;
      consoleWarn.mockRestore();
      consoleError.mockRestore();
    });

    describe("hydration", () => {
      it("renders the first route that matches the URL", () => {
        let router = createTestRouter([
          { path: "/", Component: () => <h1>Home</h1> },
        ]);
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <h1>
              Home
            </h1>
          </div>"
        `);
      });

      it("renders the first route that matches the URL when wrapped in a root Route", () => {
        let router = createTestRouter(
          [
            {
              path: "/my/base/path",
              children: [
                {
                  Component: Outlet,
                  children: [
                    { path: "thing", Component: () => <h1>Heyooo</h1> },
                  ],
                },
              ],
            },
          ],
          {
            window: getWindow("/my/base/path/thing"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <h1>
              Heyooo
            </h1>
          </div>"
        `);
      });

      it("renders with hydration data", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              children: [{ path: "child", Component: Comp }],
            },
          ],
          {
            window: getWindow("/child"),
            hydrationData: {
              loaderData: {
                "0": "parent data",
                "0-0": "child data",
              },
              actionData: {
                "0-0": "child action",
              },
            },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let data = useLoaderData();
          let actionData = useActionData();
          let navigation = useNavigation();
          return (
            <div>
              <>{data}</>
              <>{actionData}</>
              <>{navigation.state}</>
              <Outlet />
            </div>
          );
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <div>
              parent data
              idle
              <div>
                child data
                child action
                idle
              </div>
            </div>
          </div>"
        `);
      });

      it("handles automatic hydration from the window", async () => {
        window.__staticRouterHydrationData = {
          loaderData: {
            "0": "parent data",
            "0-0": "child data",
          },
          actionData: {
            "0-0": "child action",
          },
        };
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              children: [{ path: "child", Component: Comp }],
            },
          ],
          {
            window: getWindow("/child"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let data = useLoaderData();
          let actionData = useActionData();
          let navigation = useNavigation();
          return (
            <div>
              <>{data}</>
              <>{actionData}</>
              <>{navigation.state}</>
              <Outlet />
            </div>
          );
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <div>
              parent data
              idle
              <div>
                child data
                child action
                idle
              </div>
            </div>
          </div>"
        `);
      });

      it("renders HydrateFallback while first data fetch happens", async () => {
        let fooDefer = createDeferred();
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              HydrateFallback: () => <p>Loading...</p>,
              children: [
                {
                  path: "foo",
                  loader: () => fooDefer.promise,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>Foo:{data.message}</h1>;
                  },
                },
                { path: "bar", Component: () => <h1>Bar Heading</h1> },
              ],
            },
          ],
          {
            window: getWindow("/foo"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Loading...
            </p>
          </div>"
        `);

        fooDefer.resolve({ message: "From Foo Loader" });
        await waitFor(() => screen.getByText("Foo:From Foo Loader"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <h1>
              Foo:
              From Foo Loader
            </h1>
          </div>"
        `);
      });

      it("renders hydrateFallbackElement while first data fetch and lazy route load happens", async () => {
        let fooDefer = createDeferred();
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              HydrateFallback: () => <p>Loading...</p>,
              children: [
                {
                  path: "foo",
                  lazy: async () => {
                    return {
                      loader: () => fooDefer.promise,
                      Component: () => {
                        let data = useLoaderData() as { message: string };
                        return <h1>Foo:{data.message}</h1>;
                      },
                    };
                  },
                },
                { path: "bar", Component: () => <h1>Bar Heading</h1> },
              ],
            },
          ],
          {
            window: getWindow("/foo"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Loading...
            </p>
          </div>"
        `);

        fooDefer.resolve({ message: "From Lazy Foo Loader" });
        await waitFor(() => screen.getByText("Foo:From Lazy Foo Loader"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <h1>
              Foo:
              From Lazy Foo Loader
            </h1>
          </div>"
        `);
      });

      it("renders ancestor HydrateFallback during hydration middleware-only execution", async () => {
        let middlewareDfd = createDeferred();
        let router = createTestRouter([
          {
            path: "/",
            Component: Outlet,
            HydrateFallback: () => "Loading root...",
            children: [
              {
                index: true,
                middleware: [() => middlewareDfd.promise],
                Component: () => "Hello World!",
              },
            ],
          },
        ]);

        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            Loading root...
          </div>"
        `);

        middlewareDfd.resolve();
        await waitFor(() => screen.getByText("Hello World!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            Hello World!
          </div>"
        `);
      });

      it("renders self HydrateFallback during hydration middleware-only execution", async () => {
        let middlewareDfd = createDeferred();
        let router = createTestRouter([
          {
            path: "/",
            Component: Outlet,
            children: [
              {
                index: true,
                HydrateFallback: () => "Loading index...",
                middleware: [() => middlewareDfd.promise],
                Component: () => "Hello World!",
              },
            ],
          },
        ]);

        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            Loading index...
          </div>"
        `);

        middlewareDfd.resolve();
        await waitFor(() => screen.getByText("Hello World!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            Hello World!
          </div>"
        `);
      });

      it("does not render hydrateFallback if no data fetch or lazy loading is required", async () => {
        let fooDefer = createDeferred();
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              children: [
                {
                  path: "foo",
                  loader: () => fooDefer.promise,
                  HydrateFallback: () => <p>Loading...</p>,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>Foo:{data.message}</h1>;
                  },
                },
                { path: "bar", Component: () => <h1>Bar Heading</h1> },
              ],
            },
          ],
          {
            window: getWindow("/bar"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <h1>
              Bar Heading
            </h1>
          </div>"
        `);
      });

      it("renders HydrateFallback within router contexts", async () => {
        let fooDefer = createDeferred();
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              HydrateFallback: () => <FallbackElement />,
              children: [
                {
                  path: "foo",
                  loader: () => fooDefer.promise,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>Foo:{data.message}</h1>;
                  },
                },
              ],
            },
          ],
          { window: getWindow("/foo") },
        );
        let { container } = render(<RouterProvider router={router} />);

        function FallbackElement() {
          let location = useLocation();
          return <p>Loading{location.pathname}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Loading
              /foo
            </p>
          </div>"
        `);

        fooDefer.resolve({ message: "From Foo Loader" });
        await waitFor(() => screen.getByText("Foo:From Foo Loader"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <h1>
              Foo:
              From Foo Loader
            </h1>
          </div>"
        `);
      });

      it("clears the HydrateFallback when dataStrategy returns partial results during hydration", async () => {
        let dfd = createDeferred<Record<string, DataStrategyResult>>();
        let router = createTestRouter(
          [
            {
              id: "root",
              path: "/",
              loader: true,
              HydrateFallback: () => "Loading...",
              Component: () => (
                <>
                  <h1>Root:{useLoaderData()}</h1>
                  <Outlet />
                </>
              ),
              ErrorBoundary: () => {
                let error = useRouteError();
                return (
                  <pre>
                    Root:
                    {error instanceof Error ? error.message : (error as string)}
                  </pre>
                );
              },
              children: [
                {
                  id: "index",
                  index: true,
                  loader: true,
                  Component: () => <h2>Index:{useLoaderData()}</h2>,
                  ErrorBoundary: () => (
                    <pre>Index:{useRouteError() as string}</pre>
                  ),
                },
              ],
            },
          ],
          {
            dataStrategy: () => dfd.promise,
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            Loading...
          </div>"
        `);

        // Resolve data strategy with only an error at the index route but nothing
        // for the root route
        await dfd.resolve({
          index: {
            type: "error",
            result: "INDEX ERROR",
          },
        });
        await tick();
        await tick();

        // The router stubs in an error for the root route to get out of
        // displaying the HydrateFallback
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <pre>
              Root:
              No result returned from dataStrategy for route root
            </pre>
          </div>"
        `);
      });

      it("handles lazy route initialization before subscription when another subscriber is already attached", async () => {
        const sleep = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms));

        // Kick off some async data load _before_ any react stuff
        let suspensePromise = sleep(100).then(() => "DATA");

        // Create a router that will initialize shortly after the suspense boundary resolves
        let hydrateFallback = jest.fn(() => "Hydrate Fallback");
        let router = createTestRouter([
          {
            path: "/",
            lazy: async () => {
              await sleep(200);
              return { Component: () => <p>Lazy Route</p> };
            },
            HydrateFallback: hydrateFallback,
          },
        ]);
        expect(router.state.initialized).toBe(false);

        // Instrumentation may subscribe before RouterProvider mounts.
        router.subscribe(() => {});
        let subscribe = router.subscribe;
        let initializedAtSubscription: boolean[] = [];
        router.subscribe = (subscriber) => {
          initializedAtSubscription.push(router.state.initialized);
          return subscribe(subscriber);
        };

        // Render a component that will suspend until `suspensePromise` resolves, then
        // renders RouterProvider which sets up listeners for the router state
        function App() {
          // @ts-expect-error Needs React 19 types
          React.use(suspensePromise);
          return <RouterProvider router={router} />;
        }

        // Needs to be wrapped in `act()` for suspense to work properly
        // https://github.com/testing-library/react-testing-library/issues/1375
        await act(async () => {
          render(
            <React.Suspense fallback="Suspense Fallback">
              <App />
            </React.Suspense>,
          );
        });

        expect(screen.getByText("Suspense Fallback")).toBeDefined();
        await waitFor(() => screen.getByText("Lazy Route"));
        expect(screen.queryByText("Suspense Fallback")).toBeNull();
        expect(screen.queryByText("Hydrate Fallback")).toBeNull();
        // Ensure initialization happened after the provider rendered its fallback
        // but before it subscribed, so this actually exercises the race.
        expect(hydrateFallback).toHaveBeenCalled();
        expect(initializedAtSubscription[0]).toBe(true);
      });

      it("renders a discovered HydrateFallback before subscription while initialization is still pending", async () => {
        const sleep = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms));
        let suspensePromise = sleep(100);
        let loader = createDeferred();
        let rootFallback = jest.fn(() => <p>Root Fallback</p>);
        let router = createTestRouter(
          [
            {
              id: "root",
              path: "/",
              Component: Outlet,
              HydrateFallback: rootFallback,
            },
          ],
          {
            window: getWindow("/child"),
            async patchRoutesOnNavigation({ patch }) {
              await sleep(200);
              patch("root", [
                {
                  id: "child",
                  path: "child",
                  loader: () => loader.promise,
                  Component: () => <p>Child</p>,
                  HydrateFallback: () => <p>Child Fallback</p>,
                },
              ]);
            },
          },
        );
        expect(router.state.initialized).toBe(false);

        let subscribe = router.subscribe;
        let statesAtSubscription: {
          initialized: boolean;
          routeIds: string[];
        }[] = [];
        router.subscribe = (subscriber) => {
          statesAtSubscription.push({
            initialized: router.state.initialized,
            routeIds: router.state.matches.map((match) => match.route.id),
          });
          return subscribe(subscriber);
        };

        function App() {
          // @ts-expect-error Needs React 19 types
          React.use(suspensePromise);
          return <RouterProvider router={router} />;
        }

        try {
          await act(async () => {
            render(
              <React.Suspense fallback="Suspense Fallback">
                <App />
              </React.Suspense>,
            );
          });

          await waitFor(() => expect(statesAtSubscription).toHaveLength(1));
          // Discovery must finish after the initial render but before subscription,
          // while the child loader keeps initialized false throughout the race.
          expect(rootFallback).toHaveBeenCalled();
          expect(statesAtSubscription[0]).toEqual({
            initialized: false,
            routeIds: ["root", "child"],
          });
          expect(router.state.initialized).toBe(false);
          await waitFor(() => screen.getByText("Child Fallback"));
          expect(screen.queryByText("Root Fallback")).toBeNull();

          await act(async () => {
            await loader.resolve("data");
          });
          await waitFor(() => screen.getByText("Child"));
        } finally {
          router.dispose();
          await act(async () => {
            await loader.resolve("data");
          });
        }
      });

      it("only reports initial loader errors once when initialization completes before subscription", async () => {
        const sleep = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms));

        let suspensePromise = sleep(100).then(() => "DATA");
        let onError = jest.fn();
        let router = createTestRouter([
          {
            path: "/",
            loader: () =>
              sleep(200).then(() => {
                throw new Error("Loader failed");
              }),
            Component: () => <p>Data:{useLoaderData()}</p>,
            ErrorBoundary: () => <p>Route Error Boundary</p>,
            HydrateFallback: () => "Hydrate Fallback",
          },
        ]);
        expect(router.state.initialized).toBe(false);

        function App() {
          // @ts-expect-error Needs React 19 types
          React.use(suspensePromise);
          return <RouterProvider router={router} onError={onError} />;
        }

        await act(async () => {
          render(
            <React.Suspense fallback="Suspense Fallback">
              <App />
            </React.Suspense>,
          );
        });

        expect(screen.getByText("Suspense Fallback")).toBeDefined();
        await waitFor(() => screen.getByText("Route Error Boundary"));
        expect(onError).toHaveBeenCalledTimes(1);
      });

      it("handles initialization races when another subscriber is already attached", async () => {
        const sleep = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms));

        let suspensePromise = sleep(100).then(() => "DATA");
        let router = createTestRouter([
          {
            path: "/",
            loader: () => sleep(200).then(() => "LOADER"),
            Component: () => <p>Data:{useLoaderData()}</p>,
            HydrateFallback: () => "Hydrate Fallback",
          },
        ]);
        router.subscribe(() => {});
        expect(router.state.initialized).toBe(false);

        function App() {
          // @ts-expect-error Needs React 19 types
          React.use(suspensePromise);
          return <RouterProvider router={router} />;
        }

        await act(async () => {
          render(
            <React.Suspense fallback="Suspense Fallback">
              <App />
            </React.Suspense>,
          );
        });

        expect(screen.getByText("Suspense Fallback")).toBeDefined();
        await waitFor(() => screen.getByText("Data:LOADER"));
        expect(screen.queryByText("Suspense Fallback")).toBeNull();
      });
    });

    describe("navigations", () => {
      it("renders a navigation from a route layout effect before subscription", async () => {
        function Home() {
          let navigate = useNavigate();
          React.useLayoutEffect(() => {
            void navigate("/other");
          }, [navigate]);
          return <h1>Home</h1>;
        }

        let router = createTestRouter(
          [
            { path: "/", Component: Home },
            { path: "/other", Component: () => <h1>Other</h1> },
          ],
          { window: getWindow("/") },
        );
        expect(router.state.initialized).toBe(true);

        try {
          render(<RouterProvider router={router} />);

          // The child layout effect navigates before RouterProvider subscribes,
          // without changing initialized from its initial value of true.
          expect(router.state.location.pathname).toBe("/other");
          expect(router.state.initialized).toBe(true);
          await waitFor(() => screen.getByText("Other"));
          expect(screen.queryByText("Home")).toBeNull();
        } finally {
          router.dispose();
        }
      });

      it("handles link navigations", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              children: [
                { path: "foo", Component: () => <h1>Foo Heading</h1> },
                { path: "bar", Component: () => <h1>Bar Heading</h1> },
              ],
            },
          ],
          { window: getWindow("/foo") },
        );
        render(<RouterProvider router={router} />);

        function Layout() {
          return (
            <div>
              <Link to="/foo">Link to Foo</Link>
              <Link to="/bar">Link to Bar</Link>
              <Outlet />
            </div>
          );
        }

        expect(screen.getByText("Foo Heading")).toBeDefined();
        fireEvent.click(screen.getByText("Link to Bar"));
        await waitFor(() => screen.getByText("Bar Heading"));

        fireEvent.click(screen.getByText("Link to Foo"));
        await waitFor(() => screen.getByText("Foo Heading"));
      });

      it("executes route loaders on navigation", async () => {
        let barDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              children: [
                { path: "foo", Component: () => <h1>Foo</h1> },
                {
                  path: "bar",
                  loader: () => barDefer.promise,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>{data.message}</h1>;
                  },
                },
              ],
            },
          ],
          { window: getWindow("/foo") },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigation = useNavigation();
          return (
            <div>
              <Link to="/bar">Link to Bar</Link>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Foo
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Link to Bar"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <h1>
                Foo
              </h1>
            </div>"
          `);

        barDefer.resolve({ message: "Bar Loader" });
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Bar Loader
              </h1>
            </div>"
          `);
      });

      it("executes lazy route loaders on navigation", async () => {
        let barDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              children: [
                { path: "foo", Component: () => <h1>Foo</h1> },
                {
                  path: "bar",
                  lazy: async () => ({
                    loader: () => barDefer.promise,
                    Component: () => {
                      let data = useLoaderData() as { message: string };
                      return <h1>{data.message}</h1>;
                    },
                  }),
                },
              ],
            },
          ],
          {
            window: getWindow("/foo"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigation = useNavigation();
          return (
            <div>
              <Link to="/bar">Link to Bar</Link>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Foo
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Link to Bar"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <h1>
                Foo
              </h1>
            </div>"
          `);

        barDefer.resolve({ message: "Bar Loader" });
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Bar Loader
              </h1>
            </div>"
          `);
      });

      it("executes route loaders on <Form method=get> navigations", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              action: () => actionDefer.promise,
              loader: async ({ request }) => {
                let resolvedValue = await loaderDefer.promise;
                let urlParam = new URL(
                  `https://remix.run${request.url}`,
                ).searchParams.get("test");
                return `${resolvedValue}:${urlParam}`;
              },
              Component: Home,
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let actionData = useActionData() as string | undefined;
          let navigation = useNavigation();
          return (
            <div>
              <Form method="get">
                <input name="test" value="value" />
                <button type="submit">Submit Form</button>
              </Form>
              <div id="output">
                <p>{navigation.state}</p>
                <p>{data}</p>
                <p>{actionData}</p>
              </div>
              <Outlet />
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p />
              <p />
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("loading"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <p />
              <p />
            </div>"
          `);

        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Loader Data:value
              </p>
              <p />
            </div>"
          `);
      });

      it("executes lazy route loaders on <Form method=get> navigations", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Home,
              children: [
                { index: true, Component: () => <h1>Home</h1> },
                {
                  path: "path",
                  lazy: async () => ({
                    action: () => actionDefer.promise,
                    loader: async ({ request }) => {
                      let resolvedValue = await loaderDefer.promise;
                      let urlParam = new URL(
                        `https://remix.run${request.url}`,
                      ).searchParams.get("test");
                      return `${resolvedValue}:${urlParam}`;
                    },
                    Component() {
                      let data = useLoaderData() as string;
                      let actionData = useActionData() as string | undefined;
                      return (
                        <>
                          <h1>Path</h1>
                          <p>{data}</p>
                          <p>{actionData}</p>
                        </>
                      );
                    },
                  }),
                },
              ],
            },
          ],
          {
            window: getWindow("/"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let navigation = useNavigation();
          return (
            <div>
              <Form method="get" action="path">
                <input name="test" value="value" />
                <button type="submit">Submit Form</button>
              </Form>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }

        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("loading"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Path
              </h1>
              <p>
                Loader Data:value
              </p>
              <p />
            </div>"
          `);
      });
    });

    describe("submissions", () => {
      it("executes route actions/loaders on useSubmit navigations", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              action: () => actionDefer.promise,
              loader: () => loaderDefer.promise,
              Component: Home,
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let actionData = useActionData() as string | undefined;
          let navigation = useNavigation();
          let submit = useSubmit();
          let formRef = React.useRef<HTMLFormElement>(null);
          return (
            <div>
              <form method="post" action="/" ref={formRef}>
                <input name="test" value="value" />
              </form>
              <button onClick={() => submit(formRef.current!)}>
                Submit Form
              </button>
              <div id="output">
                <p>{navigation.state}</p>
                <p>{data}</p>
                <p>{actionData}</p>
              </div>
              <Outlet />
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p />
              <p />
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("submitting"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                submitting
              </p>
              <p />
              <p />
            </div>"
          `);

        actionDefer.resolve("Action Data");
        await waitFor(() => screen.getByText("loading"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <p />
              <p>
                Action Data
              </p>
            </div>"
          `);

        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Loader Data
              </p>
              <p>
                Action Data
              </p>
            </div>"
          `);
      });

      it("executes lazy route actions/loaders on useSubmit navigations", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Home,
              children: [
                { index: true, Component: () => <h1>Home</h1> },
                {
                  path: "action",
                  lazy: async () => ({
                    action: () => actionDefer.promise,
                    loader: () => loaderDefer.promise,
                    Component() {
                      let data = useLoaderData() as string;
                      let actionData = useActionData() as string | undefined;
                      return (
                        <>
                          <h1>Action</h1>
                          <p>{data}</p>
                          <p>{actionData}</p>
                        </>
                      );
                    },
                  }),
                },
              ],
            },
          ],
          {
            window: getWindow("/"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let navigation = useNavigation();
          let submit = useSubmit();
          let formRef = React.useRef<HTMLFormElement>(null);
          return (
            <div>
              <form method="post" action="/action" ref={formRef}>
                <input name="test" value="value" />
              </form>
              <button onClick={() => submit(formRef.current)}>
                Submit Form
              </button>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }

        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("submitting"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                submitting
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        actionDefer.resolve("Action Data");
        await waitFor(() => screen.getByText("loading"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Action
              </h1>
              <p>
                Loader Data
              </p>
              <p>
                Action Data
              </p>
            </div>"
          `);
      });

      it("executes route actions/loaders on <Form method=post> navigations", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              action: async ({ request }) => {
                let resolvedValue = await actionDefer.promise;
                let formData = await request.formData();
                return `${resolvedValue}:${formData.get("test")}`;
              },
              loader: () => loaderDefer.promise,
              Component: Home,
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let actionData = useActionData() as string | undefined;
          let navigation = useNavigation();
          return (
            <div>
              <Form method="post">
                <input name="test" value="value" />
                <button type="submit">Submit Form</button>
              </Form>
              <div id="output">
                <p>{navigation.state}</p>
                <p>{data}</p>
                <p>{actionData}</p>
              </div>
              <Outlet />
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p />
              <p />
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("submitting"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                submitting
              </p>
              <p />
              <p />
            </div>"
          `);

        actionDefer.resolve("Action Data");
        await waitFor(() => screen.getByText("loading"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <p />
              <p>
                Action Data:value
              </p>
            </div>"
          `);

        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Loader Data
              </p>
              <p>
                Action Data:value
              </p>
            </div>"
          `);
      });

      it("executes lazy route actions/loaders on <Form method=post> navigations", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Home,
              children: [
                { index: true, Component: () => <h1>Home</h1> },
                {
                  path: "action",
                  lazy: async () => ({
                    action: async ({ request }) => {
                      let resolvedValue = await actionDefer.promise;
                      let formData = await request.formData();
                      return `${resolvedValue}:${formData.get("test")}`;
                    },
                    loader: () => loaderDefer.promise,
                    Component() {
                      let data = useLoaderData() as string;
                      let actionData = useActionData() as string | undefined;
                      return (
                        <>
                          <h1>Action</h1>
                          <p>{data}</p>
                          <p>{actionData}</p>
                        </>
                      );
                    },
                  }),
                },
              ],
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let navigation = useNavigation();
          return (
            <div>
              <Form method="post" action="action">
                <input name="test" value="value" />
                <button type="submit">Submit Form</button>
              </Form>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }

        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("submitting"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                submitting
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        actionDefer.resolve("Action Data");
        await waitFor(() => screen.getByText("loading"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <h1>
                Home
              </h1>
            </div>"
          `);

        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Action
              </h1>
              <p>
                Loader Data
              </p>
              <p>
                Action Data:value
              </p>
            </div>"
          `);
      });

      it("supports <Form state>", async () => {
        let testWindow = getWindow("/");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return (
                  <Form method="post" action="/action" state={{ key: "value" }}>
                    <button type="submit">Submit</button>
                  </Form>
                );
              },
            },
            {
              path: "/action",
              action: () => null,
              Component() {
                let state = useLocation().state;
                return <p>{JSON.stringify(state)}</p>;
              },
            },
          ],
          { window: testWindow },
        );
        let { container } = render(<RouterProvider router={router} />);
        expect(testWindow.history.state.usr).toBeUndefined();

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText('{"key":"value"}'));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              {"key":"value"}
            </p>
          </div>"
        `);
        expect(testWindow.history.state.usr).toEqual({ key: "value" });
      });

      it("supports <Form reloadDocument={true}>", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter([
          { path: "/", action: actionSpy, Component: Home },
        ]);
        render(<RouterProvider router={router} />);

        let handlerCalled;
        let defaultPrevented;

        function Home() {
          return (
            <Form
              method="post"
              reloadDocument={true}
              onSubmit={(e) => {
                handlerCalled = true;
                defaultPrevented = e.defaultPrevented;
              }}
            >
              <input name="test" value="value" />
              <button type="submit">Submit Form</button>
            </Form>
          );
        }

        fireEvent.click(screen.getByText("Submit Form"));
        expect(handlerCalled).toBe(true);
        expect(defaultPrevented).toBe(false);
        expect(actionSpy).not.toHaveBeenCalled();
      });

      it("allows a button to override the <form method>", async () => {
        let loaderDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              id: "index",
              path: "/",
              action: async () => {
                throw new Error("Should not hit this");
              },
              loader: () => loaderDefer.promise,
              Component: Home,
            },
          ],
          {
            hydrationData: { loaderData: { index: "Initial Data" } },
            window: getWindow("/"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let navigation = useNavigation();
          return (
            <div>
              <Form method="post">
                <input name="test" value="value" />
                <button type="submit" formMethod="get">
                  Submit Form
                </button>
              </Form>
              <div id="output">
                <p>{navigation.state}</p>
                <p>{data}</p>
              </div>
              <Outlet />
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Initial Data
              </p>
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("loading"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                loading
              </p>
              <p>
                Initial Data
              </p>
            </div>"
          `);

        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Loader Data
              </p>
            </div>"
          `);
      });

      it("allows a button to override the <form action>", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              children: [
                {
                  path: "foo",
                  action: () => {
                    throw new Error("No");
                  },
                  children: [
                    {
                      path: "bar",
                      action: () => "Yes",
                      Component: () => {
                        let actionData = useActionData() as string | undefined;
                        return (
                          <Form method="post" action="/foo">
                            <p>{actionData || "No"}</p>
                            <button type="submit" formAction="/foo/bar">
                              Submit
                            </button>
                          </Form>
                        );
                      },
                    },
                  ],
                },
              ],
            },
          ],
          {
            window: getWindow("/foo/bar"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/foo",
        );
        expect(
          container.querySelector("button")?.getAttribute("formaction"),
        ).toBe("/foo/bar");

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("Yes"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <form
              action="/foo"
              data-discover="true"
              method="post"
            >
              <p>
                Yes
              </p>
              <button
                formaction="/foo/bar"
                type="submit"
              >
                Submit
              </button>
            </form>
          </div>"
        `);
      });

      it("supports uppercase form method attributes", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              id: "index",
              path: "/",
              action: async ({ request }) => {
                let resolvedValue = await actionDefer.promise;
                let formData = await request.formData();
                return `${resolvedValue}:${formData.get("test")}`;
              },
              loader: () => loaderDefer.promise,
              Component: Home,
            },
          ],
          {
            hydrationData: { loaderData: { index: "Initial Data" } },
            window: getWindow("/"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let actionData = useActionData() as string | undefined;
          let navigation = useNavigation();
          return (
            <div>
              <Form method="post">
                <input name="test" value="value" />
                <button type="submit">Submit Form</button>
              </Form>
              <div id="output">
                <p>{navigation.state}</p>
                <p>{data}</p>
                <p>{actionData}</p>
              </div>
              <Outlet />
            </div>
          );
        }

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("submitting"));
        actionDefer.resolve("Action Data");
        await waitFor(() => screen.getByText("loading"));
        loaderDefer.resolve("Loader Data");
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Loader Data
              </p>
              <p>
                Action Data:value
              </p>
            </div>"
          `);
      });
    });

    describe("POP navigations", () => {
      it("renders 404 errors without a root route and recovers on POP navigation", async () => {
        let testWindow = getWindow("/one");
        let router = createTestRouter(
          [
            { path: "/one", Component: () => <h1>One</h1> },
            { path: "/two", Component: () => <h1>Two</h1> },
          ],
          { window: testWindow },
        );
        render(<RouterProvider router={router} />);

        expect(
          screen.getByRole("heading", { name: "One" }),
        ).toBeInTheDocument();

        await act(() => router.navigate("/junk"));

        assertLocation(testWindow, "/junk");
        expect(
          screen.getByRole("heading", {
            name: "Unexpected Application Error!",
          }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole("heading", { name: "404 Not Found" }),
        ).toBeInTheDocument();

        await act(() => router.navigate(-1));

        assertLocation(testWindow, "/one");
        expect(
          screen.getByRole("heading", { name: "One" }),
        ).toBeInTheDocument();
        expect(router.state.errors).toBeNull();

        await act(() => router.navigate(1));

        assertLocation(testWindow, "/junk");
        expect(router.state.historyAction).toBe("POP");
        expect(
          screen.getByRole("heading", { name: "404 Not Found" }),
        ).toBeInTheDocument();

        await act(() => router.navigate(-1));

        expect(
          screen.getByRole("heading", { name: "One" }),
        ).toBeInTheDocument();
        expect(router.state.errors).toBeNull();
        router.dispose();
      });

      it("exposes promise from useNavigate (popstate)", async () => {
        let sequence: string[] = [];
        let router = createTestRouter(
          [
            {
              id: "home",
              path: "/",
              async loader() {
                sequence.push("loader start");
                await new Promise((r) => setTimeout(r, 100));
                sequence.push("loader end");
                return null;
              },
              Component() {
                sequence.push("render");
                return (
                  <>
                    <h1>Home</h1>
                    <Link to="/page">Go to page</Link>
                  </>
                );
              },
            },
            {
              path: "/page",
              Component: () => {
                let navigate = useNavigate();
                return (
                  <>
                    <h1>Page</h1>
                    <button
                      onClick={async () => {
                        sequence.push("call navigate");
                        await navigate(-1);
                        sequence.push("navigate resolved");
                      }}
                    >
                      Back
                    </button>
                  </>
                );
              },
            },
          ],
          {
            hydrationData: { loaderData: { home: null } },
            window: getWindow("/"),
          },
        );

        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toContain("Home");
        fireEvent.click(screen.getByText("Go to page"));
        await waitFor(() => screen.getByText("Page"));
        sequence.splice(0); // clear sequence

        fireEvent.click(screen.getByText("Back"));
        await waitFor(() => screen.getByText("Home"));

        expect(sequence).toEqual([
          "call navigate",
          "loader start",
          "loader end",
          "navigate resolved",
          "render",
        ]);
      });

      it("restores falsy location state on POP and router initialization", async () => {
        let testWindow = getWindow("/");
        let routes: RouteObject[] = [{ path: "*", Component: () => null }];
        let router = createTestRouter(routes, { window: testWindow });

        await router.navigate("/saved", { state: false });
        await router.navigate("/other");
        await router.navigate(-1);
        expect(router.state.location).toMatchObject({
          pathname: "/saved",
          state: false,
        });
        router.dispose();

        let reloaded = createTestRouter(routes, { window: testWindow });
        expect(reloaded.state.location).toMatchObject({
          pathname: "/saved",
          state: false,
        });
        reloaded.dispose();
      });
    });

    describe("history action", () => {
      it('defaults <Form method="get"> to be a PUSH navigation', async () => {
        let router = createTestRouter(
          [
            {
              Component: Layout,
              children: [
                { index: true, Component: () => <h1>index</h1> },
                { path: "1", Component: () => <h1>Page 1</h1> },
                { path: "2", Component: () => <h1>Page 2</h1> },
              ],
            },
          ],
          {},
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigate = useNavigate();
          return (
            <>
              <Form action="1">
                <input name="test" defaultValue="value" />
                <button type="submit">Submit Form</button>
              </Form>
              <button onClick={() => navigate(-1)}>Go back</button>
              <div className="output">
                <Outlet />
              </div>
            </>
          );
        }

        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                index
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("Page 1"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                Page 1
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Go back"));
        await waitFor(() => screen.getByText("index"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                index
              </h1>
            </div>"
          `);
      });

      it('defaults <Form method="post"> to be a REPLACE navigation', async () => {
        let router = createTestRouter(
          [
            {
              Component: Layout,
              children: [
                { index: true, Component: () => <h1>Index Page</h1> },
                {
                  path: "form",
                  action: () => "action data",
                  Component: FormPage,
                },
                { path: "result", Component: () => <h1>Result Page</h1> },
              ],
            },
          ],
          {},
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigate = useNavigate();
          return (
            <>
              <Link to="form">Go to Form</Link>
              <button onClick={() => navigate(-1)}>Go back</button>
              <div className="output">
                <Outlet />
              </div>
            </>
          );
        }

        function FormPage() {
          let data = useActionData() as string | undefined;
          return (
            <Form method="post">
              <p>Form Page</p>
              <p>{data}</p>
              <input name="test" defaultValue="value" />
              <button type="submit">Submit</button>
            </Form>
          );
        }

        let html = () => getHtml(container.querySelector(".output")!);

        // Start on index page
        expect(html()).toMatch("Index Page");

        // Navigate to form page
        fireEvent.click(screen.getByText("Go to Form"));
        await waitFor(() => screen.getByText("Form Page"));
        expect(html()).not.toMatch("action result");

        // Submit without redirect does a replace
        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("action data"));
        expect(html()).toMatch("Form Page");
        expect(html()).toMatch("action data");

        // Back navigate to index page
        fireEvent.click(screen.getByText("Go back"));
        await waitFor(() => screen.getByText("Index Page"));
      });

      it('defaults <Form method="post"> to be a REPLACE navigation when its action is the current URL with characters that get encoded', async () => {
        let router = createTestRouter(
          [
            {
              Component: Layout,
              children: [
                { index: true, Component: () => <h1>Index Page</h1> },
                {
                  path: "café",
                  action: () => "action data",
                  Component: FormPage,
                },
              ],
            },
          ],
          {},
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigate = useNavigate();
          return (
            <>
              <Link to="café?q=a b">Go to Form</Link>
              <button onClick={() => navigate(-1)}>Go back</button>
              <div className="output">
                <Outlet />
              </div>
            </>
          );
        }

        function FormPage() {
          let data = useActionData() as string | undefined;
          return (
            <Form method="post" action="/café?q=a b">
              <p>Form Page</p>
              <p>{data}</p>
              <input name="test" defaultValue="value" />
              <button type="submit">Submit</button>
            </Form>
          );
        }

        let html = () => getHtml(container.querySelector(".output")!);

        // Start on index page
        expect(html()).toMatch("Index Page");

        // Navigate to form page
        fireEvent.click(screen.getByText("Go to Form"));
        await waitFor(() => screen.getByText("Form Page"));
        expect(router.state.location.pathname).toBe("/caf%C3%A9");
        expect(router.state.location.search).toBe("?q=a%20b");

        // Submit without redirect does a replace
        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("action data"));
        expect(router.state.historyAction).toBe("REPLACE");
        expect(router.state.location.pathname).toBe("/caf%C3%A9");
        expect(router.state.location.search).toBe("?q=a%20b");

        // Back navigate to index page
        fireEvent.click(screen.getByText("Go back"));
        await waitFor(() => screen.getByText("Index Page"));
      });

      it('defaults <Form method="post"> to be a REPLACE navigation when its action matches the current URL as loaded', async () => {
        // Browsers encode the `'` in the query of a path URL but keep it as-is
        // in a hash URL, so the loaded location differs between routers
        let router = createTestRouter(
          [
            {
              path: "search",
              action: () => "action data",
              Component() {
                let data = useActionData() as string | undefined;
                return (
                  <Form method="post" action="/search?q=O'Reilly">
                    <p>{data}</p>
                    <button type="submit">Submit</button>
                  </Form>
                );
              },
            },
          ],
          { window: getWindow("/search?q=O'Reilly") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("action data"));
        expect(router.state.historyAction).toBe("REPLACE");
      });

      it('Uses a PUSH navigation on <Form method="post"> if it redirects', async () => {
        let router = createTestRouter(
          [
            {
              Component: Layout,
              children: [
                { index: true, Component: () => <h1>Index Page</h1> },
                {
                  path: "form",
                  action: () =>
                    new Response(null, {
                      status: 302,
                      headers: { Location: "/result" },
                    }),
                  Component: FormPage,
                },
                { path: "result", Component: () => <h1>Result Page</h1> },
              ],
            },
          ],
          { hydrationData: {} },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigate = useNavigate();
          return (
            <>
              <Link to="form">Go to Form</Link>
              <button onClick={() => navigate(-1)}>Go back</button>
              <div className="output">
                <Outlet />
              </div>
            </>
          );
        }

        function FormPage() {
          let data = useActionData() as string | undefined;
          return (
            <Form method="post">
              <p>Form Page</p>
              <p>{data}</p>
              <input name="test" defaultValue="value" />
              <button type="submit">Submit</button>
            </Form>
          );
        }

        let html = () => getHtml(container.querySelector(".output")!);

        // Start on index page
        expect(html()).toMatch("Index Page");

        // Navigate to form page
        fireEvent.click(screen.getByText("Go to Form"));
        await waitFor(() => screen.getByText("Form Page"));

        // Submit with redirect
        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("Result Page"));

        // Back navigate to form page
        fireEvent.click(screen.getByText("Go back"));
        await waitFor(() => screen.getByText("Form Page"));
      });

      it('defaults useSubmit({ method: "get" }) to be a PUSH navigation', async () => {
        let router = createTestRouter(
          [
            {
              Component: Layout,
              children: [
                { index: true, Component: () => <h1>index</h1> },
                {
                  path: "1",
                  loader: () => "1",
                  Component: () => <h1>Page 1</h1>,
                },
                {
                  path: "2",
                  loader: () => "2",
                  Component: () => <h1>Page 2</h1>,
                },
              ],
            },
          ],
          {
            window: getWindow("/"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigate = useNavigate();
          let submit = useSubmit();
          let formData = new FormData();
          formData.append("test", "value");
          return (
            <>
              <button
                onClick={() => submit(formData, { action: "1", method: "get" })}
              >
                Submit
              </button>
              <button onClick={() => navigate(-1)}>Go back</button>
              <div className="output">
                <Outlet />
              </div>
            </>
          );
        }

        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                index
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("Page 1"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                Page 1
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Go back"));
        await waitFor(() => screen.getByText("index"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                index
              </h1>
            </div>"
          `);
      });

      it('defaults useSubmit({ method: "post" }) to a new location to be a PUSH navigation', async () => {
        let router = createTestRouter(
          [
            {
              Component: Layout,
              children: [
                { index: true, Component: () => <h1>index</h1> },
                { path: "1", Component: () => <h1>Page 1</h1> },
                {
                  path: "2",
                  action: () => "action",
                  Component: () => <h1>Page 2</h1>,
                },
              ],
            },
          ],
          {
            window: getWindow("/"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigate = useNavigate();
          let submit = useSubmit();
          let formData = new FormData();
          formData.append("test", "value");
          return (
            <>
              <Link to="1">Go to 1</Link>
              <button
                onClick={() => {
                  submit(formData, { action: "2", method: "post" });
                }}
              >
                Submit
              </button>
              <button onClick={() => navigate(-1)}>Go back</button>
              <div className="output">
                <Outlet />
              </div>
            </>
          );
        }

        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                index
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Go to 1"));
        await waitFor(() => screen.getByText("Page 1"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                Page 1
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("Page 2"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                Page 2
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Go back"));
        await waitFor(() => screen.getByText("Page 1"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                Page 1
              </h1>
            </div>"
          `);
      });

      it('defaults useSubmit({ method: "post" }) to the same location to be a REPLACE navigation', async () => {
        let router = createTestRouter(
          [
            {
              Component: Layout,
              children: [
                { index: true, Component: () => <h1>index</h1> },
                {
                  path: "1",
                  action: () => "action",
                  loader: () => "1",
                  Component: Page,
                },
              ],
            },
          ],
          {
            window: getWindow("/"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigate = useNavigate();
          let submit = useSubmit();
          let formData = new FormData();
          formData.append("test", "value");
          return (
            <>
              <Link to="1">Go to 1</Link>
              <button
                onClick={() => {
                  submit(formData, { action: "1", method: "post" });
                }}
              >
                Submit
              </button>
              <button onClick={() => navigate(-1)}>Go back</button>
              <div className="output">
                <Outlet />
              </div>
            </>
          );
        }

        function Page() {
          let actionData = useActionData() as string | undefined;
          return (
            <>
              <h1>Page 1</h1>
              <p>{actionData}</p>
            </>
          );
        }

        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                index
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Go to 1"));
        await waitFor(() => screen.getByText("Page 1"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                Page 1
              </h1>
              <p />
            </div>"
          `);

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("action"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                Page 1
              </h1>
              <p>
                action
              </p>
            </div>"
          `);

        fireEvent.click(screen.getByText("Go back"));
        await waitFor(() => screen.getByText("index"));
        expect(getHtml(container.querySelector(".output")!))
          .toMatchInlineSnapshot(`
            "<div
              class="output"
            >
              <h1>
                index
              </h1>
            </div>"
          `);
      });
    });

    describe("preventScrollReset", () => {
      it("handles link navigations with preventScrollReset", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              children: [
                { path: "foo", Component: () => <h1>Foo Heading</h1> },
                { path: "bar", Component: () => <h1>Bar Heading</h1> },
              ],
            },
          ],
          { window: getWindow("/foo") },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let state = React.useContext(DataRouterStateContext);
          return (
            <div>
              <Link to="/foo" preventScrollReset>
                Link to Foo
              </Link>
              <Link to="/bar">Link to Bar</Link>
              <p id="preventScrollReset">{String(state?.preventScrollReset)}</p>
              <Outlet />
            </div>
          );
        }

        fireEvent.click(screen.getByText("Link to Bar"));
        await waitFor(() => screen.getByText("Bar Heading"));
        expect(getHtml(container.querySelector("#preventScrollReset")!))
          .toMatchInlineSnapshot(`
            "<p
              id="preventScrollReset"
            >
              false
            </p>"
          `);

        fireEvent.click(screen.getByText("Link to Foo"));
        await waitFor(() => screen.getByText("Foo Heading"));
        expect(getHtml(container.querySelector("#preventScrollReset")!))
          .toMatchInlineSnapshot(`
            "<p
              id="preventScrollReset"
            >
              true
            </p>"
          `);
      });

      it("handles link navigations with preventScrollReset={true}", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              children: [
                { path: "foo", Component: () => <h1>Foo Heading</h1> },
                { path: "bar", Component: () => <h1>Bar Heading</h1> },
              ],
            },
          ],
          { window: getWindow("/foo") },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let state = React.useContext(DataRouterStateContext);
          return (
            <div>
              <Link to="/foo" preventScrollReset={true}>
                Link to Foo
              </Link>
              <Link to="/bar">Link to Bar</Link>
              <p id="preventScrollReset">{String(state?.preventScrollReset)}</p>
              <Outlet />
            </div>
          );
        }

        fireEvent.click(screen.getByText("Link to Bar"));
        await waitFor(() => screen.getByText("Bar Heading"));
        expect(getHtml(container.querySelector("#preventScrollReset")!))
          .toMatchInlineSnapshot(`
            "<p
              id="preventScrollReset"
            >
              false
            </p>"
          `);

        fireEvent.click(screen.getByText("Link to Foo"));
        await waitFor(() => screen.getByText("Foo Heading"));
        expect(getHtml(container.querySelector("#preventScrollReset")!))
          .toMatchInlineSnapshot(`
            "<p
              id="preventScrollReset"
            >
              true
            </p>"
          `);
      });
    });

    describe("basename", () => {
      it("supports a basename prop", () => {
        let router = createTestRouter(
          [{ path: "thing", Component: () => <h1>Heyooo</h1> }],
          {
            basename: "/my/base/path",
            window: getWindow("/my/base/path/thing"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <h1>
              Heyooo
            </h1>
          </div>"
        `);
      });
      it("handles link navigations when using a basename", async () => {
        let testWindow = getWindow("/base/name/foo");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              children: [
                { path: "foo", Component: () => <h1>Foo Heading</h1> },
                { path: "bar", Component: () => <h1>Bar Heading</h1> },
              ],
            },
          ],
          {
            window: testWindow,
            basename: "/base/name",
          },
        );
        render(<RouterProvider router={router} />);

        function Layout() {
          return (
            <div>
              <Link to="/foo">Link to Foo</Link>
              <Link to="/bar">Link to Bar</Link>
              <div id="output">
                <Outlet />
              </div>
            </div>
          );
        }

        assertLocation(testWindow, "/base/name/foo");
        expect(screen.getByText("Foo Heading")).toBeDefined();

        fireEvent.click(screen.getByText("Link to Bar"));
        await waitFor(() => screen.getByText("Bar Heading"));
        assertLocation(testWindow, "/base/name/bar");

        fireEvent.click(screen.getByText("Link to Foo"));
        await waitFor(() => screen.getByText("Foo Heading"));
        assertLocation(testWindow, "/base/name/foo");
      });

      it('supports a basename on <Form method="get">', async () => {
        let testWindow = getWindow("/base/path");
        let router = createTestRouter([{ path: "path", Component: Comp }], {
          basename: "/base",
          window: testWindow,
        });
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let location = useLocation();
          return (
            <Form>
              <p>{location.pathname + location.search}</p>
              <input name="a" defaultValue="1" />
              <button type="submit" name="b" value="2">
                Submit
              </button>
            </Form>
          );
        }

        assertLocation(testWindow, "/base/path");
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <form
              action="/base/path"
              data-discover="true"
              method="get"
            >
              <p>
                /path
              </p>
              <input
                name="a"
                value="1"
              />
              <button
                name="b"
                type="submit"
                value="2"
              >
                Submit
              </button>
            </form>
          </div>"
        `);

        fireEvent.click(screen.getByText("Submit"));
        assertLocation(testWindow, "/base/path", "?a=1&b=2");
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <form
              action="/base/path?a=1&b=2"
              data-discover="true"
              method="get"
            >
              <p>
                /path?a=1&b=2
              </p>
              <input
                name="a"
                value="1"
              />
              <button
                name="b"
                type="submit"
                value="2"
              >
                Submit
              </button>
            </form>
          </div>"
        `);
      });

      it('supports a basename on <Form method="post">', async () => {
        let testWindow = getWindow("/base/path");
        let router = createTestRouter(
          [
            {
              path: "path",
              action: () => "action data",
              Component: Comp,
            },
          ],
          {
            basename: "/base",

            window: testWindow,
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let location = useLocation();
          let data = useActionData() as string | undefined;
          return (
            <Form method="post">
              <p>{location.pathname + location.search}</p>
              {data && <p>{data}</p>}
              <input name="a" defaultValue="1" />
              <button type="submit" name="b" value="2">
                Submit
              </button>
            </Form>
          );
        }

        assertLocation(testWindow, "/base/path");
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <form
              action="/base/path"
              data-discover="true"
              method="post"
            >
              <p>
                /path
              </p>
              <input
                name="a"
                value="1"
              />
              <button
                name="b"
                type="submit"
                value="2"
              >
                Submit
              </button>
            </form>
          </div>"
        `);

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("action data"));
        assertLocation(testWindow, "/base/path");
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <form
              action="/base/path"
              data-discover="true"
              method="post"
            >
              <p>
                /path
              </p>
              <p>
                action data
              </p>
              <input
                name="a"
                value="1"
              />
              <button
                name="b"
                type="submit"
                value="2"
              >
                Submit
              </button>
            </form>
          </div>"
        `);
      });

      it("preserves search and hash when submitting a root <Form> action with a basename", async () => {
        let indexAction = jest.fn(
          ({ request }: ActionFunctionArgs) => request.url,
        );
        let pathAction = jest.fn(() => "path action");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              children: [
                { index: true, action: indexAction },
                {
                  path: "path",
                  action: pathAction,
                  Component() {
                    return (
                      <Form method="post" action="/?index&x=a%23b#details">
                        <button type="submit">Submit</button>
                      </Form>
                    );
                  },
                },
              ],
            },
          ],
          {
            basename: "/base",
            window: getWindow("/base/path"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/base?index&x=a%23b#details",
        );

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() =>
          expect(router.state.location).toMatchObject({
            pathname: "/base",
            search: "?index&x=a%23b",
            hash: "#details",
          }),
        );
        expect(indexAction).toHaveBeenCalledTimes(1);
        expect(indexAction.mock.calls[0][0].request.url).toBe(
          "http://localhost/base?index&x=a%23b",
        );
        expect(pathAction).not.toHaveBeenCalled();
      });

      it('supports a basename on <Form action="/#details"> submitted without a button', async () => {
        let rootAction = jest.fn(() => "root action");
        let pathAction = jest.fn(() => "path action");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              action: rootAction,
              children: [
                { index: true },
                {
                  path: "path",
                  action: pathAction,
                  Component() {
                    return <Form method="post" action="/#details" />;
                  },
                },
              ],
            },
          ],
          {
            basename: "/base",
            window: getWindow("/base/path"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        fireEvent.submit(container.querySelector("form")!);
        await waitFor(() =>
          expect(router.state.location).toMatchObject({
            pathname: "/base",
            search: "",
            hash: "#details",
          }),
        );
        expect(rootAction).toHaveBeenCalledTimes(1);
        expect(pathAction).not.toHaveBeenCalled();
      });

      it('supports a basename on a submit button with formAction={useFormAction("/?index")}', async () => {
        let indexAction = jest.fn(() => "index action");
        let pathAction = jest.fn(() => "path action");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              children: [
                { index: true, action: indexAction },
                {
                  path: "path",
                  action: pathAction,
                  Component() {
                    let formAction = useFormAction("/?index");
                    return (
                      <Form method="post">
                        <button type="submit" formAction={formAction}>
                          Submit
                        </button>
                      </Form>
                    );
                  },
                },
              ],
            },
          ],
          {
            basename: "/base",
            window: getWindow("/base/path"),
          },
        );
        render(<RouterProvider router={router} />);

        expect(screen.getByText("Submit").getAttribute("formaction")).toBe(
          "/base?index",
        );

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => expect(indexAction).toHaveBeenCalledTimes(1));
        expect(pathAction).not.toHaveBeenCalled();
      });

      it("submits a root fetcher.Form action with a basename without navigating", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              children: [
                {
                  index: true,
                  action: ({ request }) => request.url,
                },
                {
                  path: "path",
                  Component() {
                    let fetcher = useFetcher();
                    return (
                      <fetcher.Form
                        method="post"
                        action="/?index&x=a%23b#details"
                      >
                        <p>{fetcher.data}</p>
                        <button type="submit">Submit</button>
                      </fetcher.Form>
                    );
                  },
                },
              ],
            },
          ],
          { basename: "/base", window: getWindow("/base/path") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        await screen.findByText("http://localhost/base?index&x=a%23b");
        expect(router.state.location).toMatchObject({
          pathname: "/base/path",
          search: "",
          hash: "",
        });
        router.dispose();
      });

      it.each(["?", "#"])(
        "preserves an explicit %s submitter target from an index route",
        async (formAction) => {
          let parentAction = jest.fn(() => "parent");
          let indexAction = jest.fn(() => "index");
          let router = createTestRouter(
            [
              {
                path: "/",
                Component: Outlet,
                action: parentAction,
                children: [
                  {
                    index: true,
                    action: indexAction,
                    element: (
                      <Form method="post">
                        <button type="submit" formAction={formAction}>
                          Submit
                        </button>
                      </Form>
                    ),
                  },
                ],
              },
            ],
            { window: getWindow("/") },
          );
          render(<RouterProvider router={router} />);

          fireEvent.click(screen.getByText("Submit"));
          await waitFor(() => expect(parentAction).toHaveBeenCalledTimes(1));
          expect(indexAction).not.toHaveBeenCalled();
          router.dispose();
        },
      );
    });

    describe("mask", () => {
      it("writes an absolute mask including the basename to the address bar", async () => {
        let testWindow = getWindow("/app/gallery");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                let location = useLocation();
                return (
                  <div>
                    <Link to="/gallery?image=1" mask="/images/1">
                      Open
                    </Link>
                    <pre data-testid="mask">
                      {location.mask ? location.mask.pathname : "none"}
                    </pre>
                    <Outlet />
                  </div>
                );
              },
              children: [
                { path: "gallery", Component: () => <h1>Gallery</h1> },
                { path: "images/:id", Component: () => <h1>Image</h1> },
              ],
            },
          ],
          {
            window: testWindow,
            basename: "/app",
          },
        );
        render(<RouterProvider router={router} />);

        let link = screen.getByText("Open");
        expect(link.getAttribute("href")).toBe(
          name === "<DataHashRouter>" ? "#/app/images/1" : "/app/images/1",
        );

        fireEvent.click(link);
        await waitFor(() => expect(screen.getByText("Gallery")).toBeDefined());
        expect(router.state.location.pathname).toBe("/app/gallery");
        expect(router.state.location.search).toBe("?image=1");
        expect(router.state.location.mask).toEqual({
          pathname: "/app/images/1",
          search: "",
          hash: "",
        });
        expect(screen.getByTestId("mask").textContent).toBe("/images/1");
        assertLocation(testWindow, "/app/images/1");
      });

      it("resolves a relative mask the same way as the Link href", async () => {
        let testWindow = getWindow("/app/gallery/all");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return (
                  <div>
                    <Link to="/gallery/all?image=1" mask="images/1">
                      Open
                    </Link>
                    <Outlet />
                  </div>
                );
              },
              children: [
                { path: "gallery/all", Component: () => <h1>Gallery All</h1> },
                { path: "images/:id", Component: () => <h1>Image</h1> },
              ],
            },
          ],
          {
            window: testWindow,
            basename: "/app",
          },
        );
        render(<RouterProvider router={router} />);

        let link = screen.getByText("Open");
        expect(link.getAttribute("href")).toBe(
          name === "<DataHashRouter>" ? "#/app/images/1" : "/app/images/1",
        );

        fireEvent.click(link);
        await waitFor(() =>
          expect(screen.getByText("Gallery All")).toBeDefined(),
        );
        expect(router.state.location.pathname).toBe("/app/gallery/all");
        expect(router.state.location.search).toBe("?image=1");
        expect(router.state.location.mask).toEqual({
          pathname: "/app/images/1",
          search: "",
          hash: "",
        });
        assertLocation(testWindow, "/app/images/1");
      });

      it("applies basename and relative resolution for useNavigate masks", async () => {
        let testWindow = getWindow("/app/gallery/all");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                let navigate = useNavigate();
                return (
                  <div>
                    <button
                      onClick={() =>
                        navigate("/gallery/all?image=1", {
                          mask: "images/1",
                        })
                      }
                    >
                      Open
                    </button>
                    <Outlet />
                  </div>
                );
              },
              children: [
                { path: "gallery/all", Component: () => <h1>Gallery All</h1> },
                { path: "images/:id", Component: () => <h1>Image</h1> },
              ],
            },
          ],
          {
            window: testWindow,
            basename: "/app",
          },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Open"));
        await waitFor(() =>
          expect(screen.getByText("Gallery All")).toBeDefined(),
        );
        expect(router.state.location.mask).toEqual({
          pathname: "/app/images/1",
          search: "",
          hash: "",
        });
        assertLocation(testWindow, "/app/images/1");
      });

      it("strips the basename from a mask restored by a back/forward navigation", async () => {
        let testWindow = getWindow("/app/gallery");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                let location = useLocation();
                return (
                  <div>
                    <Link to="/gallery?image=1" mask="/images/1">
                      Open
                    </Link>
                    <Link to="/gallery?image=2" mask="?image=2">
                      Next
                    </Link>
                    <pre data-testid="mask">
                      {location.mask ? location.mask.pathname : "none"}
                    </pre>
                    <Outlet />
                  </div>
                );
              },
              children: [
                { path: "gallery", Component: () => <h1>Gallery</h1> },
                { path: "about", Component: () => <h1>About</h1> },
              ],
            },
          ],
          {
            window: testWindow,
            basename: "/app",
          },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Open"));
        await waitFor(() =>
          expect(screen.getByTestId("mask").textContent).toBe("/images/1"),
        );
        await act(() => router.navigate("/about"));
        await waitFor(() => expect(screen.getByText("About")).toBeDefined());
        expect(screen.getByTestId("mask").textContent).toBe("none");

        // POP restores the mask from window.location, which includes the basename
        await act(() => router.navigate(-1));
        await waitFor(() => expect(screen.getByText("Gallery")).toBeDefined());
        expect(router.state.location.mask?.pathname).toBe("/app/images/1");
        expect(screen.getByTestId("mask").textContent).toBe("/images/1");
        expect(screen.getByText("Next").getAttribute("href")).toBe(
          name === "<DataHashRouter>"
            ? "#/app/images/1?image=2"
            : "/app/images/1?image=2",
        );

        fireEvent.click(screen.getByText("Next"));
        await waitFor(() =>
          expect(router.state.location.search).toBe("?image=2"),
        );
        assertLocation(testWindow, "/app/images/1", "?image=2");
      });

      it("resolves from a restored mask outside the basename like the Link href", async () => {
        // A history entry whose mask was written without the basename
        let testWindow = getWindow("/images/1");
        testWindow.history.replaceState(
          {
            usr: null,
            key: "masked",
            idx: 0,
            masked: { pathname: "/app/gallery", search: "", hash: "" },
          },
          "",
          name === "<DataHashRouter>" ? "#/images/1" : "/images/1",
        );
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return (
                  <div>
                    <Link to="/gallery?image=2" mask="?image=2">
                      Next
                    </Link>
                    <Outlet />
                  </div>
                );
              },
              children: [
                { path: "gallery", Component: () => <h1>Gallery</h1> },
              ],
            },
          ],
          {
            window: testWindow,
            basename: "/app",
          },
        );
        render(<RouterProvider router={router} />);

        await waitFor(() => expect(screen.getByText("Gallery")).toBeDefined());
        expect(screen.getByText("Next").getAttribute("href")).toBe(
          name === "<DataHashRouter>"
            ? "#/app/images/1?image=2"
            : "/app/images/1?image=2",
        );

        fireEvent.click(screen.getByText("Next"));
        await waitFor(() =>
          expect(router.state.location.search).toBe("?image=2"),
        );
        assertLocation(testWindow, "/app/images/1", "?image=2");
      });

      it("resolves an empty mask pathname to the root like the Link href", async () => {
        let testWindow = getWindow("/app/gallery");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return (
                  <div>
                    <Link to="/gallery?image=1" mask="/images/1">
                      Open
                    </Link>
                    <Link
                      to="/gallery?page=2"
                      mask={{ pathname: "", search: "?page=2" }}
                    >
                      Page
                    </Link>
                    <Outlet />
                  </div>
                );
              },
              children: [
                { path: "gallery", Component: () => <h1>Gallery</h1> },
              ],
            },
          ],
          {
            window: testWindow,
            basename: "/app",
          },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Open"));
        await waitFor(() =>
          expect(router.state.location.mask?.pathname).toBe("/app/images/1"),
        );
        expect(screen.getByText("Page").getAttribute("href")).toBe(
          name === "<DataHashRouter>" ? "#/app?page=2" : "/app?page=2",
        );

        fireEvent.click(screen.getByText("Page"));
        await waitFor(() =>
          expect(router.state.location.search).toBe("?page=2"),
        );
        assertLocation(testWindow, "/app", "?page=2");
      });

      it.each([
        ["/", "http://localhost/images/:id?size=lg#top", "/images/:id"],
        [
          "/app",
          "http://localhost/app/images/:id?size=lg#top",
          "/app/images/:id",
        ],
        ["/app", "http://localhost/images/:id?size=lg#top", "/app/images/:id"],
      ])(
        "trims a same-origin absolute mask to its path (basename %s, mask %s)",
        async (basename, mask, expectedPathname) => {
          let getMask = (id: number) => mask.replace(":id", String(id));
          let getPath = (id: number) =>
            expectedPathname.replace(":id", String(id));
          let getUrl = (id: number) =>
            (name === "<DataHashRouter>" ? "#" : "") +
            `${getPath(id)}?size=lg#top`;
          let testWindow = getWindow(basename);
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let navigate = useNavigate();
                  return (
                    <div>
                      <Link to="/gallery?image=1" mask={getMask(1)}>
                        Open
                      </Link>
                      <button
                        onClick={() =>
                          navigate("/gallery?image=2", { mask: getMask(2) })
                        }
                      >
                        Navigate
                      </button>
                      <Outlet />
                    </div>
                  );
                },
                children: [
                  { path: "gallery", Component: () => <h1>Gallery</h1> },
                ],
              },
            ],
            { window: testWindow, basename },
          );
          render(<RouterProvider router={router} />);
          let getWindowUrl = () =>
            name === "<DataHashRouter>"
              ? testWindow.location.hash
              : testWindow.location.pathname +
                testWindow.location.search +
                testWindow.location.hash;

          let link = screen.getByText("Open");
          expect(link.getAttribute("href")).toBe(getUrl(1));

          fireEvent.click(link);
          await waitFor(() =>
            expect(router.state.location.search).toBe("?image=1"),
          );
          expect(router.state.location.mask).toEqual({
            pathname: getPath(1),
            search: "?size=lg",
            hash: "#top",
          });
          expect(getWindowUrl()).toBe(getUrl(1));

          fireEvent.click(screen.getByText("Navigate"));
          await waitFor(() =>
            expect(router.state.location.search).toBe("?image=2"),
          );
          expect(getWindowUrl()).toBe(getUrl(2));
        },
      );

      it("doesn't inherit the current mask's search or hash for an object mask", async () => {
        let testWindow = getWindow("/");
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: () => (
                <div>
                  <Link to="/gallery?image=1" mask="/images/1?size=lg#top">
                    Open
                  </Link>
                  <Link to="/gallery?image=2" mask={{ pathname: "/images/2" }}>
                    Next
                  </Link>
                  <Outlet />
                </div>
              ),
              children: [
                { path: "gallery", Component: () => <h1>Gallery</h1> },
              ],
            },
          ],
          { window: testWindow },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Open"));
        await waitFor(() =>
          expect(router.state.location.search).toBe("?image=1"),
        );
        let next = screen.getByText("Next");
        expect(next.getAttribute("href")).toBe(
          name === "<DataHashRouter>" ? "#/images/2" : "/images/2",
        );

        fireEvent.click(next);
        await waitFor(() =>
          expect(router.state.location.search).toBe("?image=2"),
        );
        expect(router.state.location.mask).toEqual({
          pathname: "/images/2",
          search: "",
          hash: "",
        });
        expect(
          name === "<DataHashRouter>"
            ? testWindow.location.hash
            : testWindow.location.pathname +
                testWindow.location.search +
                testWindow.location.hash,
        ).toBe(name === "<DataHashRouter>" ? "#/images/2" : "/images/2");
      });

      it("renders a cross-origin absolute mask as its path", () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: () => (
                <Link to="/gallery?image=1" mask="https://example.com/images/1">
                  Open
                </Link>
              ),
            },
          ],
          { window: getWindow("/app"), basename: "/app" },
        );
        render(<RouterProvider router={router} />);

        expect(screen.getByText("Open").getAttribute("href")).toBe(
          name === "<DataHashRouter>" ? "#/app/images/1" : "/app/images/1",
        );
      });
    });

    describe("call-site revalidation opt-out", () => {
      it("accepts defaultShouldRevalidate on <Link> navigations", async () => {
        let loaderDefer = createDeferred();

        let router = createTestRouter(
          [{ path: "/", loader: () => loaderDefer.promise, Component: Home }],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let location = useLocation();
          let navigation = useNavigation();
          return (
            <div>
              <Link to="/?foo=bar" defaultShouldRevalidate={false}>
                Change Search Params
              </Link>
              <div id="output">
                <p>{location.pathname + location.search}</p>
                <p>{navigation.state}</p>
                <p>{data}</p>
              </div>
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            /
          </p>
          <p>
            idle
          </p>
          <p />
        </div>"
      `);

        fireEvent.click(screen.getByText("Change Search Params"));
        await waitFor(() => screen.getByText("idle"));
        loaderDefer.resolve("SHOULD NOT SEE ME");
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            /?foo=bar
          </p>
          <p>
            idle
          </p>
          <p />
        </div>"
      `);
      });

      it("accepts defaultShouldRevalidate on setSearchParams navigations", async () => {
        let loaderDefer = createDeferred();

        let router = createTestRouter(
          [{ path: "/", loader: () => loaderDefer.promise, Component: Home }],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let location = useLocation();
          let navigation = useNavigation();
          let [, setSearchParams] = useSearchParams();
          return (
            <div>
              <button
                onClick={() =>
                  setSearchParams(new URLSearchParams([["foo", "bar"]]), {
                    defaultShouldRevalidate: false,
                  })
                }
              >
                Change Search Params
              </button>
              <div id="output">
                <p>{location.pathname + location.search}</p>
                <p>{navigation.state}</p>
                <p>{data}</p>
              </div>
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            /
          </p>
          <p>
            idle
          </p>
          <p />
        </div>"
      `);

        fireEvent.click(screen.getByText("Change Search Params"));
        await waitFor(() => screen.getByText("idle"));
        loaderDefer.resolve("SHOULD NOT SEE ME");
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            /?foo=bar
          </p>
          <p>
            idle
          </p>
          <p />
        </div>"
      `);
      });

      it("accepts defaultShouldRevalidate on <Form method=post> navigations", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              loader: () => loaderDefer.promise,
              action: () => actionDefer.promise,
              Component: Home,
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let actionData = useActionData() as string | undefined;
          let navigation = useNavigation();
          return (
            <div>
              <Form method="post" defaultShouldRevalidate={false}>
                <input name="test" value="value" />
                <button type="submit">Submit Form</button>
              </Form>
              <div id="output">
                <p>{navigation.state}</p>
                <p>{data}</p>
                <p>{actionData}</p>
              </div>
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            idle
          </p>
          <p />
          <p />
        </div>"
      `);

        fireEvent.click(screen.getByText("Submit Form"));
        await waitFor(() => screen.getByText("submitting"));
        actionDefer.resolve("Action Data");
        await waitFor(() => screen.getByText("idle"));
        loaderDefer.resolve("SHOULD NOT SEE ME");
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            idle
          </p>
          <p />
          <p>
            Action Data
          </p>
        </div>"
      `);
      });

      it("accepts defaultShouldRevalidate on fetcher.submit", async () => {
        let loaderDefer = createDeferred();
        let actionDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              loader: () => loaderDefer.promise,
              action: () => actionDefer.promise,
              Component: Home,
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Home() {
          let data = useLoaderData() as string;
          let fetcher = useFetcher<string>();
          return (
            <div>
              <button
                onClick={() =>
                  fetcher.submit(
                    {},
                    {
                      method: "post",
                      action: "/",
                      defaultShouldRevalidate: false,
                    },
                  )
                }
              >
                Submit Fetcher
              </button>
              <div id="output">
                <p>{`${fetcher.state}:${fetcher.data}`}</p>
                <p>{data}</p>
              </div>
            </div>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            idle:undefined
          </p>
          <p />
        </div>"
      `);

        fireEvent.click(screen.getByText("Submit Fetcher"));
        await waitFor(() => screen.getByText("submitting:undefined"));
        actionDefer.resolve("Action Data");
        await waitFor(() => screen.getByText("idle:Action Data"));
        loaderDefer.resolve("SHOULD NOT SEE ME");
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
        "<div
          id="output"
        >
          <p>
            idle:Action Data
          </p>
          <p />
        </div>"
      `);
      });
    });

    describe("<Form action>", () => {
      function NoActionComponent() {
        return (
          <Form method="post">
            <input name="b" value="2" />
            <button type="submit">Submit Form</button>
          </Form>
        );
      }

      function ActionDotComponent() {
        return (
          <Form method="post" action=".">
            <input name="b" value="2" />
            <button type="submit">Submit Form</button>
          </Form>
        );
      }

      function ActionEmptyComponent() {
        return (
          <Form method="post" action="">
            <input name="b" value="2" />
            <button type="submit">Submit Form</button>
          </Form>
        );
      }

      describe("static routes", () => {
        it("includes search params when no action is specified", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [{ path: "bar", Component: NoActionComponent }],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?a=1",
          );
        });

        it("does not include search params when action='.'", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [{ path: "bar", Component: ActionDotComponent }],
                  },
                ],
              },
            ],
            { window: getWindow("/foo/bar?a=1#hash") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });

        it("does not include search params when action=''", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        Component: ActionEmptyComponent,
                      },
                    ],
                  },
                ],
              },
            ],
            { window: getWindow("/foo/bar?a=1#hash") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });
      });

      describe("layout routes", () => {
        it("includes search params when no action is specified", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        Component: NoActionComponent,
                        children: [
                          { index: true, Component: () => <h1>Index</h1> },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?a=1",
          );
        });

        it("does not include search params when action='.'", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        Component: ActionDotComponent,
                        children: [
                          { index: true, Component: () => <h1>Index</h1> },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });

        it("does not include search params when action=''", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        Component: ActionEmptyComponent,
                        children: [
                          { index: true, Component: () => <h1>Index</h1> },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });

        it("does not include dynamic parameters from a parent layout route", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    Component: ActionEmptyComponent,
                    children: [
                      { path: ":param", Component: () => <h1>Param</h1> },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo",
          );
        });

        it("does not include splat parameters from a parent layout route", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    Component: ActionEmptyComponent,
                    children: [{ path: "*", Component: () => <h1>Splat</h1> }],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar/baz/qux"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo",
          );
        });

        it("does not include the index parameter if we've submitted to a child index route", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        Component: NoActionComponent,
                        children: [
                          { index: true, Component: () => <h1>Index</h1> },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?index&a=1"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?a=1",
          );
        });
      });

      describe("index routes", () => {
        it("includes search params when no action is specified", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        children: [
                          {
                            index: true,
                            Component: NoActionComponent,
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?index&a=1",
          );
        });

        it("does not include search params action='.'", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        children: [
                          {
                            index: true,
                            Component: ActionDotComponent,
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?index",
          );
        });

        it("does not include search params action=''", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: "bar",
                        children: [
                          {
                            index: true,
                            Component: ActionEmptyComponent,
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?index",
          );
        });

        // eslint-disable-next-line jest/expect-expect
        it("does not repeatedly add ?index params on submissions", async () => {
          let testWindow = getWindow("/form");
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "form",
                    children: [
                      {
                        index: true,
                        action: () => ({}),
                        Component() {
                          return (
                            <Form method="post">
                              <button type="submit" name="name" value="value">
                                Submit
                              </button>
                            </Form>
                          );
                        },
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: testWindow,
            },
          );
          render(<RouterProvider router={router} />);

          assertLocation(testWindow, "/form", "");

          fireEvent.click(screen.getByText("Submit"));
          await new Promise((r) => setTimeout(r, 0));
          assertLocation(testWindow, "/form", "?index");

          fireEvent.click(screen.getByText("Submit"));
          await new Promise((r) => setTimeout(r, 0));
          assertLocation(testWindow, "/form", "?index");
        });

        it("handles index routes with a path", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        index: true,
                        path: "bar",
                        Component: NoActionComponent,
                      },
                    ],
                  },
                ],
              },
            ],
            { window: getWindow("/foo/bar?a=1#hash") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?index&a=1",
          );
        });

        // eslint-disable-next-line jest/expect-expect
        it('does not put ?index param in final URL for <Form method="get"', async () => {
          let testWindow = getWindow("/form");
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "form",
                    children: [
                      {
                        index: true,
                        Component() {
                          return (
                            <Form>
                              <button type="submit" name="name" value="value">
                                Submit
                              </button>
                            </Form>
                          );
                        },
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: testWindow,
            },
          );
          render(<RouterProvider router={router} />);

          assertLocation(testWindow, "/form", "");

          fireEvent.click(screen.getByText("Submit"));
          await new Promise((r) => setTimeout(r, 0));
          assertLocation(testWindow, "/form", "?name=value");
        });
      });

      describe("dynamic routes", () => {
        it("includes search params when no action is specified", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: ":param",
                        Component: NoActionComponent,
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?a=1",
          );
        });

        it("does not include search params action='.'", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: ":param",
                        Component: ActionDotComponent,
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });

        it("does not include search params when action=''", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [
                      {
                        path: ":param",
                        Component: ActionEmptyComponent,
                      },
                    ],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });

        it("preserves encoded hash (%23) in form action and submission for param routes", async () => {
          let actionPathname: string | null = null;
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: ":slug",
                    action: ({ request }) => {
                      actionPathname = new URL(request.url).pathname;
                      return "slug action";
                    },
                    Component: () => {
                      let actionData = useActionData();
                      return (
                        <>
                          <Form method="post">
                            <button type="submit">Submit</button>
                          </Form>
                          {actionData && <p>{String(actionData)}</p>}
                        </>
                      );
                    },
                  },
                ],
              },
            ],
            { window: getWindow("/%23routeWithHashTag") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/%23routeWithHashTag",
          );

          fireEvent.click(screen.getByText("Submit"));
          await waitFor(() => screen.getByText("slug action"));

          expect(actionPathname).toBe("/%23routeWithHashTag");
        });
      });

      describe("splat routes", () => {
        it("includes search params when no action is specified", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [{ path: "*", Component: NoActionComponent }],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar?a=1",
          );
        });

        it("does not include search params when action='.'", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [{ path: "*", Component: ActionDotComponent }],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });

        it("does not include search params when action=''", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                children: [
                  {
                    path: "foo",
                    children: [{ path: "*", Component: ActionEmptyComponent }],
                  },
                ],
              },
            ],
            {
              window: getWindow("/foo/bar?a=1#hash"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("form")?.getAttribute("action")).toBe(
            "/foo/bar",
          );
        });
      });

      describe("submitting to self from parent/index when ?index param exists", () => {
        it("useSubmit", async () => {
          let router = createTestRouter(
            [
              {
                id: "parent",
                path: "/parent",
                Component: Parent,
                action: ({ request }) => "PARENT ACTION: " + request.url,
                children: [
                  {
                    id: "index",
                    index: true,
                    Component: Index,
                    action: ({ request }) => "INDEX ACTION: " + request.url,
                  },
                ],
              },
            ],
            {
              window: getWindow("/parent?index&index=keep"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Parent() {
            let actionData = useActionData();
            let submit = useSubmit();
            return (
              <>
                <p id="parent">{actionData}</p>
                <button onClick={() => submit({}, { method: "post" })}>
                  Submit from parent
                </button>
                <Outlet />
              </>
            );
          }

          function Index() {
            let actionData = useActionData();
            let submit = useSubmit();
            return (
              <>
                <p id="index">{actionData}</p>
                <button onClick={() => submit({}, { method: "post" })}>
                  Submit from index
                </button>
              </>
            );
          }

          fireEvent.click(screen.getByText("Submit from parent"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("PARENT ACTION")));
          expect(getHtml(container.querySelector("#parent")!)).toContain(
            "PARENT ACTION: http://localhost/parent?index=keep",
          );

          fireEvent.click(screen.getByText("Submit from index"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("INDEX ACTION")));
          expect(getHtml(container.querySelector("#index")!)).toContain(
            "INDEX ACTION: http://localhost/parent?index&index=keep",
          );
        });

        it("Form", async () => {
          let router = createTestRouter(
            [
              {
                id: "parent",
                path: "/parent",
                Component: Parent,
                action: ({ request }) => "PARENT ACTION: " + request.url,
                children: [
                  {
                    id: "index",
                    index: true,
                    Component: Index,
                    action: ({ request }) => "INDEX ACTION: " + request.url,
                  },
                ],
              },
            ],
            {
              window: getWindow("/parent?index&index=keep"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Parent() {
            let actionData = useActionData();
            return (
              <>
                <p id="parent">{actionData}</p>
                <Form method="post" id="parent-form">
                  <button type="submit">Submit from parent</button>
                </Form>
                <Outlet />
              </>
            );
          }

          function Index() {
            let actionData = useActionData();
            return (
              <>
                <p id="index">{actionData}</p>
                <Form method="post" id="index-form">
                  <button type="submit">Submit from index</button>
                </Form>
              </>
            );
          }

          expect(
            container.querySelector("#parent-form")?.getAttribute("action"),
          ).toBe("/parent?index=keep");
          expect(
            container.querySelector("#index-form")?.getAttribute("action"),
          ).toBe("/parent?index&index=keep");

          fireEvent.click(screen.getByText("Submit from parent"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("PARENT ACTION")));
          expect(getHtml(container.querySelector("#parent")!)).toContain(
            "PARENT ACTION: http://localhost/parent?index=keep",
          );

          fireEvent.click(screen.getByText("Submit from index"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("INDEX ACTION")));
          expect(getHtml(container.querySelector("#index")!)).toContain(
            "INDEX ACTION: http://localhost/parent?index&index=keep",
          );
        });

        it("fetcher.submit", async () => {
          let router = createTestRouter(
            [
              {
                id: "parent",
                path: "/parent",
                Component: Parent,
                action: ({ request }) => "PARENT ACTION: " + request.url,
                children: [
                  {
                    id: "index",
                    index: true,
                    Component: Index,
                    action: ({ request }) => "INDEX ACTION: " + request.url,
                  },
                ],
              },
            ],
            {
              window: getWindow("/parent?index&index=keep"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Parent() {
            let fetcher = useFetcher();

            return (
              <>
                <p id="parent">{fetcher.data}</p>
                <button onClick={() => fetcher.submit({}, { method: "post" })}>
                  Submit from parent
                </button>
                <Outlet />
              </>
            );
          }

          function Index() {
            let fetcher = useFetcher();

            return (
              <>
                <p id="index">{fetcher.data}</p>
                <button onClick={() => fetcher.submit({}, { method: "post" })}>
                  Submit from index
                </button>
              </>
            );
          }

          fireEvent.click(screen.getByText("Submit from parent"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("PARENT ACTION")));
          expect(getHtml(container.querySelector("#parent")!)).toContain(
            "PARENT ACTION: http://localhost/parent?index=keep",
          );

          fireEvent.click(screen.getByText("Submit from index"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("INDEX ACTION")));
          expect(getHtml(container.querySelector("#index")!)).toContain(
            "INDEX ACTION: http://localhost/parent?index&index=keep",
          );
        });

        it("fetcher.Form", async () => {
          let router = createTestRouter(
            [
              {
                id: "parent",
                path: "/parent",
                Component: Parent,
                action: ({ request }) => "PARENT ACTION: " + request.url,
                children: [
                  {
                    id: "index",
                    index: true,
                    Component: Index,
                    action: ({ request }) => "INDEX ACTION: " + request.url,
                  },
                ],
              },
            ],
            {
              window: getWindow("/parent?index&index=keep"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Parent() {
            let fetcher = useFetcher();

            return (
              <>
                <p id="parent">{fetcher.data}</p>
                <fetcher.Form method="post" id="parent-form">
                  <button type="submit">Submit from parent</button>
                </fetcher.Form>
                <Outlet />
              </>
            );
          }

          function Index() {
            let fetcher = useFetcher();

            return (
              <>
                <p id="index">{fetcher.data}</p>
                <fetcher.Form method="post" id="index-form">
                  <button type="submit">Submit from index</button>
                </fetcher.Form>
              </>
            );
          }

          expect(
            container.querySelector("#parent-form")?.getAttribute("action"),
          ).toBe("/parent?index=keep");
          expect(
            container.querySelector("#index-form")?.getAttribute("action"),
          ).toBe("/parent?index&index=keep");

          fireEvent.click(screen.getByText("Submit from parent"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("PARENT ACTION")));
          expect(getHtml(container.querySelector("#parent")!)).toContain(
            "PARENT ACTION: http://localhost/parent?index=keep",
          );

          fireEvent.click(screen.getByText("Submit from index"));
          await tick();
          await waitFor(() => screen.getByText(new RegExp("INDEX ACTION")));
          expect(getHtml(container.querySelector("#index")!)).toContain(
            "INDEX ACTION: http://localhost/parent?index&index=keep",
          );
        });
      });

      it("allows user to specify search params and hash", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              children: [
                {
                  path: "foo",
                  children: [
                    {
                      path: "bar",
                      Component: () => <Form action=".?a=1#newhash" />,
                    },
                  ],
                },
              ],
            },
          ],
          { window: getWindow("/foo/bar?a=1#hash") },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/foo/bar?a=1#newhash",
        );
      });
    });

    describe('<Form action relative="path">', () => {
      it("navigates relative to the URL for static routes", async () => {
        let router = createTestRouter(
          [
            {
              path: "inbox",
              children: [
                { path: "messages" },
                {
                  path: "messages/edit",
                  Component: () => <Form action=".." relative="path" />,
                },
              ],
            },
          ],
          {
            window: getWindow("/inbox/messages/edit"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/inbox/messages",
        );
      });

      it("navigates relative to the URL for dynamic routes", async () => {
        let router = createTestRouter(
          [
            {
              path: "inbox",
              children: [
                { path: "messages" },
                {
                  path: "messages/:id",
                  Component: () => <Form action=".." relative="path" />,
                },
              ],
            },
          ],
          {
            window: getWindow("/inbox/messages/1"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/inbox/messages",
        );
      });

      it("navigates relative to the URL for layout routes", async () => {
        let router = createTestRouter(
          [
            {
              path: "inbox",
              children: [
                { path: "messages" },
                {
                  path: "messages/:id",
                  Component() {
                    return (
                      <>
                        <Form action=".." relative="path" />
                        <Outlet />
                      </>
                    );
                  },
                  children: [{ index: true, Component: () => <h1>Form</h1> }],
                },
              ],
            },
          ],
          {
            window: getWindow("/inbox/messages/1"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/inbox/messages",
        );
      });

      it("navigates relative to the URL for index routes", async () => {
        let router = createTestRouter(
          [
            {
              path: "inbox",
              children: [
                { path: "messages" },
                {
                  path: "messages/:id",
                  children: [
                    {
                      index: true,
                      Component: () => <Form action=".." relative="path" />,
                    },
                  ],
                },
              ],
            },
          ],
          {
            window: getWindow("/inbox/messages/1"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/inbox/messages",
        );
      });

      it("navigates relative to the URL for splat routes", async () => {
        let router = createTestRouter(
          [
            {
              path: "inbox/messages/*",
              Component: () => <Form action=".." relative="path" />,
            },
          ],
          {
            window: getWindow("/inbox/messages/1/2/3"),
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(container.querySelector("form")?.getAttribute("action")).toBe(
          "/inbox/messages/1/2",
        );
      });
    });

    describe('submit() with relative="path"', () => {
      it("submits relative to the URL for navigations", async () => {
        let router = createTestRouter(
          [
            {
              path: "inbox",
              action: () => "INDEX",
              children: [
                {
                  path: "messages",
                  action: () => "MESSAGES",
                  Component() {
                    let actionData = useActionData();
                    return <p>{actionData}</p>;
                  },
                },
                {
                  path: "messages/:id",
                  Component() {
                    let submit = useSubmit();
                    return (
                      <button
                        onClick={() =>
                          submit(
                            { a: "1" },
                            { method: "post", action: "..", relative: "path" },
                          )
                        }
                      >
                        Submit
                      </button>
                    );
                  },
                },
              ],
            },
          ],
          { window: getWindow("/inbox/messages/1") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("MESSAGES"));
        expect(router.state.location.pathname).toBe("/inbox/messages");
      });

      it("submits relative to the URL for fetchers", async () => {
        let router = createTestRouter(
          [
            {
              path: "inbox",
              action: () => "INDEX",
              children: [
                {
                  path: "messages",
                  action: () => "MESSAGES",
                },
                {
                  path: "messages/:id",
                  Component() {
                    let fetcher = useFetcher();
                    return (
                      <>
                        <button
                          onClick={() =>
                            fetcher.submit(
                              { a: "1" },
                              {
                                method: "post",
                                action: "..",
                                relative: "path",
                              },
                            )
                          }
                        >
                          Submit
                        </button>
                        {fetcher.data ? <p>{fetcher.data}</p> : null}
                      </>
                    );
                  },
                },
              ],
            },
          ],
          { window: getWindow("/inbox/messages/1") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        await waitFor(() => screen.getByText("MESSAGES"));
      });
    });

    describe("useSubmit/Form FormData", () => {
      it("gathers form data on <Form> submissions", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          return (
            <Form method="post">
              <input name="a" defaultValue="1" />
              <input name="b" defaultValue="2" />
              <button type="submit">Submit</button>
            </Form>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.get("b")).toBe("2");
      });

      it("gathers form data on submit(form) submissions", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          let submit = useSubmit();
          let formRef = React.useRef(null);
          return (
            <>
              <Form method="post" ref={formRef}>
                <input name="a" defaultValue="1" />
                <input name="b" defaultValue="2" />
              </Form>
              <button onClick={() => submit(formRef.current)}>Submit</button>
            </>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.get("b")).toBe("2");
      });

      it("gathers form data on submit(button) submissions", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          let submit = useSubmit();
          return (
            <>
              <Form method="post">
                <input name="a" defaultValue="1" />
                <input name="b" defaultValue="2" />
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    submit(e.currentTarget);
                  }}
                >
                  Submit
                </button>
              </Form>
            </>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.get("b")).toBe("2");
      });

      it("gathers form data on submit(input[type=submit]) submissions", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          let submit = useSubmit();
          return (
            <>
              <Form method="post">
                <input name="a" defaultValue="1" />
                <input name="b" defaultValue="2" />
                <input
                  type="submit"
                  value="Submit"
                  onClick={(e) => {
                    e.preventDefault();
                    submit(e.currentTarget);
                  }}
                />
              </Form>
            </>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.get("b")).toBe("2");
      });

      it("gathers form data on submit(FormData) submissions", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          let submit = useSubmit();
          let formData = new FormData();
          formData.set("a", "1");
          formData.set("b", "2");
          return (
            <button onClick={() => submit(formData, { method: "post" })}>
              Submit
            </button>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.get("b")).toBe("2");
      });

      it("serializes formData on submit(object) submissions", async () => {
        let actionSpy = jest.fn();
        let body = { a: "1", b: "2" };
        let navigation: Navigation | undefined;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let submit = useSubmit();
                let n = useNavigation();
                if (n.state === "submitting") {
                  navigation = n;
                }
                return (
                  <button onClick={() => submit(body, { method: "post" })}>
                    Submit
                  </button>
                );
              },
            },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        expect(navigation?.formData?.get("a")).toBe("1");
        expect(navigation?.formData?.get("b")).toBe("2");
        expect(navigation?.text).toBeUndefined();
        expect(navigation?.json).toBeUndefined();
        let { request } = actionSpy.mock.calls[0][0];
        expect(request.headers.get("Content-Type")).toMatchInlineSnapshot(
          `"application/x-www-form-urlencoded;charset=UTF-8"`,
        );
        let actionFormData = await request.formData();
        expect(actionFormData.get("a")).toBe("1");
        expect(actionFormData.get("b")).toBe("2");
      });

      it("serializes formData on submit(object)/encType:application/x-www-form-urlencoded submissions", async () => {
        let actionSpy = jest.fn();
        let body = { a: "1", b: "2" };
        let navigation: Navigation | undefined;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let submit = useSubmit();
                let n = useNavigation();
                if (n.state === "submitting") {
                  navigation = n;
                }
                return (
                  <button
                    onClick={() =>
                      submit(body, {
                        method: "post",
                        encType: "application/x-www-form-urlencoded",
                      })
                    }
                  >
                    Submit
                  </button>
                );
              },
            },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        expect(navigation?.formData?.get("a")).toBe("1");
        expect(navigation?.formData?.get("b")).toBe("2");
        expect(navigation?.text).toBeUndefined();
        expect(navigation?.json).toBeUndefined();
        let { request } = actionSpy.mock.calls[0][0];
        expect(request.headers.get("Content-Type")).toMatchInlineSnapshot(
          `"application/x-www-form-urlencoded;charset=UTF-8"`,
        );
        let actionFormData = await request.formData();
        expect(actionFormData.get("a")).toBe("1");
        expect(actionFormData.get("b")).toBe("2");
      });

      it("serializes JSON on submit(object)/encType:application/json submissions", async () => {
        let actionSpy = jest.fn();
        let body = { a: "1", b: "2" };
        let navigation: Navigation | undefined;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let submit = useSubmit();
                let n = useNavigation();
                if (n.state === "submitting") {
                  navigation = n;
                }
                return (
                  <button
                    onClick={() =>
                      submit(body, {
                        method: "post",
                        encType: "application/json",
                      })
                    }
                  >
                    Submit
                  </button>
                );
              },
            },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        expect(navigation?.json).toBe(body);
        expect(navigation?.text).toBeUndefined();
        expect(navigation?.formData).toBeUndefined();
        let { request } = actionSpy.mock.calls[0][0];
        expect(request.headers.get("Content-Type")).toBe("application/json");
        expect(await request.json()).toEqual({ a: "1", b: "2" });
      });

      it("serializes text on submit(object)/encType:text/plain submissions", async () => {
        let actionSpy = jest.fn();
        let body = "look ma, no formData!";
        let navigation: Navigation | undefined;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let submit = useSubmit();
                let n = useNavigation();
                if (n.state === "submitting") {
                  navigation = n;
                }
                return (
                  <button
                    onClick={() =>
                      submit(body, {
                        method: "post",
                        encType: "text/plain",
                      })
                    }
                  >
                    Submit
                  </button>
                );
              },
            },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        fireEvent.click(screen.getByText("Submit"));
        expect(navigation?.text).toBe(body);
        expect(navigation?.formData).toBeUndefined();
        expect(navigation?.json).toBeUndefined();
        let { request } = actionSpy.mock.calls[0][0];
        expect(request.headers.get("Content-Type")).toBe(
          "text/plain;charset=UTF-8",
        );
        expect(await request.text()).toEqual(body);
      });

      it('serializes into text on <Form encType="text/plain" submissions', async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          return (
            <Form method="post" encType="text/plain">
              <input name="a" defaultValue="1" />
              <input name="b" defaultValue="2" />
              <button type="submit">Submit</button>
            </Form>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        expect(await actionSpy.mock.calls[0][0].request.text())
          .toMatchInlineSnapshot(`
            "a=1
            b=2
            "
          `);
      });

      it.each([
        ["Multipart/Form-Data", "multipart/form-data", false],
        ["Text/Plain", "text/plain", false],
        [
          "APPLICATION/X-WWW-FORM-URLENCODED",
          "application/x-www-form-urlencoded",
          false,
        ],
        [undefined, "application/x-www-form-urlencoded", false],
        ["Application/JSON", "application/x-www-form-urlencoded", true],
      ])(
        "reads <Form encType=%s> encoding attributes",
        async (encType, expectedEncType, warns) => {
          let actionSpy = jest.fn();
          let router = createTestRouter(
            [{ path: "/", action: actionSpy, Component: FormPage }],
            { window: getWindow("/") },
          );
          render(<RouterProvider router={router} />);

          function FormPage() {
            return (
              <Form method="post">
                <input name="a" defaultValue="1" />
                <button type="submit">Submit</button>
              </Form>
            );
          }

          // Submitting without a submitter exercises the form-element path.
          let form = screen.getByText("Submit").closest("form")!;
          if (encType !== undefined) {
            form.setAttribute("enctype", encType);
          }
          fireEvent.submit(form);
          await waitFor(() => expect(actionSpy).toHaveBeenCalled());
          let { request } = actionSpy.mock.calls[0][0];
          expect(request.headers.get("Content-Type")).toMatch(
            new RegExp(`^${expectedEncType};`),
          );
          let body =
            expectedEncType === "text/plain"
              ? await request.text()
              : Object.fromEntries(await request.formData());
          let expectedBody =
            expectedEncType === "text/plain" ? "a=1\n" : { a: "1" };
          expect(body).toEqual(expectedBody);
          expect(consoleWarn).toHaveBeenCalledTimes(warns ? 1 : 0);
        },
      );

      it.each([
        ["Text/Plain", "text/plain", false],
        ["MULTIPART/FORM-DATA", "multipart/form-data", false],
        [
          "Application/X-Www-Form-Urlencoded",
          "application/x-www-form-urlencoded",
          false,
        ],
        [undefined, "multipart/form-data", false],
        ["Application/JSON", "multipart/form-data", true],
      ])(
        "reads submitter formEncType=%s encoding attributes",
        async (formEncType, expectedEncType, warns) => {
          let actionSpy = jest.fn();
          let router = createTestRouter(
            [{ path: "/", action: actionSpy, Component: FormPage }],
            { window: getWindow("/") },
          );
          render(<RouterProvider router={router} />);

          function FormPage() {
            return (
              <Form method="post" encType="multipart/form-data">
                <input name="a" defaultValue="1" />
                <button
                  type="submit"
                  name="b"
                  value="2"
                  formEncType={formEncType}
                >
                  Submit
                </button>
              </Form>
            );
          }

          let submitter = screen.getByText("Submit");
          submitter
            .closest("form")!
            .setAttribute("enctype", "Multipart/Form-Data");
          fireEvent.click(submitter);
          await waitFor(() => expect(actionSpy).toHaveBeenCalled());
          let { request } = actionSpy.mock.calls[0][0];
          expect(request.headers.get("Content-Type")).toMatch(
            new RegExp(`^${expectedEncType};`),
          );
          let body =
            expectedEncType === "text/plain"
              ? await request.text()
              : Object.fromEntries(await request.formData());
          let expectedBody =
            expectedEncType === "text/plain"
              ? "a=1\nb=2\n"
              : { a: "1", b: "2" };
          expect(body).toEqual(expectedBody);
          expect(consoleWarn).toHaveBeenCalledTimes(warns ? 1 : 0);
        },
      );

      it("includes submit button name/value on form submission", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          return (
            <Form method="post">
              <input name="a" defaultValue="1" />
              <input name="b" defaultValue="2" />
              <button name="c" value="3" type="submit">
                Submit
              </button>
            </Form>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.get("b")).toBe("2");
        expect(formData.get("c")).toBe("3");
      });

      it("includes submit button name/value on button submission", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          let submit = useSubmit();
          return (
            <Form method="post">
              <input name="a" defaultValue="1" />
              <input name="b" defaultValue="2" />
              <button
                name="c"
                value="3"
                onClick={(e) => {
                  e.preventDefault();
                  submit(e.currentTarget);
                }}
              >
                Submit
              </button>
            </Form>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.get("b")).toBe("2");
        expect(formData.get("c")).toBe("3");
      });

      it("appends button name/value and doesn't overwrite inputs with same name (form)", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          return (
            <Form method="post">
              <input name="a" defaultValue="1" />
              <input name="b" defaultValue="2" />
              <button name="b" value="3" type="submit">
                Submit
              </button>
            </Form>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.getAll("b")).toEqual(["2", "3"]);
      });

      it("appends button name/value and doesn't overwrite inputs with same name (button)", async () => {
        let actionSpy = jest.fn();
        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          let submit = useSubmit();
          return (
            <Form method="post">
              <input name="a" defaultValue="1" />
              <input name="b" defaultValue="2" />
              <button
                name="b"
                value="3"
                onClick={(e) => {
                  e.preventDefault();
                  submit(e.currentTarget);
                }}
              >
                Submit
              </button>
            </Form>
          );
        }

        fireEvent.click(screen.getByText("Submit"));
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("a")).toBe("1");
        expect(formData.getAll("b")).toEqual(["2", "3"]);
      });

      it("includes the correct submitter value(s) in tree order", async () => {
        let actionSpy = jest.fn();
        actionSpy.mockReturnValue({});
        async function getPayload() {
          let formData =
            await actionSpy.mock.calls[
              actionSpy.mock.calls.length - 1
            ][0].request.formData();
          return new URLSearchParams(formData.entries()).toString();
        }

        let router = createTestRouter(
          [{ path: "/", action: actionSpy, Component: FormPage }],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);

        function FormPage() {
          return (
            <>
              <button name="tasks" value="outside" form="myform">
                Outside
              </button>
              <Form id="myform" method="post">
                <input type="text" name="tasks" defaultValue="first" />
                <input type="text" name="tasks" defaultValue="second" />

                <button name="tasks" value="">
                  Add Task
                </button>
                <button value="">No Name</button>
                <input type="image" name="tasks" alt="Add Task" />
                <input type="image" alt="No Name" />

                <input type="text" name="tasks" defaultValue="last" />
              </Form>
            </>
          );
        }

        fireEvent.click(screen.getByText("Add Task"));
        expect(await getPayload()).toEqual(
          "tasks=first&tasks=second&tasks=&tasks=last",
        );

        fireEvent.click(screen.getByText("No Name"));
        expect(await getPayload()).toEqual(
          "tasks=first&tasks=second&tasks=last",
        );

        fireEvent.click(screen.getByAltText("Add Task"), {
          clientX: 1,
          clientY: 2,
        });
        expect(await getPayload()).toMatch(
          "tasks=first&tasks=second&tasks.x=1&tasks.y=2&tasks=last",
        );

        fireEvent.click(screen.getByAltText("No Name"), {
          clientX: 1,
          clientY: 2,
        });
        expect(await getPayload()).toMatch(
          "tasks=first&tasks=second&x=1&y=2&tasks=last",
        );

        fireEvent.click(screen.getByText("Outside"));
        expect(await getPayload()).toEqual(
          "tasks=outside&tasks=first&tasks=second&tasks=last",
        );
      });
    });

    describe("useFetcher(s)", () => {
      it("handles fetcher.load and fetcher.submit", async () => {
        let count = 0;
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              action: async ({ request }) => {
                let formData = await request.formData();
                count = count + parseInt(String(formData.get("increment")), 10);
                return { count };
              },
              loader: async ({ request }) => {
                // Need to add a domain on here in node unit testing so it's a
                // valid URL. When running in the browser the domain is
                // automatically added in new Request()
                let increment =
                  new URL(`https://remix.test${request.url}`).searchParams.get(
                    "increment",
                  ) || "1";
                count = count + parseInt(increment, 10);
                return { count };
              },
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          let fd = new FormData();
          fd.append("increment", "10");
          return (
            <>
              <p id="output">
                {fetcher.state}
                {fetcher.data ? JSON.stringify(fetcher.data) : null}
              </p>
              <button onClick={() => fetcher.load("/")}>load 1</button>
              <button onClick={() => fetcher.load("/?increment=5")}>
                load 5
              </button>
              <button onClick={() => fetcher.submit(fd, { method: "post" })}>
                submit 10
              </button>
            </>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
            </p>"
          `);

        fireEvent.click(screen.getByText("load 1"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              loading
            </p>"
          `);

        await waitFor(() => screen.getByText(/idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
              {"count":1}
            </p>"
          `);

        fireEvent.click(screen.getByText("load 5"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              loading
              {"count":1}
            </p>"
          `);

        await waitFor(() => screen.getByText(/idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
              {"count":6}
            </p>"
          `);

        fireEvent.click(screen.getByText("submit 10"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              submitting
              {"count":6}
            </p>"
          `);

        await waitFor(() => screen.getByText(/idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
              {"count":16}
            </p>"
          `);
      });

      it("handles fetcher ?index params", async () => {
        let router = createTestRouter(
          [
            {
              id: "parent",
              path: "/parent",
              Component: Outlet,
              action: () => "PARENT ACTION",
              loader: () => "PARENT LOADER",
              children: [
                {
                  id: "index",
                  index: true,
                  Component: Index,
                  action: () => "INDEX ACTION",
                  loader: () => "INDEX LOADER",
                },
              ],
            },
          ],
          {
            window: getWindow("/parent"),
            hydrationData: { loaderData: { parent: null, index: null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Index() {
          let fetcher = useFetcher();

          return (
            <>
              <p id="output">{fetcher.data}</p>
              <button onClick={() => fetcher.load("/parent")}>
                Load parent
              </button>
              <button onClick={() => fetcher.load("/parent?index")}>
                Load index
              </button>
              <button onClick={() => fetcher.submit({})}>Submit empty</button>
              <button
                onClick={() =>
                  fetcher.submit({}, { method: "get", action: "/parent" })
                }
              >
                Submit parent get
              </button>
              <button
                onClick={() =>
                  fetcher.submit({}, { method: "get", action: "/parent?index" })
                }
              >
                Submit index get
              </button>
              <button
                onClick={() =>
                  fetcher.submit({}, { method: "post", action: "/parent" })
                }
              >
                Submit parent post
              </button>
              <button
                onClick={() =>
                  fetcher.submit(
                    {},
                    { method: "post", action: "/parent?index" },
                  )
                }
              >
                Submit index post
              </button>
            </>
          );
        }

        async function clickAndAssert(btnText: string, expectedOutput: string) {
          fireEvent.click(screen.getByText(btnText));
          await new Promise((r) => setTimeout(r, 1));
          await waitFor(() => screen.getByText(new RegExp(expectedOutput)));
          expect(getHtml(container.querySelector("#output")!)).toContain(
            expectedOutput,
          );
        }

        await clickAndAssert("Load parent", "PARENT LOADER");
        await clickAndAssert("Load index", "INDEX LOADER");
        await clickAndAssert("Submit empty", "INDEX LOADER");
        await clickAndAssert("Submit parent get", "PARENT LOADER");
        await clickAndAssert("Submit index get", "INDEX LOADER");
        await clickAndAssert("Submit parent post", "PARENT ACTION");
        await clickAndAssert("Submit index post", "INDEX ACTION");
      });

      it("handles fetcher.load errors", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              ErrorBoundary: () => <ErrorElement />,
              loader: async () => {
                throw new Error("Kaboom!");
              },
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <>
              <p>
                {fetcher.state}
                {fetcher.data ? JSON.stringify(fetcher.data) : null}
              </p>
              <button onClick={() => fetcher.load("/")}>load</button>
            </>
          );
        }

        function ErrorElement() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              idle
            </p>
            <button>
              load
            </button>
          </div>"
        `);

        fireEvent.click(screen.getByText("load"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              loading
            </p>
            <button>
              load
            </button>
          </div>"
        `);

        await waitFor(() => screen.getByText("Kaboom!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Kaboom!
            </p>
          </div>"
        `);
      });

      it("handles fetcher.load errors (defer)", async () => {
        let dfd = createDeferred();
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              ErrorBoundary: () => <ErrorElement />,
              loader: () => ({ value: dfd.promise }),
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <>
              <p>{fetcher.state}</p>
              {fetcher.data ? (
                <React.Suspense fallback={<p>Loading 2...</p>}>
                  <Await
                    resolve={fetcher.data.value}
                    errorElement={<ErrorElement />}
                  >
                    {(val) => <p>{val}</p>}
                  </Await>
                </React.Suspense>
              ) : (
                <p>Loading 1...</p>
              )}
              <button onClick={() => fetcher.load("/")}>load</button>
            </>
          );
        }

        function ErrorElement() {
          let error = useAsyncError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              idle
            </p>
            <p>
              Loading 1...
            </p>
            <button>
              load
            </button>
          </div>"
        `);

        fireEvent.click(screen.getByText("load"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              loading
            </p>
            <p>
              Loading 1...
            </p>
            <button>
              load
            </button>
          </div>"
        `);

        await waitFor(() => screen.getByText("Loading 2..."));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              idle
            </p>
            <p>
              Loading 2...
            </p>
            <button>
              load
            </button>
          </div>"
        `);

        dfd.reject(new Error("Kaboom!"));
        await waitFor(() => screen.getByText("Kaboom!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              idle
            </p>
            <p>
              Kaboom!
            </p>
            <button>
              load
            </button>
          </div>"
        `);
      });

      it("handles fetcher.submit errors", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              ErrorBoundary: () => <ErrorElement />,
              action: async () => {
                throw new Error("Kaboom!");
              },
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <>
              <p>
                {fetcher.state}
                {fetcher.data ? JSON.stringify(fetcher.data) : null}
              </p>
              <button
                onClick={() =>
                  fetcher.submit(new FormData(), { method: "post" })
                }
              >
                submit
              </button>
            </>
          );
        }

        function ErrorElement() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              idle
            </p>
            <button>
              submit
            </button>
          </div>"
        `);

        fireEvent.click(screen.getByText("submit"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              submitting
            </p>
            <button>
              submit
            </button>
          </div>"
        `);

        await waitFor(() => screen.getByText("Kaboom!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Kaboom!
            </p>
          </div>"
        `);
      });

      it("handles fetcher.Form", async () => {
        let count = 0;
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              action: async ({ request }) => {
                let formData = await request.formData();
                count = count + parseInt(String(formData.get("increment")), 10);
                return { count };
              },
              loader: async ({ request }) => {
                // Need to add a domain on here in node unit testing so it's a
                // valid URL. When running in the browser the domain is
                // automatically added in new Request()
                let increment =
                  new URL(`https://remix.test${request.url}`).searchParams.get(
                    "increment",
                  ) || "1";
                count = count + parseInt(increment, 10);
                return { count };
              },
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <>
              <p id="output">
                {fetcher.state}
                {fetcher.data ? JSON.stringify(fetcher.data) : null}
              </p>
              <fetcher.Form>
                <input name="increment" value="1" />
                <button type="submit">submit get 1</button>
              </fetcher.Form>
              <fetcher.Form method="post">
                <input name="increment" value="10" />
                <button type="submit">submit post 10</button>
              </fetcher.Form>
            </>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
            </p>"
          `);

        fireEvent.click(screen.getByText("submit get 1"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              loading
            </p>"
          `);

        await waitFor(() => screen.getByText(/idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
              {"count":1}
            </p>"
          `);

        fireEvent.click(screen.getByText("submit post 10"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              submitting
              {"count":1}
            </p>"
          `);

        await waitFor(() => screen.getByText(/idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
              {"count":11}
            </p>"
          `);
      });

      it("handles fetcher.Form get errors", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              ErrorBoundary: () => <ErrorElement />,
              loader: async () => {
                throw new Error("Kaboom!");
              },
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <>
              <p id="output">
                {fetcher.state}
                {fetcher.data ? JSON.stringify(fetcher.data) : null}
              </p>
              <fetcher.Form>
                <button type="submit">submit</button>
              </fetcher.Form>
            </>
          );
        }

        function ErrorElement() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
            </p>"
          `);

        fireEvent.click(screen.getByText("submit"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              loading
            </p>"
          `);

        await waitFor(() => screen.getByText("Kaboom!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Kaboom!
            </p>
          </div>"
        `);
      });

      it("handles fetcher.Form post errors", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              ErrorBoundary: () => <ErrorElement />,
              action: async () => {
                throw new Error("Kaboom!");
              },
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <>
              <p id="output">
                {fetcher.state}
                {fetcher.data ? JSON.stringify(fetcher.data) : null}
              </p>
              <fetcher.Form method="post">
                <button type="submit">submit</button>
              </fetcher.Form>
            </>
          );
        }

        function ErrorElement() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
            </p>"
          `);

        fireEvent.click(screen.getByText("submit"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              submitting
            </p>"
          `);

        await waitFor(() => screen.getByText("Kaboom!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Kaboom!
            </p>
          </div>"
        `);
      });

      it("serializes fetcher.submit(object) as FormData", async () => {
        let actionSpy = jest.fn();
        let body = { key: "value" };
        let fetcher: Fetcher;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let f = useFetcher();
                fetcher = f;
                return (
                  <button onClick={() => f.submit(body, { method: "post" })}>
                    Submit
                  </button>
                );
              },
            },
          ],
          {
            window: getWindow("/"),
          },
        );

        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Submit"));
        // @ts-expect-error
        expect(fetcher.formData?.get("key")).toBe("value");
        // @ts-expect-error
        expect(fetcher.text).toBeUndefined();
        // @ts-expect-error
        expect(fetcher.json).toBeUndefined();
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("key")).toBe("value");
      });

      it("serializes fetcher.submit(object, { encType:application/x-www-form-urlencoded }) as FormData", async () => {
        let actionSpy = jest.fn();
        let body = { key: "value" };
        let fetcher: Fetcher;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let f = useFetcher();
                fetcher = f;
                return (
                  <button
                    onClick={() =>
                      f.submit(body, {
                        method: "post",
                        encType: "application/x-www-form-urlencoded",
                      })
                    }
                  >
                    Submit
                  </button>
                );
              },
            },
          ],
          {
            window: getWindow("/"),
          },
        );

        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Submit"));
        // @ts-expect-error
        expect(fetcher.formData?.get("key")).toBe("value");
        // @ts-expect-error
        expect(fetcher.text).toBeUndefined();
        // @ts-expect-error
        expect(fetcher.json).toBeUndefined();
        let formData = await actionSpy.mock.calls[0][0].request.formData();
        expect(formData.get("key")).toBe("value");
      });

      it("serializes fetcher.submit(object, { encType:application/json }) as FormData", async () => {
        let actionSpy = jest.fn();
        let body = { key: "value" };
        let fetcher: Fetcher;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let f = useFetcher();
                fetcher = f;
                return (
                  <button
                    onClick={() =>
                      f.submit(body, {
                        method: "post",
                        encType: "application/json",
                      })
                    }
                  >
                    Submit
                  </button>
                );
              },
            },
          ],
          {
            window: getWindow("/"),
          },
        );

        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Submit"));
        // @ts-expect-error
        expect(fetcher.json).toBe(body);
        // @ts-expect-error
        expect(fetcher.text).toBeUndefined();
        // @ts-expect-error
        expect(fetcher.formData).toBeUndefined();
        let json = await actionSpy.mock.calls[0][0].request.json();
        expect(json).toEqual(body);
      });

      it("serializes fetcher.submit(object, { encType:text/plain }) as text", async () => {
        let actionSpy = jest.fn();
        let body = "Look ma, no FormData!";
        let fetcher: Fetcher;
        let router = createTestRouter(
          [
            {
              path: "/",
              action: actionSpy,
              Component() {
                let f = useFetcher();
                fetcher = f;
                return (
                  <button
                    onClick={() =>
                      f.submit(body, {
                        method: "post",
                        encType: "text/plain",
                      })
                    }
                  >
                    Submit
                  </button>
                );
              },
            },
          ],
          {
            window: getWindow("/"),
          },
        );

        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Submit"));
        // @ts-expect-error
        expect(fetcher.text).toBe(body);
        // @ts-expect-error
        expect(fetcher.formData).toBeUndefined();
        // @ts-expect-error
        expect(fetcher.json).toBeUndefined();
        let text = await actionSpy.mock.calls[0][0].request.text();
        expect(text).toEqual(body);
      });

      it("show all active fetchers via useFetchers and cleans up fetchers on unmount", async () => {
        let navDfd = createDeferred();
        let fetchDfd1 = createDeferred();
        let fetchDfd2 = createDeferred();
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Parent,
              children: [
                { path: "/1", Component: Comp1 },
                {
                  path: "/2",
                  loader: () => navDfd.promise,
                  Component: Comp2,
                },
                { path: "/fetch-1", loader: () => fetchDfd1.promise },
                { path: "/fetch-2", loader: () => fetchDfd2.promise },
              ],
            },
          ],
          {
            window: getWindow("/1"),
            hydrationData: { loaderData: { "0": null, "0-0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Parent() {
          let fetchers = useFetchers();
          return (
            <>
              <Link to="/1">Link to 1</Link>
              <Link to="/2">Link to 2</Link>
              <div id="output">
                <p>{JSON.stringify(fetchers.map((f) => f.state))}</p>
                <Outlet />
              </div>
            </>
          );
        }

        function Comp1() {
          let fetcher = useFetcher();
          return (
            <>
              <p>
                1{fetcher.state}
                {fetcher.data || "null"}
              </p>
              <button onClick={() => fetcher.load("/fetch-1")}>load</button>
            </>
          );
        }

        function Comp2() {
          let fetcher = useFetcher();
          return (
            <>
              <p>
                2{fetcher.state}
                {fetcher.data || "null"}
              </p>
              <button onClick={() => fetcher.load("/fetch-2")}>load</button>
            </>
          );
        }

        // Initial state - no useFetchers reflected yet
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                []
              </p>
              <p>
                1
                idle
                null
              </p>
              <button>
                load
              </button>
            </div>"
          `);

        // Activate Comp1 fetcher
        fireEvent.click(screen.getByText("load"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                ["loading"]
              </p>
              <p>
                1
                loading
                null
              </p>
              <button>
                load
              </button>
            </div>"
          `);

        // Resolve Comp1 fetcher - UI updates
        fetchDfd1.resolve("data 1");
        await waitFor(() => screen.getByText(/data 1/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                []
              </p>
              <p>
                1
                idle
                data 1
              </p>
              <button>
                load
              </button>
            </div>"
          `);

        // Link to Comp2 - loaders run
        fireEvent.click(screen.getByText("Link to 2"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                []
              </p>
              <p>
                1
                idle
                data 1
              </p>
              <button>
                load
              </button>
            </div>"
          `);

        // Resolve Comp2 loader and complete navigation
        navDfd.resolve("nav data");
        await waitFor(() => screen.getByText(/2.*idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                []
              </p>
              <p>
                2
                idle
                null
              </p>
              <button>
                load
              </button>
            </div>"
          `);

        // Activate Comp2 fetcher
        fireEvent.click(screen.getByText("load"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                ["loading"]
              </p>
              <p>
                2
                loading
                null
              </p>
              <button>
                load
              </button>
            </div>"
          `);

        // Comp2 loader resolves with the same data, useFetchers reflects idle-done
        fetchDfd2.resolve("data 2");
        await waitFor(() => screen.getByText(/data 2/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                []
              </p>
              <p>
                2
                idle
                data 2
              </p>
              <button>
                load
              </button>
            </div>"
          `);
      });

      it("useFetchers returns stable array reference when fetchers are unchanged", async () => {
        let fetchDfd = createDeferred();
        let fetchersArrays: (Fetcher & { key: string })[][] = [];
        let setCountRef = {
          current: null as React.Dispatch<React.SetStateAction<number>> | null,
        };

        function Parent() {
          let fetchers = useFetchers();
          let fetcher = useFetcher();
          let [, setCount] = React.useState(0);
          setCountRef.current = setCount;
          fetchersArrays.push(fetchers);
          return <button onClick={() => fetcher.load("/fetch")}>load</button>;
        }

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Parent,
              children: [{ path: "/fetch", loader: () => fetchDfd.promise }],
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        render(<RouterProvider router={router} />);

        // Wait for initial mount
        await waitFor(() => screen.getByText("load"));
        expect(fetchersArrays.at(-1)).toEqual([]);

        // Trigger a fetch — fetchers array should have a loading fetcher
        fireEvent.click(screen.getByText("load"));
        await waitFor(() =>
          expect(fetchersArrays.at(-1)).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ state: "loading" }),
            ]),
          ),
        );
        let arrayWhileLoading = fetchersArrays.at(-1)!;

        // Unrelated state update re-renders the component — array ref should be stable
        act(() => setCountRef.current!((c) => c + 1));
        expect(fetchersArrays.at(-1)).toBe(arrayWhileLoading);

        // Resolve the fetch — fetchers go idle and are removed from useFetchers
        fetchDfd.resolve("DATA");
        await waitFor(() => expect(fetchersArrays.at(-1)).toEqual([]));

        // The final empty array is a new reference (fetchers changed)
        expect(fetchersArrays.at(-1)).not.toBe(arrayWhileLoading);
      });

      it("useFetchers updates when a fetcher transitions state", async () => {
        let fetchDfd = createDeferred();
        let states: string[] = [];

        function Parent() {
          let fetchers = useFetchers();
          let fetcher = useFetcher();
          states.push(fetchers.map((f) => f.state).join(",") || "empty");
          return <button onClick={() => fetcher.load("/fetch")}>load</button>;
        }

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Parent,
              children: [{ path: "/fetch", loader: () => fetchDfd.promise }],
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        render(<RouterProvider router={router} />);

        // Wait for initial mount
        await waitFor(() => screen.getByText("load"));
        expect(states.at(-1)).toBe("empty");

        // Fetch starts — useFetchers should see "loading"
        fireEvent.click(screen.getByText("load"));
        await waitFor(() => expect(states).toContain("loading"));

        // Fetch completes — useFetchers should go back to empty (idle fetchers excluded)
        fetchDfd.resolve("DATA");
        await waitFor(() => expect(states.at(-1)).toBe("empty"));

        // States should have progressed: …empty → loading → empty
        expect(states).toContain("loading");
        let loadingIdx = states.lastIndexOf("loading");
        let lastEmptyIdx = states.lastIndexOf("empty");
        expect(lastEmptyIdx).toBeGreaterThan(loadingIdx);
      });

      it.each([undefined, true])(
        "useFetchers surfaces concurrent fetchers on deferred routes using Suspense and Await (useTransitions=%s)",
        async (useTransitions) => {
          let loaderCount = 0;
          let loaderDfds = [
            createDeferred<string>(),
            createDeferred<string>(),
            createDeferred<string>(),
          ];
          let actionDfds = [createDeferred<string>(), createDeferred<string>()];
          let loader2Gate = createDeferred<void>();
          let fetch3Dfd = createDeferred<string>();
          let observedStates: string[] = [];

          function Content({ data }: { data: string }) {
            let fetchers = useFetchers();
            let fetcher1 = useFetcher({ key: "f1" });
            let fetcher2 = useFetcher({ key: "f2" });
            let fetcher3 = useFetcher({ key: "f3" });
            observedStates.push(
              fetchers.map((f) => `${f.key}:${f.state}`).join(",") || "empty",
            );
            return (
              <div>
                <span>{data}</span>
                <span data-testid="fetchers">
                  {fetchers.map((f) => `${f.key}:${f.state}`).join(",") ||
                    "empty"}
                </span>
                <span data-testid="f2-data">{String(fetcher2.data)}</span>
                <span data-testid="f3-data">{String(fetcher3.data)}</span>
                <button
                  onClick={() =>
                    fetcher1.submit({ id: "1" }, { method: "post" })
                  }
                >
                  submit1
                </button>
                <button
                  onClick={() =>
                    fetcher2.submit({ id: "2" }, { method: "post" })
                  }
                >
                  submit2
                </button>
                <button onClick={() => fetcher3.load("/fetch3")}>load3</button>
              </div>
            );
          }

          function Parent() {
            let data = useLoaderData() as { deferred: Promise<string> };
            return (
              <React.Suspense fallback={<p>Loading...</p>}>
                <Await resolve={data.deferred}>
                  {(resolved) => <Content data={resolved} />}
                </Await>
              </React.Suspense>
            );
          }

          let router = createTestRouter(
            [
              {
                path: "/",
                Component: Parent,
                loader: async () => {
                  let idx = loaderCount++;
                  if (idx === 2) {
                    await loader2Gate.promise;
                  }
                  return { deferred: loaderDfds[idx].promise };
                },
                action: async ({ request }) => {
                  let formData = await request.formData();
                  let id = Number(formData.get("id")) - 1;
                  return actionDfds[id].promise;
                },
              },
              {
                path: "/fetch3",
                loader: () => fetch3Dfd.promise,
              },
            ],
            {
              window: getWindow("/"),
            },
          );
          render(
            <RouterProvider router={router} useTransitions={useTransitions} />,
          );

          // Resolve initial deferred loader data
          await act(async () => {
            loaderDfds[0].resolve("initial");
          });
          await waitFor(() => screen.getByText("initial"));

          // Submit fetcher1 & fetcher2 sequentially so both are submitting
          fireEvent.click(screen.getByText("submit1"));
          fireEvent.click(screen.getByText("submit2"));
          await waitFor(() =>
            expect(screen.getByTestId("fetchers").textContent).toBe(
              "f1:submitting,f2:submitting",
            ),
          );

          // Fetcher1 action completes -> revalidates loader -> returns pending loaderDfds[1]
          await act(async () => {
            actionDfds[0].resolve("a1");
          });

          // While loaderDfds[1] is STILL unresolved (suspended), start fetcher3
          // and complete fetcher2's action
          fireEvent.click(screen.getByText("load3"));
          await waitFor(() =>
            expect(screen.getByTestId("fetchers").textContent).toContain(
              "f3:loading",
            ),
          );

          await act(async () => {
            actionDfds[1].resolve("a2");
          });
          await waitFor(() =>
            expect(screen.getByTestId("fetchers").textContent).toContain(
              "f2:loading",
            ),
          );

          // Finish fetcher3 and fetcher2 revalidation while deferred loader promises remain pending
          await act(async () => {
            fetch3Dfd.resolve("f3-data");
            loader2Gate.resolve();
          });
          await waitFor(() => {
            expect(screen.getByTestId("fetchers").textContent).toBe("empty");
            expect(screen.getByTestId("f2-data").textContent).toBe("a2");
            expect(screen.getByTestId("f3-data").textContent).toBe("f3-data");
          });

          // Finally settle deferred loader promises
          await act(async () => {
            loaderDfds[1].resolve("revalidated-1");
            loaderDfds[2].resolve("revalidated-2");
          });
          await waitFor(() => screen.getByText("revalidated-2"));

          expect(observedStates.join("|")).toContain("f2:loading");
          expect(observedStates.join("|")).toContain("f3:loading");
        },
      );

      it("handles revalidating fetchers", async () => {
        let count = 0;
        let fetchCount = 0;
        let router = createTestRouter(
          [
            {
              id: "index",
              path: "/",
              Component: Comp,
              action: async ({ request }) => {
                let formData = await request.formData();
                count = count + parseInt(String(formData.get("increment")), 10);
                return { count };
              },
              loader: async () => ({ count: ++count }),
            },
            {
              path: "/fetch",
              loader: async () => ({ fetchCount: ++fetchCount }),
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { index: null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <>
              <p id="output">
                {fetcher.state}
                {fetcher.data ? JSON.stringify(fetcher.data) : null}
              </p>
              <button onClick={() => fetcher.load("/fetch")}>
                load fetcher
              </button>
              <Form method="post">
                <button type="submit" name="increment" value="10">
                  submit
                </button>
              </Form>
            </>
          );
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
            </p>"
          `);

        await act(async () => {
          fireEvent.click(screen.getByText("load fetcher"));
          await waitFor(() => screen.getByText(/idle/));
        });
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
              {"fetchCount":1}
            </p>"
          `);

        await act(async () => {
          fireEvent.click(screen.getByText("submit"));
          await waitFor(() => screen.getByText(/idle/));
        });
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle
              {"fetchCount":2}
            </p>"
          `);
      });

      it("handles fetcher 404 errors at the correct spot in the route hierarchy", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              ErrorBoundary: () => <p>Not I!</p>,
              children: [
                {
                  path: "child",
                  Component: Comp,
                  ErrorBoundary: () => <ErrorElement />,
                },
              ],
            },
          ],
          {
            window: getWindow("/child"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <button onClick={() => fetcher.load("/not-found")}>load</button>
          );
        }

        function ErrorElement() {
          let { status, statusText } = useRouteError() as ErrorResponse;
          return <p>contextual error:{`${status} ${statusText}`}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <button>
              load
            </button>
          </div>"
        `);

        fireEvent.click(screen.getByText("load"));
        await waitFor(() => screen.getByText(/Not Found/));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              contextual error:
              404 Not Found
            </p>
          </div>"
        `);
      });

      it("handles fetcher.load errors at the correct spot in the route hierarchy", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              ErrorBoundary: () => <p>Not I!</p>,
              children: [
                {
                  path: "child",
                  Component: Comp,
                  ErrorBoundary: () => <ErrorElement />,
                },
                {
                  path: "fetch",
                  loader: () => {
                    throw new Error("Kaboom!");
                  },
                  ErrorBoundary: () => <p>Not I!</p>,
                },
              ],
            },
          ],
          {
            window: getWindow("/child"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return <button onClick={() => fetcher.load("/fetch")}>load</button>;
        }

        function ErrorElement() {
          let error = useRouteError() as Error;
          return <p>contextual error:{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <button>
              load
            </button>
          </div>"
        `);

        fireEvent.click(screen.getByText("load"));
        await waitFor(() => screen.getByText(/Kaboom!/));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              contextual error:
              Kaboom!
            </p>
          </div>"
        `);
      });

      it("handles fetcher.submit errors at the correct spot in the route hierarchy", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              ErrorBoundary: () => <p>Not I!</p>,
              children: [
                {
                  path: "child",
                  Component: Comp,
                  ErrorBoundary: () => <ErrorElement />,
                },
                {
                  path: "fetch",
                  action: () => {
                    throw new Error("Kaboom!");
                  },
                  ErrorBoundary: () => <p>Not I!</p>,
                },
              ],
            },
          ],
          {
            window: getWindow("/child"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <button
              onClick={() =>
                fetcher.submit(
                  { key: "value" },
                  { method: "post", action: "/fetch" },
                )
              }
            >
              submit
            </button>
          );
        }

        function ErrorElement() {
          let error = useRouteError() as Error;
          return <p>contextual error:{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <button>
              submit
            </button>
          </div>"
        `);

        fireEvent.click(screen.getByText("submit"));
        await waitFor(() => screen.getByText(/Kaboom!/));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              contextual error:
              Kaboom!
            </p>
          </div>"
        `);
      });

      it("handles fetcher.Form errors at the correct spot in the route hierarchy", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Outlet,
              ErrorBoundary: () => <p>Not I!</p>,
              children: [
                {
                  path: "child",
                  Component: Comp,
                  ErrorBoundary: () => <ErrorElement />,
                },
                {
                  path: "fetch",
                  action: () => {
                    throw new Error("Kaboom!");
                  },
                  ErrorBoundary: () => <p>Not I!</p>,
                },
              ],
            },
          ],
          {
            window: getWindow("/child"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let fetcher = useFetcher();
          return (
            <fetcher.Form method="post" action="/fetch">
              <button type="submit" name="key" value="value">
                submit
              </button>
            </fetcher.Form>
          );
        }

        function ErrorElement() {
          let error = useRouteError() as Error;
          return <p>contextual error:{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <form
              action="/fetch"
              data-discover="true"
              method="post"
            >
              <button
                name="key"
                type="submit"
                value="value"
              >
                submit
              </button>
            </form>
          </div>"
        `);

        fireEvent.click(screen.getByText("submit"));
        await waitFor(() => screen.getByText(/Kaboom!/));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              contextual error:
              Kaboom!
            </p>
          </div>"
        `);
      });

      it("useFetcher is stable across across location changes", async () => {
        let router = createBrowserRouter(
          [
            {
              path: "/",
              Component() {
                const [, setSearchParams] = useSearchParams();
                let [count, setCount] = React.useState(0);
                let fetcherCount = React.useRef(0);
                let fetcher = useFetcher();
                React.useEffect(() => {
                  fetcherCount.current++;
                }, [fetcher.submit]);
                return (
                  <>
                    <button
                      onClick={() => {
                        setCount(count + 1);
                        setSearchParams({
                          random: Math.random().toString(),
                        });
                      }}
                    >
                      Click
                    </button>
                    <p>
                      {`render count:${count}`}
                      {`fetcher count:${fetcherCount.current}`}
                    </p>
                  </>
                );
              },
            },
          ],
          {
            window: getWindow("/"),
          },
        );

        let { container } = render(<RouterProvider router={router} />);

        let html = getHtml(container);
        expect(html).toContain("render count:0");
        expect(html).toContain("fetcher count:0");

        fireEvent.click(screen.getByText("Click"));
        fireEvent.click(screen.getByText("Click"));
        fireEvent.click(screen.getByText("Click"));
        await waitFor(() => screen.getByText(/render count:3/));

        html = getHtml(container);
        expect(html).toContain("render count:3");
        expect(html).toContain("fetcher count:1");
      });

      it("resets a fetcher", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                let fetcher = useFetcher();
                return (
                  <>
                    <p id="output">{`${fetcher.state}-${fetcher.data}`}</p>
                    <button onClick={() => fetcher.load("/")}>load</button>
                    <button onClick={() => fetcher.reset()}>reset</button>
                  </>
                );
              },
              async loader() {
                return "FETCH";
              },
            },
          ],
          {
            window: getWindow("/"),
            hydrationData: { loaderData: { "0": null } },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle-undefined
            </p>"
          `);

        fireEvent.click(screen.getByText("load"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              loading-undefined
            </p>"
          `);

        await waitFor(() => screen.getByText(/idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle-FETCH
            </p>"
          `);

        fireEvent.click(screen.getByText("reset"));
        await waitFor(() => screen.getByText(/idle/));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<p
              id="output"
            >
              idle-null
            </p>"
          `);
      });

      describe("useFetcher({ key })", () => {
        it("generates unique keys for fetchers by default", async () => {
          let dfd1 = createDeferred();
          let dfd2 = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetcher1 = useFetcher();
                  let fetcher2 = useFetcher();
                  let fetchers = useFetchers();
                  return (
                    <>
                      <button onClick={() => fetcher1.load("/fetch1")}>
                        Load 1
                      </button>
                      <button onClick={() => fetcher2.load("/fetch2")}>
                        Load 2
                      </button>
                      <pre>{`${fetchers.length}, ${fetcher1.state}/${fetcher1.data}, ${fetcher2.state}/${fetcher2.data}`}</pre>
                    </>
                  );
                },
              },
              {
                path: "/fetch1",
                loader: () => dfd1.promise,
              },
              {
                path: "/fetch2",
                loader: () => dfd2.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("pre")!.innerHTML).toBe(
            "0, idle/undefined, idle/undefined",
          );

          fireEvent.click(screen.getByText("Load 1"));
          await waitFor(() =>
            screen.getByText("1, loading/undefined, idle/undefined"),
          );

          dfd1.resolve("FETCH 1");
          await waitFor(() =>
            screen.getByText("0, idle/FETCH 1, idle/undefined"),
          );

          fireEvent.click(screen.getByText("Load 2"));
          await waitFor(() =>
            screen.getByText("1, idle/FETCH 1, loading/undefined"),
          );

          dfd2.resolve("FETCH 2");
          await waitFor(() =>
            screen.getByText("0, idle/FETCH 1, idle/FETCH 2"),
          );
        });

        it("allows users to specify their own key to share fetchers", async () => {
          let dfd1 = createDeferred();
          let dfd2 = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetcher1 = useFetcher({ key: "shared" });
                  let fetcher2 = useFetcher({ key: "shared" });
                  let fetchers = useFetchers();
                  return (
                    <>
                      <button onClick={() => fetcher1.load("/fetch1")}>
                        Load 1
                      </button>
                      <button onClick={() => fetcher2.load("/fetch2")}>
                        Load 2
                      </button>
                      <pre>{`${fetchers.length}, ${fetcher1.state}/${fetcher1.data}, ${fetcher2.state}/${fetcher2.data}`}</pre>
                    </>
                  );
                },
              },
              {
                path: "/fetch1",
                loader: () => dfd1.promise,
              },
              {
                path: "/fetch2",
                loader: () => dfd2.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("pre")!.innerHTML).toBe(
            "0, idle/undefined, idle/undefined",
          );

          fireEvent.click(screen.getByText("Load 1"));
          await waitFor(() =>
            screen.getByText("1, loading/undefined, loading/undefined"),
          );

          dfd1.resolve("FETCH 1");
          await waitFor(() =>
            screen.getByText("0, idle/FETCH 1, idle/FETCH 1"),
          );

          fireEvent.click(screen.getByText("Load 2"));
          await waitFor(() =>
            screen.getByText("1, loading/FETCH 1, loading/FETCH 1"),
          );

          dfd2.resolve("FETCH 2");
          await waitFor(() =>
            screen.getByText("0, idle/FETCH 2, idle/FETCH 2"),
          );
        });

        it("updates the key if it changes while the fetcher remains mounted", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  let [fetcherKey, setFetcherKey] = React.useState("a");
                  return (
                    <>
                      <ReusedFetcher fetcherKey={fetcherKey} />
                      <button onClick={() => setFetcherKey("b")}>
                        Change Key
                      </button>
                      <p>Fetchers:</p>
                      <pre>{JSON.stringify(fetchers)}</pre>
                    </>
                  );
                },
              },
              {
                path: "/echo",
                loader: ({ request }) => request.url,
              },
            ],
            { window: getWindow("/") },
          );

          function ReusedFetcher({ fetcherKey }: { fetcherKey: string }) {
            let fetcher = useFetcher({ key: fetcherKey });

            return (
              <>
                <button
                  onClick={() => fetcher.load(`/echo?fetcherKey=${fetcherKey}`)}
                >
                  Load Fetcher
                </button>
                <p>{`fetcherKey:${fetcherKey}`}</p>
                <p>Fetcher:{JSON.stringify(fetcher)}</p>
              </>
            );
          }

          let { container } = render(<RouterProvider router={router} />);

          // Start with idle fetcher 'a'
          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <button>
                Load Fetcher
              </button>
              <p>
                fetcherKey:a
              </p>
              <p>
                Fetcher:
                {"Form":{},"state":"idle"}
              </p>
              <button>
                Change Key
              </button>
              <p>
                Fetchers:
              </p>
              <pre>
                []
              </pre>
            </div>"
          `);

          fireEvent.click(screen.getByText("Load Fetcher"));
          await waitFor(
            () => screen.getAllByText(/\/echo\?fetcherKey=a/).length > 0,
          );

          // Fetcher 'a' now has data
          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <button>
                Load Fetcher
              </button>
              <p>
                fetcherKey:a
              </p>
              <p>
                Fetcher:
                {"Form":{},"state":"idle","data":"http://localhost/echo?fetcherKey=a"}
              </p>
              <button>
                Change Key
              </button>
              <p>
                Fetchers:
              </p>
              <pre>
                []
              </pre>
            </div>"
          `);

          fireEvent.click(screen.getByText("Change Key"));
          await waitFor(() => screen.getByText("fetcherKey:b"));

          // We should have a new uninitialized/idle fetcher 'b'
          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <button>
                Load Fetcher
              </button>
              <p>
                fetcherKey:b
              </p>
              <p>
                Fetcher:
                {"Form":{},"state":"idle"}
              </p>
              <button>
                Change Key
              </button>
              <p>
                Fetchers:
              </p>
              <pre>
                []
              </pre>
            </div>"
          `);
        });

        it("exposes fetcher keys via useFetchers", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetcher1 = useFetcher();
                  let fetcher2 = useFetcher({ key: "my-key" });
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{fetchers.map((f) => f.key).join(",")}</pre>
                      <button
                        onClick={() => {
                          fetcher1.load("/fetch");
                          fetcher2.load("/fetch");
                        }}
                      >
                        Load fetchers
                      </button>
                    </>
                  );
                },
              },
              {
                path: "/fetch",
                loader: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(container.querySelector("pre")?.innerHTML).toBe("");
          fireEvent.click(screen.getByText("Load fetchers"));
          await waitFor(() =>
            // React `useId()` results in something such as `_r_2k_`, `_r_u_`,
            // or `_r_11_` depending on React version and component tree depth
            expect(container.querySelector("pre")?.innerHTML).toMatch(
              /^_r_[0-9a-z]+_,my-key$/,
            ),
          );
        });

        it("cleans up keyed fetcher data on unmount", async () => {
          let count = 0;
          let router = createTestRouter(
            [
              {
                path: "/",
                loader() {
                  return ++count;
                },
                Component() {
                  let [shown, setShown] = React.useState(false);
                  return (
                    <div>
                      <button onClick={() => setShown(!shown)}>
                        {shown ? "Unmount" : "Mount"}
                      </button>
                      {shown ? <FetcherComponent /> : null}
                    </div>
                  );
                },
                ErrorBoundary() {
                  let error = useRouteError();
                  return <pre>{JSON.stringify(error)}</pre>;
                },
              },
            ],
            {
              window: getWindow("/"),
            },
          );

          render(<RouterProvider router={router} />);

          function FetcherComponent() {
            let fetcher = useFetcher({ key: "shared" });
            return (
              <div>
                <p>{`Fetcher state:${fetcher.state}`}</p>
                {fetcher.data != null ? (
                  <p data-testid="value">{fetcher.data}</p>
                ) : null}
                <button onClick={() => fetcher.load(".")}>Fetch</button>
              </div>
            );
          }

          await waitFor(() => screen.getByText("Mount"));

          fireEvent.click(screen.getByText("Mount"));
          await waitFor(() => screen.getByText("Fetcher state:idle"));

          fireEvent.click(screen.getByText("Fetch"));
          await waitFor(() => screen.getByTestId("value"));
          let value = screen.getByTestId("value").innerHTML;

          fireEvent.click(screen.getByText("Unmount"));
          await waitFor(() => screen.getByText("Mount"));

          fireEvent.click(screen.getByText("Mount"));
          await waitFor(() => screen.getByText("Fetcher state:idle"));
          expect(screen.queryByTestId("value")).toBe(null);

          fireEvent.click(screen.getByText("Fetch"));
          await waitFor(() => screen.getByTestId("value"));
          let value2 = screen.getByTestId("value").innerHTML;
          expect(value2).not.toBe(value);
        });
      });

      describe("fetcher persistence", () => {
        it("loading fetchers persist until completion", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher();
                      return (
                        <button onClick={() => fetcher.load("/fetch")}>
                          {`Load (${fetcher.state})`}
                        </button>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      return <h1>Page</h1>;
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                loader: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Load (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Load (loading)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Page");

          // Resolve after the navigation - no-op
          dfd.resolve("FETCH");
          await waitFor(() => screen.getByText("Num fetchers: 0"));
          expect(getHtml(container)).toMatch("Page");
        });

        it("submitting fetchers persist until completion", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher();
                      return (
                        <button
                          onClick={() =>
                            fetcher.submit(
                              {},
                              { method: "post", action: "/fetch" },
                            )
                          }
                        >
                          {`Submit (${fetcher.state})`}
                        </button>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      return <h1>Page</h1>;
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                action: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Submit (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Submit (submitting)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");

          // Resolve after the navigation - trigger cleanup
          dfd.resolve("FETCH");
          await waitFor(() => screen.getByText("Num fetchers: 0"));
        });

        it("submitting fetchers w/revalidations are cleaned up on completion", async () => {
          let count = 0;
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher();
                      return (
                        <button
                          onClick={() =>
                            fetcher.submit(
                              {},
                              { method: "post", action: "/fetch" },
                            )
                          }
                        >
                          {`Submit (${fetcher.state})`}
                        </button>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      let data = useLoaderData() as { count: number };
                      return <h1>{`Page (${data.count})`}</h1>;
                    },
                    async loader() {
                      await new Promise((r) => setTimeout(r, 10));
                      return { count: ++count };
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                action: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Submit (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Submit (submitting)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page (1)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");

          // Resolve action after the navigation and trigger revalidation
          dfd.resolve("FETCH");
          await waitFor(() => screen.getByText("Num fetchers: 0"));
          expect(getHtml(container)).toMatch("Page (2)");
        });

        it("submitting fetchers w/revalidations are cleaned up on completion (remounted)", async () => {
          let count = 0;
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher({ key: "me" });
                      return (
                        <button
                          onClick={() =>
                            fetcher.submit(
                              {},
                              { method: "post", action: "/fetch" },
                            )
                          }
                        >
                          {`Submit (${fetcher.state})`}
                        </button>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      let fetcher = useFetcher({ key: "me" });
                      let data = useLoaderData() as { count: number };
                      return (
                        <>
                          <h1>{`Page (${data.count})`}</h1>
                          <p>{fetcher.data}</p>
                        </>
                      );
                    },
                    async loader() {
                      await new Promise((r) => setTimeout(r, 10));
                      return { count: ++count };
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                action: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Submit (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Submit (submitting)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page (1)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");

          // Resolve after the navigation and revalidation
          dfd.resolve("FETCH");
          await waitFor(() => screen.getByText("Num fetchers: 0"));
          expect(getHtml(container)).toMatch("Page (2)");
          expect(getHtml(container)).toMatch("FETCH");
        });

        it("submitting fetchers w/redirects are cleaned up on completion", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher();
                      return (
                        <button
                          onClick={() =>
                            fetcher.submit(
                              {},
                              { method: "post", action: "/fetch" },
                            )
                          }
                        >
                          {`Submit (${fetcher.state})`}
                        </button>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      return <h1>Page</h1>;
                    },
                  },
                  {
                    path: "redirect",
                    Component() {
                      return <h1>Redirect</h1>;
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                action: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Submit (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Submit (submitting)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");

          // Resolve after the navigation - trigger cleanup
          // We don't process the redirect here since it was superseded by a
          // navigation, but we assert that it gets cleaned up afterwards
          dfd.resolve(redirect("/redirect"));
          await waitFor(() => screen.getByText("Num fetchers: 0"));
          expect(getHtml(container)).toMatch("Page");
        });

        it("submitting fetcher.Form persist until completion", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher();
                      return (
                        <fetcher.Form method="post" action="/fetch">
                          <button type="submit">
                            {`Submit (${fetcher.state})`}
                          </button>
                        </fetcher.Form>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      return <h1>Page</h1>;
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                action: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Submit (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Submit (submitting)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");

          // Resolve after the navigation and revalidation
          dfd.resolve("FETCH");
          await waitFor(() => screen.getByText("Num fetchers: 0"));
        });

        it("unmounted fetcher.load errors should not bubble up to the UI", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher();
                      return (
                        <button onClick={() => fetcher.load("/fetch")}>
                          {`Load (${fetcher.state})`}
                        </button>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      return <h1>Page</h1>;
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                loader: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Load (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Load (loading)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Page");

          // Reject after the navigation - no-op because the fetcher is no longer mounted
          dfd.reject(new Error("FETCH ERROR"));
          await waitFor(() => screen.getByText("Num fetchers: 0"));
          expect(getHtml(container)).toMatch("Page");
          expect(getHtml(container)).not.toMatch(
            "Unexpected Application Error!",
          );
          expect(getHtml(container)).not.toMatch("FETCH ERROR");
        });

        it("unmounted/remounted fetcher.load errors should bubble up to the UI", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher({ key: "me" });
                      return (
                        <>
                          <h1>Index</h1>
                          <button onClick={() => fetcher.load("/fetch")}>
                            {`Load (${fetcher.state})`}
                          </button>
                        </>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      let fetcher = useFetcher({ key: "me" });
                      return (
                        <>
                          <h1>Page</h1>
                          <pre>{fetcher.data}</pre>
                        </>
                      );
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                loader: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          await waitFor(() => screen.getByText("Index"));
          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Load (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Load (loading)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Page");

          // Reject after the navigation - should trigger the error boundary
          // because the fetcher is still mounted in the new location
          dfd.reject(new Error("FETCH ERROR"));
          await waitFor(() => screen.getByText("FETCH ERROR"));
          expect(getHtml(container)).toMatch("Unexpected Application Error!");
        });

        it("unmounted fetcher.submit errors should not bubble up to the UI", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher();
                      return (
                        <button
                          onClick={() =>
                            fetcher.submit(
                              {},
                              { method: "post", action: "/fetch" },
                            )
                          }
                        >
                          {`Submit (${fetcher.state})`}
                        </button>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      return <h1>Page</h1>;
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                action: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Submit (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Submit (submitting)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Page");

          // Reject after the navigation - no-op because the fetcher is no longer mounted
          dfd.reject(new Error("FETCH ERROR"));
          await waitFor(() => screen.getByText("Num fetchers: 0"));
          expect(getHtml(container)).toMatch("Page");
          expect(getHtml(container)).not.toMatch(
            "Unexpected Application Error!",
          );
          expect(getHtml(container)).not.toMatch("FETCH ERROR");
        });

        it("unmounted/remounted fetcher.submit errors should bubble up to the UI", async () => {
          let dfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  let fetchers = useFetchers();
                  return (
                    <>
                      <pre>{`Num fetchers: ${fetchers.length}`}</pre>
                      <Link to="/page">Go to /page</Link>
                      <Outlet />
                    </>
                  );
                },
                children: [
                  {
                    index: true,
                    Component() {
                      let fetcher = useFetcher({ key: "me" });
                      return (
                        <>
                          <h1>Index</h1>
                          <button
                            onClick={() =>
                              fetcher.submit(
                                {},
                                { method: "post", action: "/fetch" },
                              )
                            }
                          >
                            {`Submit (${fetcher.state})`}
                          </button>
                        </>
                      );
                    },
                  },
                  {
                    path: "page",
                    Component() {
                      let fetcher = useFetcher({ key: "me" });
                      return (
                        <>
                          <h1>Page</h1>
                          <pre>{fetcher.data}</pre>
                        </>
                      );
                    },
                  },
                ],
              },
              {
                path: "/fetch",
                action: () => dfd.promise,
              },
            ],
            { window: getWindow("/") },
          );
          let { container } = render(<RouterProvider router={router} />);

          await waitFor(() => screen.getByText("Index"));
          expect(getHtml(container)).toMatch("Num fetchers: 0");

          fireEvent.click(screen.getByText("Submit (idle)"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Submit (submitting)");

          fireEvent.click(screen.getByText("Go to /page"));
          await waitFor(() => screen.getByText("Page"));
          expect(getHtml(container)).toMatch("Num fetchers: 1");
          expect(getHtml(container)).toMatch("Page");

          // Reject after the navigation - should trigger the error boundary
          // because the fetcher is still mounted in the new location
          dfd.reject(new Error("FETCH ERROR"));
          await waitFor(() => screen.getByText("FETCH ERROR"));
          expect(getHtml(container)).toMatch("Unexpected Application Error!");
        });

        it("unmounted fetchers should not revalidate", async () => {
          let count = 0;
          let loaderDfd = createDeferred();
          let actionDfd = createDeferred();
          let router = createTestRouter(
            [
              {
                path: "/",
                action: () => actionDfd.promise,
                Component() {
                  let [showFetcher, setShowFetcher] = React.useState(true);
                  let [fetcherData, setFetcherData] = React.useState(null);
                  let fetchers = useFetchers();
                  let actionData = useActionData();
                  let navigation = useNavigation();

                  return (
                    <>
                      <Form method="post">
                        <button type="submit">Submit Form</button>
                        <p>{`Navigation State: ${navigation.state}`}</p>
                        <p>{`Action Data: ${actionData}`}</p>
                        <p>{`Active Fetchers: ${fetchers.length}`}</p>
                      </Form>
                      {showFetcher ? (
                        <FetcherComponent
                          onClose={(data) => {
                            setFetcherData(data);
                            setShowFetcher(false);
                          }}
                        />
                      ) : (
                        <p>{fetcherData}</p>
                      )}
                    </>
                  );
                },
              },
              {
                path: "/fetch",
                async loader() {
                  count++;
                  if (count === 1) return await loaderDfd.promise;
                  throw new Error("Fetcher load called too many times");
                },
              },
            ],
            { window: getWindow("/") },
          );

          function FetcherComponent({
            onClose,
          }: {
            onClose: (data: any) => void;
          }) {
            let fetcher = useFetcher();

            React.useEffect(() => {
              if (fetcher.state === "idle" && fetcher.data) {
                onClose(fetcher.data);
              }
            }, [fetcher, onClose]);

            return (
              <>
                <button onClick={() => fetcher.load("/fetch")}>
                  Load Fetcher
                </button>
                <pre>{`Fetcher State: ${fetcher.state}`}</pre>
              </>
            );
          }

          render(<RouterProvider router={router} />);

          fireEvent.click(screen.getByText("Load Fetcher"));
          await waitFor(
            () =>
              screen.getByText("Active Fetchers: 1") &&
              screen.getByText("Fetcher State: loading"),
          );

          loaderDfd.resolve("FETCHER DATA");
          await waitFor(
            () =>
              screen.getByText("FETCHER DATA") &&
              screen.getByText("Active Fetchers: 0"),
          );

          fireEvent.click(screen.getByText("Submit Form"));
          await waitFor(() => screen.getByText("Navigation State: submitting"));

          actionDfd.resolve("ACTION");
          await waitFor(
            () =>
              screen.getByText("Navigation State: idle") &&
              screen.getByText("Active Fetchers: 0") &&
              screen.getByText("Action Data: ACTION"),
          );

          expect(count).toBe(1);
        });
      });

      describe("<Form navigate={false}>", () => {
        function setupTest(
          method: "get" | "post",
          navigate: boolean,
          renderFetcher = false,
        ) {
          let loaderDefer = createDeferred();
          let actionDefer = createDeferred();

          let router = createTestRouter(
            [
              {
                path: "/",
                async action({ request }) {
                  let resolvedValue = await actionDefer.promise;
                  let formData = await request.formData();
                  return `${resolvedValue}:${formData.get("test")}`;
                },
                loader: () => loaderDefer.promise,
                Component() {
                  let data = useLoaderData() as string;
                  let actionData = useActionData() as string | undefined;
                  let location = useLocation();
                  let navigation = useNavigation();
                  let fetchers = useFetchers();
                  return (
                    <div>
                      <Form
                        method={method}
                        navigate={navigate}
                        fetcherKey={renderFetcher ? "my-key" : undefined}
                      >
                        <input name="test" value="value" />
                        <button type="submit">Submit Form</button>
                      </Form>
                      <pre>
                        {[
                          location.key,
                          navigation.state,
                          data,
                          actionData,
                          fetchers.map((f) => f.state),
                        ].join(",")}
                      </pre>
                      <Outlet />
                    </div>
                  );
                },
                ...(renderFetcher
                  ? {
                      children: [
                        {
                          index: true,
                          Component() {
                            let fetcher = useFetcher({ key: "my-key" });
                            return (
                              <pre>{`fetcher:${fetcher.state}:${fetcher.data}`}</pre>
                            );
                          },
                        },
                      ],
                    }
                  : {}),
              },
            ],
            {
              window: getWindow("/"),
              hydrationData: { loaderData: { "0": "INIT" } },
            },
          );

          let { container } = render(<RouterProvider router={router} />);

          return { container, loaderDefer, actionDefer };
        }

        it('defaults to a navigation on <Form method="get">', async () => {
          let { container, loaderDefer } = setupTest("get", true);

          // location key, nav state, loader data, action data, fetcher states
          expect(getHtml(container)).toMatch("default,idle,INIT,,");

          fireEvent.click(screen.getByText("Submit Form"));
          await waitFor(() => screen.getByText("default,loading,INIT,,"));

          loaderDefer.resolve("LOADER");
          await waitFor(() => screen.getByText(/idle,LOADER,/));
          // Navigation changes the location key
          expect(getHtml(container)).not.toMatch("default");
        });

        it('defaults to a navigation on <Form method="post">', async () => {
          let { container, loaderDefer, actionDefer } = setupTest("post", true);

          // location key, nav state, loader data, action data, fetcher states
          expect(getHtml(container)).toMatch("default,idle,INIT,,");

          fireEvent.click(screen.getByText("Submit Form"));
          await waitFor(() => screen.getByText("default,submitting,INIT,,"));

          actionDefer.resolve("ACTION");
          await waitFor(() =>
            screen.getByText("default,loading,INIT,ACTION:value,"),
          );

          loaderDefer.resolve("LOADER");
          await waitFor(() => screen.getByText(/idle,LOADER,ACTION:value/));
          // Navigation changes the location key
          expect(getHtml(container)).not.toMatch("default");
        });

        it('uses a fetcher for <Form method="get" navigate={false}>', async () => {
          let { container, loaderDefer } = setupTest("get", false);

          // location.key,navigation.state
          expect(getHtml(container)).toMatch("default,idle,INIT,,");

          fireEvent.click(screen.getByText("Submit Form"));
          // Fetcher does not trigger useNavigation
          await waitFor(() => screen.getByText("default,idle,INIT,,loading"));

          loaderDefer.resolve("LOADER");
          // Fetcher does not change the location key.  Because no useFetcher()
          // accessed this key, the fetcher/data doesn't stick around
          await waitFor(() => screen.getByText("default,idle,INIT,,"));
        });

        it('uses a fetcher for <Form method="post" navigate={false}>', async () => {
          let { container, loaderDefer, actionDefer } = setupTest(
            "post",
            false,
          );

          expect(getHtml(container)).toMatch("default,idle,INIT,");

          fireEvent.click(screen.getByText("Submit Form"));
          // Fetcher does not trigger useNavigation
          await waitFor(() =>
            screen.getByText("default,idle,INIT,,submitting"),
          );

          actionDefer.resolve("ACTION");
          await waitFor(() => screen.getByText("default,idle,INIT,,loading"));

          loaderDefer.resolve("LOADER");
          // Fetcher does not change the location key.  Because no useFetcher()
          // accessed this key, the fetcher/data doesn't stick around
          await waitFor(() => screen.getByText("default,idle,LOADER,,"));
        });

        it('uses a fetcher for <Form method="get" navigate={false} fetcherKey>', async () => {
          let { container, loaderDefer } = setupTest("get", false, true);

          expect(getHtml(container)).toMatch("default,idle,INIT,,");

          fireEvent.click(screen.getByText("Submit Form"));
          // Fetcher does not trigger useNavigation
          await waitFor(() => screen.getByText("default,idle,INIT,,loading"));
          expect(getHtml(container)).toMatch("fetcher:loading:undefined");

          loaderDefer.resolve("LOADER");
          // Fetcher does not change the location key.  Because no useFetcher()
          // accessed this key, the fetcher/data doesn't stick around
          await waitFor(() => screen.getByText("default,idle,INIT,,"));
          expect(getHtml(container)).toMatch("fetcher:idle:LOADER");
        });

        it('uses a fetcher for <Form method="post" navigate={false} fetcherKey>', async () => {
          let { container, loaderDefer, actionDefer } = setupTest(
            "post",
            false,
            true,
          );

          expect(getHtml(container)).toMatch("default,idle,INIT,");

          fireEvent.click(screen.getByText("Submit Form"));
          // Fetcher does not trigger useNavigation
          await waitFor(() =>
            screen.getByText("default,idle,INIT,,submitting"),
          );

          actionDefer.resolve("ACTION");
          await waitFor(() => screen.getByText("default,idle,INIT,,loading"));
          expect(getHtml(container)).toMatch("fetcher:loading:ACTION:value");

          loaderDefer.resolve("LOADER");
          // Fetcher does not change the location key.  Because no useFetcher()
          // accessed this key, the fetcher/data doesn't stick around
          await waitFor(() => screen.getByText("default,idle,LOADER,,"));
          expect(getHtml(container)).toMatch("fetcher:idle:ACTION:value");
        });
      });

      describe("with a basename", () => {
        it("prepends the basename to fetcher.load paths", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                Component: Comp,
                children: [{ path: "fetch", loader: () => "FETCH" }],
              },
            ],
            {
              basename: "/base",
              window: getWindow("/base"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Comp() {
            let fetcher = useFetcher();
            return (
              <>
                <p>{`data:${fetcher.data}`}</p>
                <button onClick={() => fetcher.load("/fetch")}>load</button>
              </>
            );
          }

          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:undefined
              </p>
              <button>
                load
              </button>
            </div>"
          `);

          fireEvent.click(screen.getByText("load"));
          await waitFor(() => screen.getByText(/FETCH/));
          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:FETCH
              </p>
              <button>
                load
              </button>
            </div>"
          `);
        });

        it('prepends the basename to fetcher.submit({ method: "get" }) paths', async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                Component: Comp,
                children: [{ path: "fetch", loader: () => "FETCH" }],
              },
            ],
            {
              basename: "/base",
              window: getWindow("/base"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Comp() {
            let fetcher = useFetcher();
            return (
              <>
                <p>{`data:${fetcher.data}`}</p>
                <button
                  onClick={() =>
                    fetcher.submit({}, { method: "get", action: "/fetch" })
                  }
                >
                  load
                </button>
              </>
            );
          }

          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:undefined
              </p>
              <button>
                load
              </button>
            </div>"
          `);

          fireEvent.click(screen.getByText("load"));
          await waitFor(() => screen.getByText(/FETCH/));
          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:FETCH
              </p>
              <button>
                load
              </button>
            </div>"
          `);
        });

        it('prepends the basename to fetcher.submit({ method: "post" }) paths', async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                Component: Comp,
                children: [{ path: "fetch", action: () => "FETCH" }],
              },
            ],
            {
              basename: "/base",
              window: getWindow("/base"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Comp() {
            let fetcher = useFetcher();
            return (
              <>
                <p>{`data:${fetcher.data}`}</p>
                <button
                  onClick={() =>
                    fetcher.submit({}, { method: "post", action: "/fetch" })
                  }
                >
                  submit
                </button>
              </>
            );
          }

          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:undefined
              </p>
              <button>
                submit
              </button>
            </div>"
          `);

          fireEvent.click(screen.getByText("submit"));
          await waitFor(() => screen.getByText(/FETCH/));
          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:FETCH
              </p>
              <button>
                submit
              </button>
            </div>"
          `);
        });
        it("prepends the basename to fetcher.Form paths", async () => {
          let router = createTestRouter(
            [
              {
                path: "/",
                Component: Comp,
                children: [{ path: "fetch", action: () => "FETCH" }],
              },
            ],
            {
              basename: "/base",
              window: getWindow("/base"),
            },
          );
          let { container } = render(<RouterProvider router={router} />);

          function Comp() {
            let fetcher = useFetcher();
            return (
              <>
                <p>{`data:${fetcher.data}`}</p>
                <fetcher.Form method="post" action="/fetch">
                  <button type="submit">submit</button>
                </fetcher.Form>
              </>
            );
          }

          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:undefined
              </p>
              <form
                action="/base/fetch"
                data-discover="true"
                method="post"
              >
                <button
                  type="submit"
                >
                  submit
                </button>
              </form>
            </div>"
          `);

          fireEvent.click(screen.getByText("submit"));
          await waitFor(() => screen.getByText(/FETCH/));
          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <p>
                data:FETCH
              </p>
              <form
                action="/base/fetch"
                data-discover="true"
                method="post"
              >
                <button
                  type="submit"
                >
                  submit
                </button>
              </form>
            </div>"
          `);
        });
      });
    });

    describe("errors", () => {
      it("deserializes ErrorResponse instances from the window", async () => {
        window.__staticRouterHydrationData = {
          loaderData: {},
          actionData: null,
          errors: {
            "0": {
              status: 404,
              statusText: "Not Found",
              internal: false,
              data: { not: "found" },
              __type: "RouteErrorResponse",
            },
          },
        };
        let router = createTestRouter([
          {
            path: "/",
            Component: () => <h1>Nope</h1>,
            ErrorBoundary: () => <Boundary />,
          },
        ]);
        let { container } = render(<RouterProvider router={router} />);

        function Boundary() {
          let error = useRouteError() as unknown;
          return isRouteErrorResponse(error) ? (
            <pre>{JSON.stringify(error)}</pre>
          ) : (
            <p>No :(</p>
          );
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <pre>
              {"status":404,"statusText":"Not Found","internal":false,"data":{"not":"found"}}
            </pre>
          </div>"
        `);
      });

      it("deserializes Error instances from the window", async () => {
        window.__staticRouterHydrationData = {
          loaderData: {},
          actionData: null,
          errors: {
            "0": {
              message: "error message",
              __type: "Error",
            },
          },
        };
        let router = createTestRouter([
          {
            path: "/",
            Component: () => <h1>Nope</h1>,
            ErrorBoundary: () => <Boundary />,
          },
        ]);
        let { container } = render(<RouterProvider router={router} />);

        function Boundary() {
          let error = useRouteError() as Error;
          return error instanceof Error ? (
            <>
              <pre>{error.toString()}</pre>
              <pre>stack:{error.stack}</pre>
            </>
          ) : (
            <p>No :(</p>
          );
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <pre>
              Error: error message
            </pre>
            <pre>
              stack:
            </pre>
          </div>"
        `);
      });

      it("deserializes Error subclass instances from the window", async () => {
        window.__staticRouterHydrationData = {
          loaderData: {},
          actionData: null,
          errors: {
            "0": {
              message: "error message",
              __type: "Error",
              __subType: "ReferenceError",
            },
          },
        };
        let router = createTestRouter([
          {
            path: "/",
            Component: () => <h1>Nope</h1>,
            ErrorBoundary: () => <Boundary />,
          },
        ]);
        let { container } = render(<RouterProvider router={router} />);

        function Boundary() {
          let error = useRouteError() as Error;
          return error instanceof Error ? (
            <>
              <pre>{error.toString()}</pre>
              <pre>stack:{error.stack}</pre>
            </>
          ) : (
            <p>No :(</p>
          );
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <pre>
              ReferenceError: error message
            </pre>
            <pre>
              stack:
            </pre>
          </div>"
        `);
      });

      it("does not deserialize custom Error subclass instances from the window", () => {
        try {
          (window as any).CustomError = class CustomError extends Error {};
          window.__staticRouterHydrationData = {
            loaderData: {},
            actionData: null,
            errors: {
              "0": {
                message: "custom error message",
                __type: "Error",
                __subType: "CustomError",
              },
            },
          };
          let router = createTestRouter([
            {
              path: "/",
              Component: () => <h1>Nope</h1>,
              ErrorBoundary: () => <Boundary />,
            },
          ]);
          let { container } = render(<RouterProvider router={router} />);

          function Boundary() {
            let error = useRouteError() as Error;
            return error instanceof Error ? (
              <>
                <pre>{error.constructor.name}</pre>
                <pre>{error.toString()}</pre>
              </>
            ) : (
              <p>No :(</p>
            );
          }

          expect(getHtml(container)).toMatchInlineSnapshot(`
            "<div>
              <pre>
                Error
              </pre>
              <pre>
                Error: custom error message
              </pre>
            </div>"
          `);
        } finally {
          delete (window as any).CustomError;
        }
      });

      it("renders hydration errors on leaf elements", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              children: [
                {
                  path: "child",
                  Component: Comp,
                  ErrorBoundary: () => <ErrorBoundary />,
                },
              ],
            },
          ],
          {
            window: getWindow("/child"),
            hydrationData: {
              loaderData: {
                "0": "parent data",
              },
              actionData: {
                "0": "parent action",
              },
              errors: {
                "0-0": new Error("Kaboom 💥"),
              },
            },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let data = useLoaderData();
          let actionData = useActionData();
          let navigation = useNavigation();
          return (
            <div>
              <>{data}</>
              <>{actionData}</>
              <>{navigation.state}</>
              <Outlet />
            </div>
          );
        }

        function ErrorBoundary() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <div>
              parent data
              parent action
              idle
              <p>
                Kaboom 💥
              </p>
            </div>
          </div>"
        `);
      });

      it("renders hydration errors on lazy leaf elements with preloading", async () => {
        let routes: RouteObject[] = [
          {
            path: "/",
            Component: Comp,
            children: [
              {
                path: "child",
                lazy: async () => ({
                  Component: Comp,
                  ErrorBoundary: () => <ErrorBoundary />,
                }),
              },
            ],
          },
        ];

        let lazyMatches = matchRoutes(routes, { pathname: "/child" })?.filter(
          (m) => m.route.lazy,
        );

        if (lazyMatches && lazyMatches?.length > 0) {
          await Promise.all(
            lazyMatches.map(async (m) => {
              let routeModule = await (m.route.lazy as Function)();
              Object.assign(m.route, { ...routeModule, lazy: undefined });
            }),
          );
        }

        let router = createTestRouter(routes, {
          window: getWindow("/child"),
          hydrationData: {
            loaderData: {
              "0": "parent data",
            },
            actionData: {
              "0": "parent action",
            },
            errors: {
              "0-0": new Error("Kaboom 💥"),
            },
          },
        });

        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let data = useLoaderData();
          let actionData = useActionData();
          let navigation = useNavigation();
          return (
            <div>
              <>{data}</>
              <>{actionData}</>
              <>{navigation.state}</>
              <Outlet />
            </div>
          );
        }

        function ErrorBoundary() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <div>
              parent data
              parent action
              idle
              <p>
                Kaboom 💥
              </p>
            </div>
          </div>"
        `);
      });

      it("renders hydration errors on parent elements", async () => {
        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Comp,
              ErrorBoundary: () => <ErrorBoundary />,
              children: [{ path: "child", Component: Comp }],
            },
          ],
          {
            window: getWindow("/child"),
            hydrationData: {
              loaderData: {},
              actionData: null,
              errors: {
                "0": new Error("Kaboom 💥"),
              },
            },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let data = useLoaderData();
          let actionData = useActionData();
          let navigation = useNavigation();
          return (
            <div>
              <>{data}</>
              <>{actionData}</>
              <>{navigation.state}</>
              <Outlet />
            </div>
          );
        }

        function ErrorBoundary() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Kaboom 💥
            </p>
          </div>"
        `);
      });

      it("renders hydration errors on lazy parent elements with preloading", async () => {
        let routes: RouteObject[] = [
          {
            path: "/",
            lazy: async () => ({
              Component: Comp,
              ErrorBoundary: () => <ErrorBoundary />,
            }),
            children: [{ path: "child", Component: Comp }],
          },
        ];

        let lazyMatches = matchRoutes(routes, { pathname: "/child" })?.filter(
          (m) => m.route.lazy,
        );

        if (lazyMatches && lazyMatches?.length > 0) {
          await Promise.all(
            lazyMatches.map(async (m) => {
              let routeModule = await (m.route.lazy as Function)();
              Object.assign(m.route, { ...routeModule, lazy: undefined });
            }),
          );
        }

        let router = createTestRouter(routes, {
          window: getWindow("/child"),
          hydrationData: {
            loaderData: {},
            actionData: null,
            errors: {
              "0": new Error("Kaboom 💥"),
            },
          },
        });

        let { container } = render(<RouterProvider router={router} />);

        function Comp() {
          let data = useLoaderData();
          let actionData = useActionData();
          let navigation = useNavigation();
          return (
            <div>
              <>{data}</>
              <>{actionData}</>
              <>{navigation.state}</>
              <Outlet />
            </div>
          );
        }

        function ErrorBoundary() {
          let error = useRouteError() as Error;
          return <p>{error.message}</p>;
        }

        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Kaboom 💥
            </p>
          </div>"
        `);
      });

      it("renders navigation errors on leaf elements", async () => {
        let fooDefer = createDeferred();
        let barDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              children: [
                {
                  path: "foo",
                  loader: () => fooDefer.promise,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>Foo:{data.message}</h1>;
                  },
                  ErrorBoundary: () => <FooError />,
                },
                {
                  path: "bar",
                  loader: () => barDefer.promise,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>Bar:{data.message}</h1>;
                  },
                  ErrorBoundary: () => <BarError />,
                },
              ],
            },
          ],
          {
            window: getWindow("/foo"),
            hydrationData: {
              loaderData: {
                "0-0": {
                  message: "hydrated from foo",
                },
              },
            },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigation = useNavigation();
          return (
            <div>
              <Link to="/foo">Link to Foo</Link>
              <Link to="/bar">Link to Bar</Link>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }
        function FooError() {
          let error = useRouteError() as Error;
          return <p>Foo Error:{error.message}</p>;
        }
        function BarError() {
          let error = useRouteError() as Error;
          return <p>Bar Error:{error.message}</p>;
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Foo:
                hydrated from foo
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Link to Bar"));
        barDefer.reject(new Error("Kaboom!"));
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Bar Error:
                Kaboom!
              </p>
            </div>"
          `);

        fireEvent.click(screen.getByText("Link to Foo"));
        fooDefer.reject(new Error("Kaboom!"));
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Foo Error:
                Kaboom!
              </p>
            </div>"
          `);
      });

      it("renders navigation errors on parent elements", async () => {
        let fooDefer = createDeferred();
        let barDefer = createDeferred();

        let router = createTestRouter(
          [
            {
              path: "/",
              Component: Layout,
              ErrorBoundary: () => <LayoutError />,
              children: [
                {
                  path: "foo",
                  loader: () => fooDefer.promise,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>Foo:{data.message}</h1>;
                  },
                  ErrorBoundary: () => <FooError />,
                },
                {
                  path: "bar",
                  loader: () => barDefer.promise,
                  Component: () => {
                    let data = useLoaderData() as { message: string };
                    return <h1>Bar:{data.message}</h1>;
                  },
                },
              ],
            },
          ],
          {
            window: getWindow("/foo"),
            hydrationData: {
              loaderData: {
                "0-0": {
                  message: "hydrated from foo",
                },
              },
            },
          },
        );
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigation = useNavigation();
          return (
            <div>
              <Link to="/foo">Link to Foo</Link>
              <Link to="/bar">Link to Bar</Link>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }
        function LayoutError() {
          let error = useRouteError() as Error;
          return <p>Layout Error:{error.message}</p>;
        }
        function FooError() {
          let error = useRouteError() as Error;
          return <p>Foo Error:{error.message}</p>;
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Foo:
                hydrated from foo
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Link to Bar"));
        barDefer.reject(new Error("Kaboom!"));
        await waitFor(() => screen.getByText("Layout Error:Kaboom!"));
        expect(getHtml(container)).toMatchInlineSnapshot(`
          "<div>
            <p>
              Layout Error:
              Kaboom!
            </p>
          </div>"
        `);
      });

      // This test ensures that when manual routes are used, we add hasErrorBoundary
      it("renders navigation errors on leaf elements (when using manual route objects)", async () => {
        let barDefer = createDeferred();

        let routes = [
          {
            path: "/",
            Component: Layout,
            children: [
              {
                path: "foo",
                Component: () => <h1>Foo</h1>,
              },
              {
                path: "bar",
                loader: () => barDefer.promise,
                Component: () => {
                  let data = useLoaderData() as { message: string };
                  return <h1>Bar:{data.message}</h1>;
                },
                ErrorBoundary: () => <BarError />,
              },
            ],
          },
        ];

        let router = createTestRouter(routes, { window: getWindow("/foo") });
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigation = useNavigation();
          return (
            <div>
              <Link to="/bar">Link to Bar</Link>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }
        function BarError() {
          let error = useRouteError() as Error;
          return <p>Bar Error:{error.message}</p>;
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Foo
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Link to Bar"));
        barDefer.reject(new Error("Kaboom!"));
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Bar Error:
                Kaboom!
              </p>
            </div>"
          `);
      });

      // This test ensures that when manual routes are used, we add hasErrorBoundary
      it("renders navigation errors on lazy leaf elements (when using manual route objects)", async () => {
        let lazyRouteModule = {
          loader: () => barDefer.promise,
          Component: Bar,
          ErrorBoundary: BarError,
        };
        let lazyDefer = createDeferred<typeof lazyRouteModule>();
        let barDefer = createDeferred();

        let routes: RouteObject[] = [
          {
            path: "/",
            Component: Layout,
            children: [
              {
                path: "foo",
                Component: () => <h1>Foo</h1>,
              },
              {
                path: "bar",
                lazy: () => lazyDefer.promise,
              },
            ],
          },
        ];

        let router = createTestRouter(routes, { window: getWindow("/foo") });
        let { container } = render(<RouterProvider router={router} />);

        function Layout() {
          let navigation = useNavigation();
          return (
            <div>
              <Link to="/bar">Link to Bar</Link>
              <div id="output">
                <p>{navigation.state}</p>
                <Outlet />
              </div>
            </div>
          );
        }

        function Bar() {
          let data = useLoaderData() as { message: string };
          return <h1>Bar:{data.message}</h1>;
        }
        function BarError() {
          let error = useRouteError() as Error;
          return <p>Bar Error:{error.message}</p>;
        }

        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <h1>
                Foo
              </h1>
            </div>"
          `);

        fireEvent.click(screen.getByText("Link to Bar"));
        await lazyDefer.resolve(lazyRouteModule);
        barDefer.reject(new Error("Kaboom!"));
        await waitFor(() => screen.getByText("idle"));
        expect(getHtml(container.querySelector("#output")!))
          .toMatchInlineSnapshot(`
            "<div
              id="output"
            >
              <p>
                idle
              </p>
              <p>
                Bar Error:
                Kaboom!
              </p>
            </div>"
          `);
      });
    });

    describe("view transitions", () => {
      it("applies view transitions to navigations when opted in", async () => {
        let testWindow = getWindow("/");
        let spy = jest.fn((cb) => {
          cb();
          return {
            ready: Promise.resolve(),
            finished: Promise.resolve(),
            updateCallbackDone: Promise.resolve(),
            skipTransition: () => {},
          };
        });
        testWindow.document.startViewTransition = spy;

        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return (
                  <div>
                    <Link to="/a">/a</Link>
                    <Link to="/b" viewTransition>
                      /b
                    </Link>
                    <Form action="/c">
                      <button type="submit">/c</button>
                    </Form>
                    <Form action="/d" viewTransition>
                      <button type="submit">/d</button>
                    </Form>
                    <Outlet />
                  </div>
                );
              },
              children: [
                {
                  index: true,
                  Component: () => <h1>Home</h1>,
                },
                {
                  path: "a",
                  Component: () => <h1>A</h1>,
                },
                {
                  path: "b",
                  Component: () => <h1>B</h1>,
                },
                {
                  path: "c",
                  action: () => null,
                  Component: () => <h1>C</h1>,
                },
                {
                  path: "d",
                  action: () => null,
                  Component: () => <h1>D</h1>,
                },
              ],
            },
          ],
          { window: testWindow },
        );
        render(<RouterProvider router={router} />);

        expect(screen.getByText("Home")).toBeDefined();
        fireEvent.click(screen.getByText("/a"));
        await waitFor(() => screen.getByText("A"));
        expect(spy).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("/b"));
        await waitFor(() => screen.getByText("B"));
        expect(spy).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByText("/c"));
        await waitFor(() => screen.getByText("C"));
        expect(spy).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByText("/d"));
        await waitFor(() => screen.getByText("D"));
        expect(spy).toHaveBeenCalledTimes(2);
      });

      it("Does not cause extra re-renders due to ViewTransitionContext updates", async () => {
        let testWindow = getWindow("/");
        testWindow.document.startViewTransition = (cb) => {
          cb();
          return {
            ready: Promise.resolve(),
            finished: Promise.resolve(),
            updateCallbackDone: Promise.resolve(),
            skipTransition: () => {},
          };
        };

        let renders: [Location, Navigation][] = [];
        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return (
                  <>
                    <Link to="/page" viewTransition>
                      /page
                    </Link>
                    <Outlet />
                  </>
                );
              },
              children: [
                {
                  index: true,
                  async loader() {
                    await tick();
                    return "INDEX";
                  },
                  Component() {
                    renders.push([useLocation(), useNavigation()]);
                    return <h1>{useLoaderData()}</h1>;
                  },
                },
                {
                  path: "page",
                  async loader() {
                    await tick();
                    return "PAGE";
                  },
                  Component() {
                    renders.push([useLocation(), useNavigation()]);
                    return <h1>{useLoaderData()}</h1>;
                  },
                },
              ],
            },
          ],
          { window: testWindow },
        );
        render(<RouterProvider router={router} />);
        await waitFor(() => screen.getByText("INDEX"));

        renders = [];
        fireEvent.click(screen.getByText("/page"));
        await waitFor(() => screen.getByText("PAGE"));

        expect(renders).toMatchObject([
          // Re-render of current location with navigation.state = "loading"
          [
            { pathname: "/" },
            {
              state: "loading",
              location: { pathname: "/page" },
            },
          ],
          // Render of new location with navigation.state = "idle"
          [{ pathname: "/page" }, { state: "idle" }],
        ]);
      });

      describe("skipped by the browser", () => {
        // When the browser skips a view transition, it still runs the update
        // callback, rejects `ready` with the skip reason, and fulfills
        // `updateCallbackDone` and `finished` once the callback is done.
        // The messages are Chromium's.
        function skippedViewTransition(
          reason: DOMException,
          ready?: Promise<void>,
        ) {
          return (update: () => unknown) => {
            let updateCallbackDone = Promise.resolve()
              .then(() => update())
              .then(() => undefined);
            return {
              ready: ready ?? Promise.reject(reason),
              updateCallbackDone,
              finished: updateCallbackDone.then(() => undefined),
              skipTransition: () => {},
            };
          };
        }

        let documentHidden = new DOMException(
          "Transition was aborted because of invalid state. Document hidden",
          "InvalidStateError",
        );
        let skippedByNewerTransition = new DOMException(
          "Transition was skipped. New ViewTransition started",
          "AbortError",
        );

        // Jest fails the test if `ready`'s rejection goes unhandled
        async function navigateWithSkippedViewTransition({
          reason,
          visibilityState,
          flushSync,
          ready,
        }: {
          reason: DOMException;
          visibilityState: DocumentVisibilityState;
          flushSync: boolean;
          ready?: Promise<void>;
        }) {
          let testWindow = getWindow("/");
          Object.defineProperty(testWindow.document, "visibilityState", {
            configurable: true,
            get: () => visibilityState,
          });
          testWindow.document.startViewTransition = skippedViewTransition(
            reason,
            ready,
          ) as unknown as Document["startViewTransition"];
          let transitioningToPage: boolean[] = [];
          let router = createTestRouter(
            [
              {
                path: "/",
                Component() {
                  transitioningToPage.push(useViewTransitionState("/page"));
                  return <Outlet />;
                },
                children: [
                  { index: true, Component: () => <h1>Home</h1> },
                  { path: "page", Component: () => <h1>Page</h1> },
                ],
              },
            ],
            { window: testWindow },
          );
          render(<DOMRouterProvider router={router} />);
          await act(() =>
            router.navigate("/page", { viewTransition: true, flushSync }),
          );
          await waitFor(() => screen.getByText("Page"));
          await waitFor(() => expect(transitioningToPage.at(-1)).toBe(false));
          // Unhandled rejections are reported after the microtask queue drains
          await new Promise((resolve) => setTimeout(resolve, 0));
          return transitioningToPage;
        }

        it("handles a transition skipped in a hidden document", async () => {
          let transitioningToPage = await navigateWithSkippedViewTransition({
            reason: documentHidden,
            visibilityState: "hidden",
            flushSync: false,
          });
          expect(transitioningToPage).toContain(true);
          expect(transitioningToPage.at(-1)).toBe(false);
        });

        it("handles a flushSync transition skipped in a hidden document", async () => {
          let transitioningToPage = await navigateWithSkippedViewTransition({
            reason: documentHidden,
            visibilityState: "hidden",
            flushSync: true,
          });
          expect(transitioningToPage).toContain(true);
          expect(transitioningToPage.at(-1)).toBe(false);
        });

        it("handles a transition skipped by a newer transition", async () => {
          let transitioningToPage = await navigateWithSkippedViewTransition({
            reason: skippedByNewerTransition,
            visibilityState: "visible",
            flushSync: false,
          });
          expect(transitioningToPage.at(-1)).toBe(false);
        });

        it.each([false, true])(
          "rethrows unexpected ready rejections in a visible document (flushSync: %s)",
          async (flushSync) => {
            let reason = new DOMException(
              "Duplicate view-transition-name",
              "InvalidStateError",
            );
            let ready = Promise.reject<void>(reason);
            let catchReady = ready.catch.bind(ready);
            let handledReady: Promise<unknown> | undefined;
            jest.spyOn(ready, "catch").mockImplementation((onRejected) => {
              let result = catchReady(onRejected);
              handledReady = result;
              // Observe the expected rejection immediately so Jest does not
              // report it as an unhandled rejection before the assertion.
              result.catch(() => {});
              return result;
            });

            await navigateWithSkippedViewTransition({
              reason,
              visibilityState: "visible",
              flushSync,
              ready,
            });

            expect(handledReady).toBeDefined();
            await expect(handledReady).rejects.toBe(reason);
          },
        );
      });
    });

    describe("descendant <Routes> NavigateOptions", () => {
      it("navigator.push preserves explicit state and push intent", async () => {
        function Navigate() {
          let { navigator } = React.useContext(NavigationContext);
          return (
            <button
              onClick={() =>
                navigator.push("/target", "explicit", {
                  replace: true,
                  state: "fallback",
                })
              }
            >
              Navigate
            </button>
          );
        }

        let router = createTestRouter(
          [
            { path: "/", Component: Navigate },
            { path: "/target", element: <h1>Target</h1> },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Navigate"));
        await screen.findByText("Target");
        expect(router.state.historyAction).toBe("PUSH");
        expect(router.state.location.state).toBe("explicit");
      });

      it("navigator.push falls back to options state with replace false", async () => {
        function Navigate() {
          let { navigator } = React.useContext(NavigationContext);
          return (
            <button
              onClick={() =>
                navigator.push("/target", undefined, {
                  replace: false,
                  state: "fallback",
                })
              }
            >
              Navigate
            </button>
          );
        }

        let router = createTestRouter(
          [
            { path: "/", Component: Navigate },
            { path: "/target", element: <h1>Target</h1> },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Navigate"));
        await screen.findByText("Target");
        expect(router.state.historyAction).toBe("PUSH");
        expect(router.state.location.state).toBe("fallback");
      });

      it("navigator.replace preserves explicit null state and replace intent", async () => {
        function Navigate() {
          let { navigator } = React.useContext(NavigationContext);
          return (
            <button
              onClick={() =>
                navigator.replace("/target", null, {
                  replace: false,
                  state: "fallback",
                })
              }
            >
              Navigate
            </button>
          );
        }

        let router = createTestRouter(
          [
            { path: "/", Component: Navigate },
            { path: "/target", element: <h1>Target</h1> },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Navigate"));
        await screen.findByText("Target");
        expect(router.state.historyAction).toBe("REPLACE");
        expect(router.state.location.state).toBe(null);
      });

      it("navigator.replace falls back to options state", async () => {
        function Navigate() {
          let { navigator } = React.useContext(NavigationContext);
          return (
            <button
              onClick={() =>
                navigator.replace("/target", undefined, { state: "fallback" })
              }
            >
              Navigate
            </button>
          );
        }

        let router = createTestRouter(
          [
            { path: "/", Component: Navigate },
            { path: "/target", element: <h1>Target</h1> },
          ],
          { window: getWindow("/") },
        );
        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByText("Navigate"));
        await screen.findByText("Target");
        expect(router.state.historyAction).toBe("REPLACE");
        expect(router.state.location.state).toBe("fallback");
      });

      it("forwards navigation options from descendant Link, useNavigate, and useSearchParams", async () => {
        let loaderCalls = 0;
        let testWindow = getWindow("/gallery");
        let startViewTransition = jest.fn((cb: () => void) => {
          cb();
          return {
            ready: Promise.resolve(),
            finished: Promise.resolve(),
            updateCallbackDone: Promise.resolve(),
            skipTransition: jest.fn(),
          };
        });
        testWindow.document.startViewTransition =
          startViewTransition as unknown as Document["startViewTransition"];

        let flushSync = jest.fn(<R,>(fn: () => R): R => fn());

        function GalleryShell() {
          return (
            <Routes>
              <Route index element={<GallerySubRoute />} />
              <Route path="details" element={<h1>Details</h1>} />
            </Routes>
          );
        }

        function GallerySubRoute() {
          let navigate = useNavigate();
          let location = useLocation();
          let [, setSearchParams] = useSearchParams();
          return (
            <div>
              <p id="search">{location.search || "none"}</p>
              <Link
                to="/gallery?photo=1"
                mask="/images/1"
                defaultShouldRevalidate={false}
              >
                Open Photo 1
              </Link>
              <button
                onClick={() =>
                  navigate("/gallery?photo=2", {
                    replace: true,
                    state: { source: "navigate" },
                    mask: "/images/2",
                    defaultShouldRevalidate: false,
                    flushSync: true,
                  })
                }
              >
                Replace Photo 2
              </button>
              <button
                onClick={() =>
                  setSearchParams(
                    { photo: "3" },
                    {
                      replace: false,
                      state: { source: "search" },
                      mask: "/images/3",
                      defaultShouldRevalidate: false,
                    },
                  )
                }
              >
                Search Photo 3
              </button>
              <Link to="details" viewTransition>
                View Details
              </Link>
            </div>
          );
        }

        let router = createTestRouter(
          [
            {
              id: "gallery",
              path: "/gallery/*",
              loader() {
                loaderCalls += 1;
                return { count: loaderCalls };
              },
              Component: GalleryShell,
            },
          ],
          {
            window: testWindow,
            hydrationData: { loaderData: { gallery: { count: 0 } } },
          },
        );

        render(<RouterProvider router={router} flushSync={flushSync} />);

        fireEvent.click(screen.getByText("Open Photo 1"));
        await waitFor(() => expect(screen.getByText("?photo=1")).toBeDefined());
        expect(loaderCalls).toBe(0);
        expect(router.state.location.mask).toEqual({
          pathname: "/images/1",
          search: "",
          hash: "",
        });
        assertLocation(testWindow, "/images/1");

        fireEvent.click(screen.getByText("Replace Photo 2"));
        await waitFor(() => expect(screen.getByText("?photo=2")).toBeDefined());
        expect(loaderCalls).toBe(0);
        expect(flushSync).toHaveBeenCalled();
        expect(router.state.historyAction).toBe("REPLACE");
        expect(router.state.location.state).toEqual({ source: "navigate" });
        expect(router.state.location.mask).toEqual({
          pathname: "/images/2",
          search: "",
          hash: "",
        });
        assertLocation(testWindow, "/images/2");

        fireEvent.click(screen.getByText("Search Photo 3"));
        await screen.findByText("?photo=3");
        expect(loaderCalls).toBe(0);
        expect(router.state.historyAction).toBe("PUSH");
        expect(router.state.location.state).toEqual({ source: "search" });
        assertLocation(testWindow, "/images/3");

        fireEvent.click(screen.getByText("View Details"));
        await waitFor(() => expect(screen.getByText("Details")).toBeDefined());
        expect(startViewTransition).toHaveBeenCalledTimes(1);
      });
    });

    if (name === "<DataBrowserRouter>") {
      describe("DataBrowserRouter-only tests", () => {
        it("is defensive against double slash URLs in window.location", async () => {
          let testWindow = getWindow("http://localhost//");
          let router = createTestRouter(
            [
              {
                path: "*",
                Component() {
                  return <Link to="/page">Go to Page</Link>;
                },
              },
              {
                path: "/page",
                Component() {
                  return <h1>Worked!</h1>;
                },
              },
            ],
            {
              window: testWindow,
            },
          );
          render(<RouterProvider router={router} />);
          expect(testWindow.location.pathname).toBe("//");
          expect(router.state.location.pathname).toBe("//");

          fireEvent.click(screen.getByText("Go to Page"));
          await waitFor(() => screen.getByText("Worked!"));
          expect(testWindow.location.pathname).toBe("/page");
          expect(router.state.location.pathname).toBe("/page");
        });
      });

      it("handles different-origin absolute redirect URLs", async () => {
        let testWindow = getWindow("http://localhost/");

        // jsdom is making more and more properties non-configurable, so we inject
        // our own jest-friendly window
        testWindow = {
          ...testWindow,
          addEventListener: testWindow.addEventListener.bind(testWindow),
          location: {
            ...testWindow.location,
            assign: jest.fn(),
            replace: jest.fn(),
          },
        };

        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return <Link to="/page">Go to Page</Link>;
              },
            },
            {
              path: "/page",
              loader() {
                return redirect("http://otherhost/parent");
              },
              Component() {
                return null;
              },
            },
          ],
          {
            window: testWindow,
          },
        );

        await router.navigate("/page");
        expect(testWindow.location.assign).toHaveBeenCalledWith(
          "http://otherhost/parent",
        );
      });

      it("handles different-origin protocol-less absolute redirect URLs", async () => {
        let testWindow = getWindow("http://localhost/");

        // jsdom is making more and more properties non-configurable, so we inject
        // our own jest-friendly window
        testWindow = {
          ...testWindow,
          addEventListener: testWindow.addEventListener.bind(testWindow),
          location: {
            ...testWindow.location,
            assign: jest.fn(),
            replace: jest.fn(),
          },
        };

        let router = createTestRouter(
          [
            {
              path: "/",
              Component() {
                return <Link to="/page">Go to Page</Link>;
              },
            },
            {
              path: "/page",
              loader() {
                return redirect("//otherhost/parent");
              },
              Component() {
                return null;
              },
            },
          ],
          {
            window: testWindow,
          },
        );

        await router.navigate("/page");
        expect(testWindow.location.assign).toHaveBeenCalledWith(
          "//otherhost/parent",
        );
      });
    }
  });
}
