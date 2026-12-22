import { createStaticHandler } from "react-router";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import * as React from "react";

import {
  createMemoryRouter,
  Link,
  type LinkProps,
  Links,
  NavLink,
  Outlet,
  PrefetchPageLinks,
  RouterProvider,
  Scripts,
} from "../../../index";
import { HydratedRouter } from "../../../lib/dom-export/hydrated-router";
import {
  FrameworkContext,
  usePrefetchBehavior,
} from "../../../lib/dom/ssr/components";
import {
  DataRouterDataContext,
  DataRouterNavigationContext,
  DataRouterStateContext,
} from "../../../lib/context";
import invariant from "../../../lib/dom/ssr/invariant";
import { ServerRouter } from "../../../lib/dom/ssr/server";
import { IDLE_NAVIGATION } from "../../../lib/router/router";
import "@testing-library/jest-dom";
import { mockEntryContext, mockFrameworkContext } from "../../utils/framework";

const setIntentEvents = ["focus", "mouseEnter", "touchStart"] as const;
type PrefetchEventHandlerProps = {
  [Property in `on${Capitalize<(typeof setIntentEvents)[number]>}`]?: Function;
};

function itPrefetchesPageLinks<
  Props extends {
    to: any;
    prefetch?: any;
    unstable_onPrefetch?: any;
  } & PrefetchEventHandlerProps,
>(Component: React.ComponentType<Props>) {
  describe('prefetch="intent"', () => {
    let context = mockFrameworkContext({
      routeModules: { idk: { default: () => null } },
      manifest: {
        routes: {
          idk: {
            hasLoader: true,
            hasAction: false,
            hasErrorBoundary: false,
            id: "idk",
            module: "idk.js",
          },
        },
        entry: { imports: [], module: "" },
        url: "",
        version: "",
      },
    });

    beforeEach(() => {
      jest.useFakeTimers();
    });

    setIntentEvents.forEach((event) => {
      it(`prefetches page links on ${event}`, () => {
        let router;

        act(() => {
          router = createMemoryRouter([
            {
              id: "root",
              path: "/",
              element: (
                <Component {...({ to: "idk", prefetch: "intent" } as Props)} />
              ),
            },
            {
              id: "idk",
              path: "idk",
              loader: () => null,
              element: <h1>idk</h1>,
            },
          ]);
        });

        let { container, unmount } = render(
          <FrameworkContext.Provider value={context}>
            <RouterProvider router={router} />
          </FrameworkContext.Provider>,
        );

        fireEvent[event](container.firstChild);
        act(() => {
          jest.runAllTimers();
        });

        let dataHref = container.ownerDocument
          .querySelector('link[rel="prefetch"][as="fetch"]')
          ?.getAttribute("href");
        expect(dataHref).toBe("/idk.data");
        let moduleHref = container.ownerDocument
          .querySelector('link[rel="modulepreload"]')
          ?.getAttribute("href");
        expect(moduleHref).toBe("idk.js");
        unmount();
      });

      it(`prefetches page links and calls explicit handler on ${event}`, () => {
        let router;
        let ranHandler = false;
        let eventHandler = `on${event[0].toUpperCase()}${event.slice(1)}`;
        act(() => {
          router = createMemoryRouter([
            {
              id: "root",
              path: "/",
              element: (
                <Component
                  {...({
                    to: "idk",
                    prefetch: "intent",
                    [eventHandler]: () => {
                      ranHandler = true;
                    },
                  } as any)}
                />
              ),
            },
            {
              id: "idk",
              path: "idk",
              loader: () => true,
              element: <h1>idk</h1>,
            },
          ]);
        });

        let { container, unmount } = render(
          <FrameworkContext.Provider value={context}>
            <RouterProvider router={router} />
          </FrameworkContext.Provider>,
        );

        fireEvent[event](container.firstChild);
        act(() => {
          jest.runAllTimers();
        });

        expect(
          container.ownerDocument.querySelector("link[rel=prefetch]"),
        ).toBeTruthy();
        expect(ranHandler).toBe(true);
        unmount();
      });

      it(`calls unstable_onPrefetch alongside page link prefetching on ${event}`, () => {
        let router;
        let onPrefetch = jest.fn();

        act(() => {
          router = createMemoryRouter([
            {
              id: "root",
              path: "/",
              element: (
                <Component
                  {...({
                    to: "idk",
                    prefetch: "intent",
                    unstable_onPrefetch: onPrefetch,
                  } as Props)}
                />
              ),
            },
            {
              id: "idk",
              path: "idk",
              loader: () => null,
              element: <h1>idk</h1>,
            },
          ]);
        });

        let { container, unmount } = render(
          <FrameworkContext.Provider value={context}>
            <RouterProvider router={router} />
          </FrameworkContext.Provider>,
        );

        fireEvent[event](container.firstChild);
        expect(onPrefetch).not.toHaveBeenCalled();
        act(() => {
          jest.runAllTimers();
        });

        expect(onPrefetch).toHaveBeenCalledTimes(1);
        expect(
          container.ownerDocument.querySelector(
            'link[rel="prefetch"][as="fetch"]',
          ),
        ).toBeTruthy();
        unmount();
      });
    });
  });
}

function itCallsOnPrefetchWithoutFrameworkContext<
  Props extends {
    to: any;
    prefetch?: any;
    unstable_onPrefetch?: any;
  } & PrefetchEventHandlerProps,
>(Component: React.ComponentType<Props>) {
  describe("unstable_onPrefetch without FrameworkContext", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    function renderLink(props: Props) {
      let router = createMemoryRouter([
        { path: "/", element: <Component {...props} /> },
        { path: "idk", element: <h1>idk</h1> },
      ]);
      let { container, unmount } = render(<RouterProvider router={router} />);
      let link = container.querySelector("a");
      invariant(link, "Expected the link to render");
      return { link, unmount };
    }

    setIntentEvents.forEach((event) => {
      it(`calls unstable_onPrefetch on ${event} after the intent delay`, () => {
        let onPrefetch = jest.fn();
        let { link, unmount } = renderLink({
          to: "idk",
          prefetch: "intent",
          unstable_onPrefetch: onPrefetch,
        } as Props);

        fireEvent[event](link);
        expect(onPrefetch).not.toHaveBeenCalled();
        act(() => {
          jest.runAllTimers();
        });

        expect(onPrefetch).toHaveBeenCalledTimes(1);
        expect(link).toBeInTheDocument();
        unmount();
      });
    });

    it("calls unstable_onPrefetch again each time intent re-triggers", () => {
      let onPrefetch = jest.fn();
      let { link, unmount } = renderLink({
        to: "idk",
        prefetch: "intent",
        unstable_onPrefetch: onPrefetch,
      } as Props);

      fireEvent.mouseEnter(link);
      act(() => {
        jest.runAllTimers();
      });
      fireEvent.mouseLeave(link);
      fireEvent.mouseEnter(link);
      act(() => {
        jest.runAllTimers();
      });

      expect(onPrefetch).toHaveBeenCalledTimes(2);
      unmount();
    });

    it("does not call unstable_onPrefetch when intent ends before the delay", () => {
      let onPrefetch = jest.fn();
      let { link, unmount } = renderLink({
        to: "idk",
        prefetch: "intent",
        unstable_onPrefetch: onPrefetch,
      } as Props);

      fireEvent.mouseEnter(link);
      act(() => {
        jest.advanceTimersByTime(50);
      });
      fireEvent.mouseLeave(link);
      act(() => {
        jest.runAllTimers();
      });

      expect(onPrefetch).not.toHaveBeenCalled();
      unmount();
    });

    it('calls unstable_onPrefetch on mount when prefetch="render"', () => {
      let onPrefetch = jest.fn();
      let { unmount } = renderLink({
        to: "idk",
        prefetch: "render",
        unstable_onPrefetch: onPrefetch,
      } as Props);

      expect(onPrefetch).toHaveBeenCalledTimes(1);
      unmount();
    });

    it('calls unstable_onPrefetch when a prefetch="viewport" link becomes visible', () => {
      let intersect: IntersectionObserverCallback | undefined;
      window.IntersectionObserver = class {
        constructor(callback: IntersectionObserverCallback) {
          intersect = callback;
        }
        observe = jest.fn();
        unobserve = jest.fn();
        disconnect = jest.fn();
        takeRecords = () => [];
        root = null;
        rootMargin = "";
        scrollMargin = "";
        thresholds = [];
      };
      let onPrefetch = jest.fn();
      let { unmount } = renderLink({
        to: "idk",
        prefetch: "viewport",
        unstable_onPrefetch: onPrefetch,
      } as Props);
      expect(onPrefetch).not.toHaveBeenCalled();

      act(() => {
        intersect?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });

      expect(onPrefetch).toHaveBeenCalledTimes(1);
      unmount();
    });

    it('does not call unstable_onPrefetch when prefetch="none"', () => {
      let onPrefetch = jest.fn();
      let { link, unmount } = renderLink({
        to: "idk",
        prefetch: "none",
        unstable_onPrefetch: onPrefetch,
      } as Props);

      fireEvent.mouseEnter(link);
      fireEvent.focus(link);
      act(() => {
        jest.runAllTimers();
      });

      expect(onPrefetch).not.toHaveBeenCalled();
      unmount();
    });
  });
}

function itUpdatesOnPrefetch(Component: React.ComponentType<LinkProps>) {
  let frameworkContext = mockFrameworkContext();
  frameworkContext.routeModules.notes = { default: () => null };
  frameworkContext.manifest.routes.notes = {
    ...frameworkContext.manifest.routes.root,
    id: "notes",
    module: "notes.js",
    hasLoader: true,
  };

  [undefined, frameworkContext].forEach((context) => {
    describe(`unstable_onPrefetch updates in ${context ? "Framework" : "Data"} Mode`, () => {
      let originalObserver: typeof IntersectionObserver;
      let intersect: (isIntersecting: boolean) => void;

      beforeEach(() => {
        jest.useFakeTimers();
        originalObserver = window.IntersectionObserver;
        window.IntersectionObserver = class {
          constructor(callback: IntersectionObserverCallback) {
            intersect = (isIntersecting) =>
              callback([{ isIntersecting } as IntersectionObserverEntry], this);
          }
          observe = jest.fn();
          unobserve = jest.fn();
          disconnect = jest.fn();
          takeRecords = () => [];
          root = null;
          rootMargin = "";
          scrollMargin = "";
          thresholds = [];
        };
      });

      afterEach(() => {
        window.IntersectionObserver = originalObserver;
        jest.useRealTimers();
      });

      function renderLink(props: LinkProps) {
        let PropsContext = React.createContext(props);
        let router = createMemoryRouter([
          {
            path: "/",
            element: (
              <PropsContext.Consumer>
                {(props) => <Component {...props} />}
              </PropsContext.Consumer>
            ),
          },
          { id: "notes", path: "notes/:id", loader: () => null },
        ]);

        function App({ linkProps }: { linkProps: LinkProps }) {
          return (
            <FrameworkContext.Provider value={context}>
              <PropsContext.Provider value={linkProps}>
                <RouterProvider router={router} />
              </PropsContext.Provider>
            </FrameworkContext.Provider>
          );
        }

        let { container, rerender, unmount } = render(
          <App linkProps={props} />,
        );
        let link = container.querySelector("a");
        invariant(link, "Expected the link to render");
        return {
          container,
          link,
          rerender: (linkProps: LinkProps) =>
            rerender(<App linkProps={linkProps} />),
          unmount,
        };
      }

      (["render", "viewport", "intent"] as const).forEach((prefetch) => {
        it(`prefetches the new destination while prefetch="${prefetch}" is active`, () => {
          let onPrefetch = jest.fn();
          function props(id: string): LinkProps {
            return {
              to: `/notes/${id}`,
              prefetch,
              unstable_onPrefetch: () => onPrefetch(id),
            };
          }
          let { container, link, rerender, unmount } = renderLink(props("1"));

          if (prefetch === "viewport") {
            act(() => intersect(true));
          } else if (prefetch === "intent") {
            fireEvent.mouseEnter(link);
            act(() => jest.advanceTimersByTime(100));
          }
          expect(onPrefetch.mock.calls).toEqual([["1"]]);

          // A new inline callback alone must not restart prefetching.
          rerender(props("1"));
          expect(onPrefetch.mock.calls).toEqual([["1"]]);

          rerender(props("2"));
          expect(onPrefetch.mock.calls).toEqual([["1"], ["2"]]);
          expect(container.querySelector("a")).toBe(link);
          expect(
            container.ownerDocument
              .querySelector('link[rel="prefetch"][as="fetch"]')
              ?.getAttribute("href"),
          ).toBe(context ? "/notes/2.data" : undefined);
          if (prefetch === "viewport") {
            act(() => intersect(false));
            act(() => intersect(true));
          }
          expect(onPrefetch.mock.calls).toEqual(
            prefetch === "viewport" ? [["1"], ["2"], ["2"]] : [["1"], ["2"]],
          );
          unmount();
        });
      });

      it("cancels pending intent when prefetch is disabled", () => {
        let onPrefetch = jest.fn();
        let props: LinkProps = {
          to: "/notes/1",
          prefetch: "intent",
          unstable_onPrefetch: onPrefetch,
        };
        let { container, link, rerender, unmount } = renderLink(props);

        fireEvent.mouseEnter(link);
        act(() => jest.advanceTimersByTime(50));
        rerender({ ...props, prefetch: "none" });
        act(() => jest.advanceTimersByTime(100));
        expect(onPrefetch).not.toHaveBeenCalled();
        expect(
          container.ownerDocument.querySelector('link[rel="prefetch"]'),
        ).toBeNull();

        // Re-enabling intent must wait for a new user interaction.
        rerender(props);
        act(() => jest.advanceTimersByTime(100));
        expect(onPrefetch).not.toHaveBeenCalled();
        fireEvent.mouseEnter(link);
        act(() => jest.advanceTimersByTime(100));
        expect(onPrefetch).toHaveBeenCalledTimes(1);

        rerender({ ...props, to: "/notes/2", prefetch: "none" });
        expect(onPrefetch).toHaveBeenCalledTimes(1);
        expect(
          container.ownerDocument.querySelector('link[rel="prefetch"]'),
        ).toBeNull();
        unmount();
      });

      it("uses the latest callback when pending intent completes", () => {
        let initialCallback = jest.fn();
        let latestCallback = jest.fn();
        let props: LinkProps = {
          to: "/notes/1",
          prefetch: "intent",
          unstable_onPrefetch: initialCallback,
        };
        let { link, rerender, unmount } = renderLink(props);

        fireEvent.mouseEnter(link);
        act(() => jest.advanceTimersByTime(50));
        rerender({ ...props, unstable_onPrefetch: latestCallback });
        expect(latestCallback).not.toHaveBeenCalled();
        act(() => jest.advanceTimersByTime(50));
        expect(initialCallback).not.toHaveBeenCalled();
        expect(latestCallback).toHaveBeenCalledTimes(1);
        unmount();
      });
    });
  });
}

describe("<Link />", () => {
  itPrefetchesPageLinks(Link);
  itCallsOnPrefetchWithoutFrameworkContext(Link);
  itUpdatesOnPrefetch(Link);
});

describe("<NavLink />", () => {
  itPrefetchesPageLinks(NavLink);
  itCallsOnPrefetchWithoutFrameworkContext(NavLink);
  itUpdatesOnPrefetch(NavLink);
});

describe("<PrefetchPageLinks />", () => {
  beforeEach(() => {
    jest.useRealTimers();
  });

  async function renderPrefetchLinks(
    crossOrigin?: "anonymous" | "use-credentials",
  ) {
    let context = mockFrameworkContext({
      routeModules: {
        root: { default: () => null },
        about: {
          default: () => null,
          links: () => [
            { rel: "stylesheet", href: "/about.css" },
            {
              rel: "stylesheet",
              href: "/about-credentials.css",
              crossOrigin: "use-credentials",
            },
          ],
        },
      },
      manifest: {
        ...mockFrameworkContext().manifest,
        // Recorded at runtime by `<Links crossOrigin>`
        crossOrigin: "anonymous",
        routes: {
          root: {
            id: "root",
            path: "/",
            module: "root.js",
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
          },
          about: {
            id: "about",
            path: "about",
            module: "about.js",
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
          },
        },
      },
    });
    let router;

    act(() => {
      router = createMemoryRouter([
        {
          id: "root",
          path: "/",
          element: (
            <PrefetchPageLinks page="/about" crossOrigin={crossOrigin} />
          ),
        },
        { id: "about", path: "/about", element: <h1>About</h1> },
      ]);
    });

    let result = render(
      <FrameworkContext.Provider value={context}>
        <RouterProvider router={router} />
      </FrameworkContext.Provider>,
    );

    await waitFor(() =>
      expect(
        result.container.ownerDocument.querySelector(
          "link[rel='prefetch'][as='style']",
        ),
      ).toBeTruthy(),
    );

    return result;
  }

  it("falls back to the <Links> crossOrigin for stylesheet prefetches", async () => {
    let { container, unmount } = await renderPrefetchLinks();

    expect(
      container.ownerDocument.querySelector("link[rel='prefetch'][as='style']"),
    ).toHaveAttribute("crossorigin", "anonymous");
    unmount();
  });

  it("prefers an explicit crossOrigin over the <Links> crossOrigin", async () => {
    let { container, unmount } = await renderPrefetchLinks("use-credentials");

    expect(
      container.ownerDocument.querySelector("link[rel='prefetch'][as='style']"),
    ).toHaveAttribute("crossorigin", "use-credentials");
    unmount();
  });

  it("prefers a link descriptor's crossOrigin over the explicit and <Links> crossOrigin", async () => {
    let { container, unmount } = await renderPrefetchLinks("anonymous");

    expect(
      container.ownerDocument.querySelector(
        "link[rel='prefetch'][href='/about-credentials.css']",
      ),
    ).toHaveAttribute("crossorigin", "use-credentials");
    unmount();
  });
});

describe("<ServerRouter>", () => {
  it("handles empty default export objects from the compiler", async () => {
    let staticHandlerContext = await createStaticHandler([
      {
        id: "root",
        path: "/",
        children: [{ id: "empty", index: true }],
      },
    ]).query(new Request("http://localhost/"));

    invariant(
      !(staticHandlerContext instanceof Response),
      "Expected a context",
    );

    let context = mockEntryContext({
      staticHandlerContext,
      manifest: {
        routes: {
          root: {
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
            id: "root",
            module: "root.js",
            path: "/",
          },
          empty: {
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
            id: "empty",
            module: "empty.js",
            index: true,
            parentId: "root",
          },
        },
        entry: { imports: [], module: "" },
        url: "",
        version: "",
      },
      routeModules: {
        root: {
          default: () => {
            return (
              <>
                <h1>Root</h1>
                <Outlet />
              </>
            );
          },
        },
        empty: { default: {} },
      },
    });

    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error");

    let { container } = render(
      <ServerRouter context={context} url="http://localhost/" />,
    );

    expect(console.warn).toHaveBeenCalledWith(
      'Matched leaf route at location "/" does not have an element or Component. This means it will render an <Outlet /> with a null value by default resulting in an "empty" page.',
    );
    expect(console.error).not.toHaveBeenCalled();
    expect(container.innerHTML).toMatch("<h1>Root</h1>");
  });
});

describe("<HydratedRouter>", () => {
  it("handles empty default export objects from the compiler", async () => {
    let context = mockFrameworkContext({
      manifest: {
        routes: {
          root: {
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
            id: "root",
            module: "root.js",
            path: "/",
          },
          empty: {
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
            id: "empty",
            module: "empty.js",
            index: true,
            parentId: "root",
          },
        },
        entry: { imports: [], module: "" },
        url: "",
        version: "",
      },
      routeModules: {
        root: {
          default: () => {
            return (
              <>
                <h1>Root</h1>
                <Outlet />
              </>
            );
          },
        },
        empty: { default: {} },
      },
    });
    window.__reactRouterContext = context;
    window.__reactRouterRouteModules = context.routeModules;
    window.__reactRouterManifest = context.manifest;
    window.__reactRouterContext!.stream = new ReadableStream({
      start(controller) {
        window.__reactRouterContext!.streamController = controller;
      },
    }).pipeThrough(new TextEncoderStream());
    window.__reactRouterContext!.streamController.enqueue(
      // @ts-expect-error
      '[{"1":2,"6":4,"7":4},"loaderData",{"3":4,"5":4},"root",null,"empty","actionData","errors"]\n',
    );
    window.__reactRouterContext!.streamController.close();

    jest.spyOn(console, "error");
    jest.spyOn(console, "warn").mockImplementation(() => {});

    let container;
    await act(() => {
      container = render(<HydratedRouter />).container;
    });

    expect(console.error).not.toHaveBeenCalled();
    expect(container.innerHTML).toMatch("<h1>Root</h1>");
  });
});

describe("<Links />", () => {
  it("uses the FrameworkContext nonce when one is not provided", () => {
    let context = mockFrameworkContext({
      criticalCss: ".critical { color: red; }",
      nonce: "server-nonce",
    });

    let { container } = render(
      <DataRouterStateContext.Provider value={{ matches: [] } as any}>
        <DataRouterNavigationContext.Provider
          value={{ navigation: IDLE_NAVIGATION, revalidation: "idle" }}
        >
          <DataRouterDataContext.Provider
            value={{ loaderData: {}, actionData: null, errors: null }}
          >
            <FrameworkContext.Provider value={context}>
              <Links />
            </FrameworkContext.Provider>
          </DataRouterDataContext.Provider>
        </DataRouterNavigationContext.Provider>
      </DataRouterStateContext.Provider>,
    );

    let style = container.querySelector("style");
    expect(style).toHaveAttribute("nonce", "server-nonce");
  });

  it("prefers an explicit nonce over the FrameworkContext nonce", () => {
    let context = mockFrameworkContext({
      criticalCss: ".critical { color: red; }",
      nonce: "server-nonce",
    });

    let { container } = render(
      <DataRouterStateContext.Provider value={{ matches: [] } as any}>
        <DataRouterNavigationContext.Provider
          value={{ navigation: IDLE_NAVIGATION, revalidation: "idle" }}
        >
          <DataRouterDataContext.Provider
            value={{ loaderData: {}, actionData: null, errors: null }}
          >
            <FrameworkContext.Provider value={context}>
              <Links nonce="explicit-nonce" />
            </FrameworkContext.Provider>
          </DataRouterDataContext.Provider>
        </DataRouterNavigationContext.Provider>
      </DataRouterStateContext.Provider>,
    );

    let style = container.querySelector("style");
    expect(style).toHaveAttribute("nonce", "explicit-nonce");
  });

  it("renders critical css with nonce", () => {
    let context = mockFrameworkContext({
      criticalCss: ".critical { color: red; }",
    });

    let { container } = render(
      <DataRouterStateContext.Provider value={{ matches: [] } as any}>
        <DataRouterNavigationContext.Provider
          value={{ navigation: IDLE_NAVIGATION, revalidation: "idle" }}
        >
          <DataRouterDataContext.Provider
            value={{ loaderData: {}, actionData: null, errors: null }}
          >
            <FrameworkContext.Provider value={context}>
              <Links nonce="test-nonce" />
            </FrameworkContext.Provider>
          </DataRouterDataContext.Provider>
        </DataRouterNavigationContext.Provider>
      </DataRouterStateContext.Provider>,
    );

    let style = container.querySelector("style");
    expect(style).toHaveAttribute("data-react-router-critical-css");
    expect(style).toHaveAttribute("nonce", "test-nonce");
    expect(style).toHaveTextContent(".critical { color: red; }");
  });

  it("renders critical css object with nonce", () => {
    let context = mockFrameworkContext({
      criticalCss: { rel: "stylesheet", href: "/critical.css" },
    });

    let { container } = render(
      <DataRouterStateContext.Provider value={{ matches: [] } as any}>
        <DataRouterNavigationContext.Provider
          value={{ navigation: IDLE_NAVIGATION, revalidation: "idle" }}
        >
          <DataRouterDataContext.Provider
            value={{ loaderData: {}, actionData: null, errors: null }}
          >
            <FrameworkContext.Provider value={context}>
              <Links nonce="test-nonce" />
            </FrameworkContext.Provider>
          </DataRouterDataContext.Provider>
        </DataRouterNavigationContext.Provider>
      </DataRouterStateContext.Provider>,
    );

    let link = container.querySelector("link[rel='stylesheet']");
    expect(link).toHaveAttribute("data-react-router-critical-css");
    expect(link).toHaveAttribute("href", "/critical.css");
    expect(link).toHaveAttribute("nonce", "test-nonce");
  });

  it("propagates nonce to route links", () => {
    let context = mockFrameworkContext({
      routeModules: {
        root: {
          default: () => null,
          links: () => [{ rel: "stylesheet", href: "/style.css" }],
        },
      },
      manifest: {
        routes: {
          root: {
            id: "root",
            module: "root.js",
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
            hasClientAction: false,
            hasClientLoader: false,
            hasClientMiddleware: false,
            clientActionModule: undefined,
            clientLoaderModule: undefined,
            clientMiddlewareModule: undefined,
            hydrateFallbackModule: undefined,
          },
        },
        entry: { imports: [], module: "" },
        url: "",
        version: "",
      },
    });

    let { container } = render(
      <DataRouterStateContext.Provider
        value={
          {
            matches: [
              {
                route: { id: "root" },
              },
            ],
          } as any
        }
      >
        <DataRouterNavigationContext.Provider
          value={{ navigation: IDLE_NAVIGATION, revalidation: "idle" }}
        >
          <DataRouterDataContext.Provider
            value={{ loaderData: {}, actionData: null, errors: null }}
          >
            <FrameworkContext.Provider value={context}>
              <Links nonce="test-nonce" />
            </FrameworkContext.Provider>
          </DataRouterDataContext.Provider>
        </DataRouterNavigationContext.Provider>
      </DataRouterStateContext.Provider>,
    );

    let link = container.querySelector("link[href='/style.css']");
    expect(link).toHaveAttribute("nonce", "test-nonce");
  });

  it("propagates the FrameworkContext nonce to route links", () => {
    let context = mockFrameworkContext({
      nonce: "server-nonce",
      routeModules: {
        root: {
          default: () => null,
          links: () => [{ rel: "stylesheet", href: "/style.css" }],
        },
      },
      manifest: {
        routes: {
          root: {
            id: "root",
            module: "root.js",
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
            hasClientAction: false,
            hasClientLoader: false,
            hasClientMiddleware: false,
            clientActionModule: undefined,
            clientLoaderModule: undefined,
            clientMiddlewareModule: undefined,
            hydrateFallbackModule: undefined,
          },
        },
        entry: { imports: [], module: "" },
        url: "",
        version: "",
      },
    });

    let { container } = render(
      <DataRouterStateContext.Provider
        value={
          {
            matches: [
              {
                route: { id: "root" },
              },
            ],
          } as any
        }
      >
        <DataRouterNavigationContext.Provider
          value={{ navigation: IDLE_NAVIGATION, revalidation: "idle" }}
        >
          <DataRouterDataContext.Provider
            value={{ loaderData: {}, actionData: null, errors: null }}
          >
            <FrameworkContext.Provider value={context}>
              <Links />
            </FrameworkContext.Provider>
          </DataRouterDataContext.Provider>
        </DataRouterNavigationContext.Provider>
      </DataRouterStateContext.Provider>,
    );

    let link = container.querySelector("link[href='/style.css']");
    expect(link).toHaveAttribute("nonce", "server-nonce");
  });

  it("records crossOrigin on the manifest for client-side stylesheet preloads", () => {
    let context = mockFrameworkContext({
      criticalCss: { rel: "stylesheet", href: "/critical.css" },
    });
    expect(context.manifest.crossOrigin).toBeUndefined();

    function renderLinks(crossOrigin?: "anonymous" | "use-credentials") {
      return (
        <DataRouterStateContext.Provider value={{ matches: [] } as any}>
          <DataRouterDataContext.Provider
            value={{ loaderData: {}, actionData: null, errors: null }}
          >
            <FrameworkContext.Provider value={context}>
              <Links crossOrigin={crossOrigin} />
            </FrameworkContext.Provider>
          </DataRouterDataContext.Provider>
        </DataRouterStateContext.Provider>
      );
    }

    let { container, rerender } = render(renderLinks("anonymous"));
    expect(
      container.querySelector("link[href='/critical.css']"),
    ).toHaveAttribute("crossorigin", "anonymous");
    expect(context.manifest.crossOrigin).toBe("anonymous");

    rerender(renderLinks());
    expect(
      container.querySelector("link[href='/critical.css']"),
    ).not.toHaveAttribute("crossorigin");
    expect(context.manifest.crossOrigin).toBeUndefined();
  });
});

describe("<Scripts />", () => {
  it("propagates nonce to modulepreload links", async () => {
    let staticHandlerContext = await createStaticHandler([
      { id: "root", path: "/" },
    ]).query(new Request("http://localhost/"));

    invariant(
      !(staticHandlerContext instanceof Response),
      "Expected a context",
    );

    let context = mockEntryContext({
      staticHandlerContext,
      manifest: {
        routes: {
          root: {
            hasLoader: false,
            hasAction: false,
            hasErrorBoundary: false,
            id: "root",
            module: "root.js",
            path: "/",
          },
        },
        entry: {
          imports: ["preload-a.js", "preload-b.js"],
          module: "entry.js",
        },
        url: "manifest.js",
        version: "",
      },
      routeDiscovery: { mode: "initial", manifestPath: "/__manifest" },
      routeModules: {
        root: {
          default: () => (
            <>
              <h1>Root</h1>
              <Scripts nonce="test-nonce" />
            </>
          ),
        },
      },
    });

    let { container } = render(
      <ServerRouter context={context} url="http://localhost/" />,
    );

    let modulePreloads = container.ownerDocument.querySelectorAll(
      'link[rel="modulepreload"]',
    );
    expect(modulePreloads.length).toBeGreaterThan(0);
    modulePreloads.forEach((link) => {
      expect(link).toHaveAttribute("nonce", "test-nonce");
    });

    expect(
      container.ownerDocument.querySelector(
        'link[rel="modulepreload"][href="manifest.js"]',
      ),
    ).toHaveAttribute("nonce", "test-nonce");
    expect(
      container.ownerDocument.querySelector(
        'link[rel="modulepreload"][href="entry.js"]',
      ),
    ).toHaveAttribute("nonce", "test-nonce");
    expect(
      container.ownerDocument.querySelector(
        'link[rel="modulepreload"][href="preload-a.js"]',
      ),
    ).toHaveAttribute("nonce", "test-nonce");
    expect(
      container.ownerDocument.querySelector(
        'link[rel="modulepreload"][href="preload-b.js"]',
      ),
    ).toHaveAttribute("nonce", "test-nonce");
  });

  it("propagates the ServerRouter nonce to default HydrateFallback scripts when a route has a clientLoader without a HydrateFallback", async () => {
    let staticHandlerContext = await createStaticHandler([
      { id: "root", path: "/" },
    ]).query(new Request("http://localhost/"));

    invariant(
      !(staticHandlerContext instanceof Response),
      "Expected a context",
    );

    let context = mockEntryContext({
      staticHandlerContext,
      manifest: {
        routes: {
          root: {
            // No server loader and a hydrating clientLoader with no
            // HydrateFallback => the default HydrateFallback is rendered on the
            // server, emitting `<Scripts>` (and a dev console script) inline.
            hasLoader: false,
            hasClientLoader: true,
            hasAction: false,
            hasErrorBoundary: false,
            id: "root",
            module: "root.js",
            path: "/",
          },
        },
        entry: {
          imports: [],
          module: "entry.js",
        },
        url: "manifest.js",
        version: "",
      },
      routeModules: {
        root: {
          default: () => <h1>Root</h1>,
          clientLoader: Object.assign(() => null, { hydrate: true as const }),
        },
      },
    });

    let { container } = render(
      <ServerRouter
        context={context}
        url="http://localhost/"
        nonce="test-nonce"
      />,
    );

    let scripts = container.ownerDocument.querySelectorAll("script");
    expect(scripts.length).toBeGreaterThan(0);
    scripts.forEach((script) => {
      expect(script).toHaveAttribute("nonce", "test-nonce");
    });
  });
});

describe("usePrefetchBehavior", () => {
  function TestComponent({
    prefetch,
  }: {
    prefetch: "intent" | "render" | "none" | "viewport";
  }) {
    let [shouldPrefetch, ref] = usePrefetchBehavior(prefetch, {});
    return (
      // eslint-disable-next-line jsx-a11y/anchor-is-valid
      <a ref={ref} data-prefetch={shouldPrefetch}>
        Link
      </a>
    );
  }

  it("handles prefetch='render'", () => {
    let context = mockFrameworkContext({});

    // Wrap in FrameworkContext because usePrefetchBehavior checks for it
    let { container } = render(
      <FrameworkContext.Provider value={context}>
        <TestComponent prefetch="render" />
      </FrameworkContext.Provider>,
    );

    expect(container.firstChild).toHaveAttribute("data-prefetch", "true");
  });

  it("handles prefetch='viewport'", () => {
    let context = mockFrameworkContext({});
    let observeCallback: IntersectionObserverCallback;
    let observeMock = jest.fn();
    let disconnectMock = jest.fn();

    window.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        observeCallback = cb;
      }
      observe = observeMock;
      unobserve = jest.fn();
      disconnect = disconnectMock;
      takeRecords = () => [];
      root = null;
      rootMargin = "";
      thresholds = [];
    };

    let { container } = render(
      <FrameworkContext.Provider value={context}>
        <TestComponent prefetch="viewport" />
      </FrameworkContext.Provider>,
    );

    // Initial state
    expect(container.firstChild).toHaveAttribute("data-prefetch", "false");
    expect(observeMock).toHaveBeenCalled();

    // Trigger intersection
    act(() => {
      observeCallback(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        new IntersectionObserver(() => {}),
      );
    });

    expect(container.firstChild).toHaveAttribute("data-prefetch", "true");
  });
});
