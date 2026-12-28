import {
  prefetchRouteCss,
  prefetchStyleLinks,
} from "../../../lib/dom/ssr/links";
import type { RouteModule } from "../../../lib/dom/ssr/routeModules";
import type { EntryRoute } from "../../../lib/dom/ssr/routes";

describe("stylesheet preloads", () => {
  let route = {
    id: "route",
    module: "/route.js",
    css: ["/route.css"],
  } as EntryRoute;

  let routeModule = {
    default: () => null,
    links: () => [
      { rel: "stylesheet", href: "/links.css" },
      {
        rel: "stylesheet",
        href: "/links-credentials.css",
        crossOrigin: "use-credentials",
      },
    ],
  } as RouteModule;

  beforeAll(() => {
    // jsdom doesn't report support for <link rel="preload">
    jest.spyOn(DOMTokenList.prototype, "supports").mockReturnValue(true);
  });

  afterEach(() => {
    document.head.replaceChildren();
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  // The preloads are added synchronously and only removed once they load,
  // which never happens in jsdom
  function getLinks() {
    return Array.from(document.head.querySelectorAll("link")).map((link) => [
      link.rel,
      link.getAttribute("href"),
      link.getAttribute("crossorigin"),
    ]);
  }

  it("applies the provided crossOrigin unless a link descriptor has its own", () => {
    prefetchStyleLinks(route, routeModule, "anonymous");
    expect(getLinks()).toEqual([
      ["preload", "/route.css", "anonymous"],
      ["preload", "/links.css", "anonymous"],
      ["preload", "/links-credentials.css", "use-credentials"],
    ]);
  });

  it("applies the provided crossOrigin to route CSS stylesheets", () => {
    prefetchRouteCss(route, "anonymous");
    expect(getLinks()).toEqual([["stylesheet", "/route.css", "anonymous"]]);
  });

  it("does not add a crossorigin attribute when no crossOrigin is provided", () => {
    prefetchRouteCss({ ...route, css: ["/other-route.css"] });
    prefetchStyleLinks(route, routeModule);
    expect(getLinks()).toEqual([
      ["stylesheet", "/other-route.css", null],
      ["preload", "/route.css", null],
      ["preload", "/links.css", null],
      ["preload", "/links-credentials.css", "use-credentials"],
    ]);
  });
});
