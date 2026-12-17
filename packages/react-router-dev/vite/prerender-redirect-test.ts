import { getPrerenderRedirectHtml } from "./prerender-redirect";

describe("prerender redirect HTML", () => {
  test.each([
    "data:text/plain,Example",
    "file:///tmp/example.html",
    "JaVa\tsCrIpT:void(0)",
    "vbscript:0",
  ])("rejects unsupported redirect protocol in %s", (location) => {
    expect(() =>
      getPrerenderRedirectHtml(
        new Response(null, { status: 302, headers: { Location: location } }),
        "/redirect",
      ),
    ).toThrow("unsafe URL protocol");
  });

  test.each([
    "../target",
    "https://example.com/target",
    "//example.com/target",
    "mailto:hello@example.com",
  ])("preserves redirect target %s", (location) => {
    let html = getPrerenderRedirectHtml(
      new Response(null, { status: 301, headers: { Location: location } }),
      "/source",
    );
    expect(html).toContain(`href="${location}"`);
  });

  test.each([
    "/\\other.example/target",
    "\\\\other.example/target",
    "///other.example/target",
    "https:///other.example/target",
    // No origin is assumed, so a host that matches the prerender origin is
    // still rejected
    "///localhost/target",
  ])("rejects implicit external redirect target %s", (location) => {
    expect(() =>
      getPrerenderRedirectHtml(
        new Response(null, { status: 302, headers: { Location: location } }),
        "/redirect",
      ),
    ).toThrow("external navigation is not allowed");
  });

  // The meta refresh must resolve where a Location header would: a leading
  // quote is kept with a `./` prefix so the refresh steps don't strip it, and a
  // leading control character is dropped as the URL parser drops it.
  //
  // The anchor is read as a URL, so it keeps the location as given.
  test.each([
    [
      "'//other.example/target",
      "./'//other.example/target",
      "'//other.example/target",
    ],
    [
      '"//other.example/target',
      "./&quot;//other.example/target",
      "&quot;//other.example/target",
    ],
    ["\f/target", "/target", "\f/target"],
  ])("writes %j to the meta refresh as %s", (location, meta, href) => {
    let html = getPrerenderRedirectHtml(
      new Response(null, { status: 301, headers: { Location: location } }),
      "/source",
    );
    expect(html).toContain(`content="0;url=${meta}"`);
    expect(html).toContain(`href="${href}"`);
  });

  test("escapes the source pathname as text", () => {
    let html = getPrerenderRedirectHtml(
      new Response(null, { status: 302, headers: { Location: "/target" } }),
      '/source"&<name>',
    );
    expect(html).toContain("/source&quot;&amp;&lt;name&gt;");
    expect(html).not.toContain("<name>");
  });
});
