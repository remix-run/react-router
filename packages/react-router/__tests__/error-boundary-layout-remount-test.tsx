import "@testing-library/jest-dom";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import {
  createMemoryRouter,
  Outlet,
  RouterProvider,
  useFetcher,
  useMatches,
  useOutlet,
  useParams,
  useRevalidator,
  useRouteError,
  useRouteLoaderData,
} from "../index";

describe("RenderErrorBoundary", () => {
  it("keeps ancestor layouts mounted when a data error surfaces", async () => {
    let mountCount = 0;

    function Layout({ children }: { children: React.ReactNode }) {
      React.useEffect(() => {
        mountCount += 1;
      }, []);
      return (
        <div>
          <h1>Layout</h1>
          {children}
        </div>
      );
    }

    let router = createMemoryRouter([
      {
        path: "/",
        element: (
          <Layout>
            <Outlet />
          </Layout>
        ),
        errorElement: (
          <Layout>
            <p>Error!</p>
          </Layout>
        ),
        children: [
          { index: true, element: <h2>Home</h2> },
          {
            path: "bad",
            loader() {
              throw new Error("Kaboom!");
            },
            element: <h2>Bad</h2>,
          },
        ],
      },
    ]);
    render(<RouterProvider router={router} />);

    await waitFor(() => screen.getByText("Home"));
    expect(mountCount).toBe(1);

    await act(async () => {
      await router.navigate("/bad");
    });
    await waitFor(() => screen.getByText("Error!"));
    expect(mountCount).toBe(1);

    await act(async () => {
      await router.navigate("/");
    });
    await waitFor(() => screen.getByText("Home"));
    expect(mountCount).toBe(1);
  });

  describe("handles falsy data errors without bypassing ErrorBoundary or remounting", () => {
    for (const [label, value] of [
      ["null", null],
      ["empty string", ""],
      ["zero", 0],
      ["false", false],
      ["NaN", NaN],
    ] as const) {
      it(`handles thrown ${label}`, async () => {
        let mountCount = 0;
        let seenError: unknown = Symbol("unset");

        function Layout({ children }: { children: React.ReactNode }) {
          React.useEffect(() => {
            mountCount += 1;
          }, []);
          return <div>{children}</div>;
        }

        function Boundary() {
          seenError = useRouteError();
          return <p>Boundary:{String(seenError)}</p>;
        }

        let router = createMemoryRouter([
          {
            id: "root",
            path: "/",
            element: (
              <Layout>
                <Outlet />
              </Layout>
            ),
            errorElement: (
              <Layout>
                <Boundary />
              </Layout>
            ),
            children: [
              { index: true, element: <h2>Home</h2> },
              {
                path: "bad",
                loader() {
                  throw value;
                },
                element: <h2>Bad</h2>,
              },
            ],
          },
        ]);

        render(<RouterProvider router={router} />);
        await waitFor(() => screen.getByText("Home"));
        expect(mountCount).toBe(1);

        await act(async () => {
          await router.navigate("/bad");
        });
        await waitFor(() => screen.getByText(`Boundary:${String(value)}`));
        expect(Object.is(seenError, value)).toBe(true);
        expect(mountCount).toBe(1);
      });
    }
  });

  it("keeps root layout mounted from HydrateFallback to data error", async () => {
    let mountCount = 0;
    let rejectLoader!: (err: Error) => void;

    function Layout({ children }: { children: React.ReactNode }) {
      React.useEffect(() => {
        mountCount += 1;
      }, []);
      return <div>{children}</div>;
    }

    let router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader() {
            return new Promise((_res, rej) => {
              rejectLoader = rej;
            });
          },
          element: (
            <Layout>
              <h2>Loaded</h2>
            </Layout>
          ),
          hydrateFallbackElement: (
            <Layout>
              <h2>Hydrating...</h2>
            </Layout>
          ),
          errorElement: (
            <Layout>
              <h2>Hydration Error</h2>
            </Layout>
          ),
        },
      ],
      {
        hydrationData: { loaderData: {} },
      },
    );

    render(<RouterProvider router={router} />);
    await waitFor(() => screen.getByText("Hydrating..."));
    expect(mountCount).toBe(1);

    await act(async () => {
      rejectLoader(new Error("Hydration loader boom"));
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => screen.getByText("Hydration Error"));
    expect(mountCount).toBe(1);
  });

  it("keeps ancestor layouts mounted across revalidation recovery", async () => {
    let mountCount = 0;
    let shouldFail = true;

    function Layout({ children }: { children: React.ReactNode }) {
      React.useEffect(() => {
        mountCount += 1;
      }, []);
      return <div>{children}</div>;
    }

    function Boundary() {
      let { revalidate } = useRevalidator();
      let error = useRouteError() as Error;
      return (
        <div>
          <p>Err: {error.message}</p>
          <button onClick={() => revalidate()}>Retry</button>
        </div>
      );
    }

    let router = createMemoryRouter([
      {
        id: "root",
        path: "/",
        element: (
          <Layout>
            <Outlet />
          </Layout>
        ),
        errorElement: (
          <Layout>
            <Boundary />
          </Layout>
        ),
        children: [
          { index: true, element: <h2>Home</h2> },
          {
            path: "flaky",
            loader() {
              if (shouldFail) {
                shouldFail = false;
                throw new Error("Transient");
              }
              return "ok";
            },
            element: <h2>Recovered!</h2>,
          },
        ],
      },
    ]);

    render(<RouterProvider router={router} />);
    await waitFor(() => screen.getByText("Home"));
    expect(mountCount).toBe(1);

    await act(async () => {
      await router.navigate("/flaky");
    });
    await waitFor(() => screen.getByText("Err: Transient"));
    expect(mountCount).toBe(1);

    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => screen.getByText("Recovered!"));
    expect(mountCount).toBe(1);
  });

  it("keeps ancestor layouts mounted when a fetcher action clears router errors without a location change", async () => {
    let mountCount = 0;
    let shouldFail = true;

    function Layout({ children }: { children: React.ReactNode }) {
      let fetcher = useFetcher();
      React.useEffect(() => {
        mountCount += 1;
      }, []);
      return (
        <div>
          <button
            onClick={() => fetcher.submit({}, { method: "post", action: "/" })}
          >
            Submit Fetcher
          </button>
          {fetcher.data ? <p>Fetcher:{fetcher.data}</p> : null}
          {children}
        </div>
      );
    }

    function Boundary() {
      let error = useRouteError() as Error;
      return <p>Err: {error.message}</p>;
    }

    let router = createMemoryRouter([
      {
        id: "root",
        path: "/",
        action() {
          return "Subscribed!";
        },
        element: (
          <Layout>
            <Outlet />
          </Layout>
        ),
        errorElement: (
          <Layout>
            <Boundary />
          </Layout>
        ),
        children: [
          { index: true, element: <h2>Home</h2> },
          {
            path: "flaky",
            loader() {
              if (shouldFail) {
                shouldFail = false;
                throw new Error("Transient");
              }
              return "ok";
            },
            element: <h2>Recovered!</h2>,
          },
        ],
      },
    ]);

    render(<RouterProvider router={router} />);
    await waitFor(() => screen.getByText("Home"));
    expect(mountCount).toBe(1);

    await act(async () => {
      await router.navigate("/flaky");
    });
    await waitFor(() => screen.getByText("Err: Transient"));
    expect(mountCount).toBe(1);

    fireEvent.click(screen.getByText("Submit Fetcher"));
    await waitFor(() => screen.getByText("Fetcher:Subscribed!"));
    expect(router.state.errors).toBeNull();
    expect(screen.getByText("Err: Transient")).toBeInTheDocument();
    expect(mountCount).toBe(1);

    await act(async () => {
      await router.navigate("/");
    });
    await waitFor(() => screen.getByText("Home"));
    expect(mountCount).toBe(1);
  });

  it("keeps layouts mounted across nested boundaries and bubbles to root", async () => {
    let rootMounts = 0;
    let childLayoutMounts = 0;

    function RootLayout({ children }: { children: React.ReactNode }) {
      React.useEffect(() => {
        rootMounts += 1;
      }, []);
      return <div>{children}</div>;
    }

    function ChildShell({ children }: { children: React.ReactNode }) {
      React.useEffect(() => {
        childLayoutMounts += 1;
      }, []);
      return <section>{children}</section>;
    }

    let router = createMemoryRouter([
      {
        id: "root",
        path: "/",
        element: (
          <RootLayout>
            <Outlet />
          </RootLayout>
        ),
        errorElement: (
          <RootLayout>
            <p>Root Error</p>
          </RootLayout>
        ),
        children: [
          { index: true, element: <h2>Home</h2> },
          {
            id: "section",
            path: "section",
            element: (
              <ChildShell>
                <Outlet />
              </ChildShell>
            ),
            errorElement: (
              <ChildShell>
                <p>Section Error</p>
              </ChildShell>
            ),
            children: [
              { index: true, element: <h3>Section OK</h3> },
              {
                path: "bad",
                loader() {
                  throw new Error("Section loader boom");
                },
                element: <h3>Never</h3>,
              },
            ],
          },
          {
            path: "root-bad",
            loader() {
              throw new Error("Root loader boom");
            },
            element: <h3>Never</h3>,
          },
        ],
      },
    ]);

    render(<RouterProvider router={router} />);
    await waitFor(() => screen.getByText("Home"));
    expect(rootMounts).toBe(1);

    await act(async () => {
      await router.navigate("/section");
    });
    await waitFor(() => screen.getByText("Section OK"));
    expect(rootMounts).toBe(1);
    expect(childLayoutMounts).toBe(1);

    await act(async () => {
      await router.navigate("/section/bad");
    });
    await waitFor(() => screen.getByText("Section Error"));
    expect(rootMounts).toBe(1);
    expect(childLayoutMounts).toBe(1);

    await act(async () => {
      await router.navigate("/root-bad");
    });
    await waitFor(() => screen.getByText("Root Error"));
    expect(rootMounts).toBe(1);

    await act(async () => {
      await router.navigate("/");
    });
    await waitFor(() => screen.getByText("Home"));
    expect(rootMounts).toBe(1);
  });

  it("provides expected route hooks inside ErrorBoundary and returns undefined from useRouteError on happy path", async () => {
    let layoutErrors: unknown[] = [];
    let boundarySnapshot: any = null;

    function Layout({ children }: { children: React.ReactNode }) {
      layoutErrors.push(useRouteError());
      return <div>{children}</div>;
    }

    function Boundary() {
      boundarySnapshot = {
        error: useRouteError(),
        matches: useMatches().map((m) => m.id),
        params: useParams(),
        outlet: useOutlet(),
        rootLoaderData: useRouteLoaderData("root"),
      };
      return <p>Error boundary</p>;
    }

    let router = createMemoryRouter([
      {
        id: "root",
        path: "/",
        loader: () => "root-data",
        element: (
          <Layout>
            <Outlet />
          </Layout>
        ),
        children: [
          { index: true, element: <h2>Home</h2> },
          {
            id: "item",
            path: "items/:id",
            loader() {
              throw new Error("Item failed");
            },
            element: <Outlet />,
            errorElement: <Boundary />,
            children: [{ id: "leaf", path: "details", element: <p>Leaf</p> }],
          },
        ],
      },
    ]);

    render(<RouterProvider router={router} />);
    await waitFor(() => screen.getByText("Home"));
    expect(layoutErrors[layoutErrors.length - 1]).toBeUndefined();

    await act(async () => {
      await router.navigate("/items/42/details");
    });
    await waitFor(() => screen.getByText("Error boundary"));

    expect((boundarySnapshot.error as Error).message).toBe("Item failed");
    expect(boundarySnapshot.matches).toEqual(["root", "item", "leaf"]);
    expect(boundarySnapshot.params).toEqual({ id: "42" });
    expect(boundarySnapshot.outlet).toBeNull();
    expect(boundarySnapshot.rootLoaderData).toBe("root-data");
  });
});
