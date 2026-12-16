import * as React from "react";
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server.node";

import {
  Link,
  RouterProvider,
  StaticRouterProvider,
  createBrowserRouter,
  createStaticHandler,
  createStaticRouter,
} from "../../index";
import getWindow from "../utils/getWindow";

it("renders the same href for an absolute <Link mask> on the server and client", async () => {
  let routes = [
    {
      path: "/",
      Component: () => (
        <Link to="/gallery?image=1" mask="http://localhost/app/images/1">
          Open
        </Link>
      ),
    },
  ];

  let handler = createStaticHandler(routes, { basename: "/app" });
  let context = await handler.query(new Request("http://localhost/app"));
  if (context instanceof Response) throw context;
  let container = document.createElement("div");
  container.innerHTML = renderToString(
    <StaticRouterProvider
      router={createStaticRouter(handler.dataRoutes, context)}
      context={context}
      hydrate={false}
    />,
  );
  let link = container.querySelector("a");
  expect(link?.getAttribute("href")).toBe("/app/images/1");

  let consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  let router = createBrowserRouter(routes, {
    basename: "/app",
    window: getWindow("/app"),
  });
  let root: ReturnType<typeof hydrateRoot> | undefined;
  try {
    await act(async () => {
      root = hydrateRoot(container, <RouterProvider router={router} />);
    });
    expect(container.querySelector("a")).toBe(link);
    expect(link?.getAttribute("href")).toBe("/app/images/1");
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    act(() => root?.unmount());
    consoleError.mockRestore();
    router.dispose();
  }
});
