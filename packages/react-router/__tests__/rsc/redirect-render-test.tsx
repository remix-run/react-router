/**
 * @jest-environment node
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NavigationContext } from "../../lib/context";
import { createRedirectErrorDigest } from "../../lib/errors";
import { RSCErrorHandler } from "../../lib/hooks";
import { RSCStaticRouter } from "../../lib/rsc/server.ssr";

const navigator = {
  createHref: (to: any) => (typeof to === "string" ? to : to.pathname),
  go() {},
  push() {},
  replace() {},
};

// Builds the digest from a raw Response, so locations that redirect() itself
// rejects can still reach the handler
function renderErrorHandler(location: string) {
  let response = new Response(null, {
    status: 302,
    headers: { Location: location },
  });
  let error = { digest: createRedirectErrorDigest(response) };
  return renderToStaticMarkup(
    <NavigationContext.Provider
      value={{ basename: "/", navigator, static: true, future: {} } as any}
    >
      <RSCErrorHandler error={error}>child</RSCErrorHandler>
    </NavigationContext.Provider>,
  );
}

// Decodes the attribute the way the browser does before it parses the refresh
function getMetaRefreshContent(markup: string) {
  let match = /<meta http-equiv="refresh" content="([^"]*)"/.exec(markup);
  if (!match) {
    throw new Error(`No meta refresh tag in ${markup}`);
  }
  return match[1]
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

describe("RSCErrorHandler redirects during SSR", () => {
  it.each([
    ["details", "details"],
    ["https://other.example/x", "https://other.example/x"],
    ["'//other.example/x", "./'//other.example/x"],
  ])("writes %j to the meta refresh as %j", (location, expected) => {
    expect(getMetaRefreshContent(renderErrorHandler(location))).toBe(
      `0;url=${expected}`,
    );
  });

  // The navigator origin is a placeholder (localhost) during SSR
  it("rejects an implicit external location without relying on the origin", () => {
    expect(() => renderErrorHandler("///localhost/target")).toThrow(
      "External navigation is not allowed",
    );
  });
});

describe("RSCStaticRouter redirects", () => {
  function renderRedirectPayload(location: string) {
    let payload = {
      type: "redirect",
      location,
      status: 302,
      reload: false,
      replace: false,
    };
    let getPayload = () =>
      Object.assign(Promise.resolve(payload), {
        status: "fulfilled",
        value: payload,
      }) as any;
    try {
      renderToStaticMarkup(<RSCStaticRouter getPayload={getPayload} />);
    } catch (error) {
      return error;
    }
    throw new Error("Expected RSCStaticRouter to throw");
  }

  it.each(["/target", "https://other.example/x"])(
    "throws a redirect Response with the location %j as given",
    (location) => {
      let thrown = renderRedirectPayload(location);
      expect(thrown).toBeInstanceOf(Response);
      expect((thrown as Response).headers.get("Location")).toBe(location);
    },
  );

  // There is no request URL here, so no origin is assumed
  it("rejects an implicit external location without relying on the origin", () => {
    expect(renderRedirectPayload("///localhost/target")).toEqual(
      new Error("External navigation is not allowed"),
    );
  });

  it("rejects an invalid protocol", () => {
    expect(renderRedirectPayload("javascript:alert(1)")).toEqual(
      new Error("Invalid redirect location"),
    );
  });
});
