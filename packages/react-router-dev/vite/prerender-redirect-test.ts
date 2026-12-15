import { getPrerenderRedirectHtml } from "./prerender-redirect";

const requestUrl = new URL("https://example.com/source");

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
        requestUrl,
      ),
    ).toThrow("unsafe URL protocol");
  });

  test.each(["/\\other.example/target", "\\\\other.example/target"])(
    "rejects implicit external redirect target %s",
    (location) => {
      expect(() =>
        getPrerenderRedirectHtml(
          new Response(null, { status: 302, headers: { Location: location } }),
          "/redirect",
          requestUrl,
        ),
      ).toThrow("external navigation is not allowed");
    },
  );

  test.each([
    ["../target", "/target"],
    ["target", "/source/target"],
    ["https://other.example/target", "https://other.example/target"],
    ["//other.example/target", "//other.example/target"],
    ["mailto:hello@example.com", "mailto:hello@example.com"],
  ])("writes the destination for %s as %s", (location, expected) => {
    let html = getPrerenderRedirectHtml(
      new Response(null, { status: 301, headers: { Location: location } }),
      "/source",
      requestUrl,
    );
    expect(html).toContain(`href="${expected}"`);
    expect(html).toContain(`content="0;url=${expected}"`);
  });

  test("keeps a quote-prefixed location on the document origin", () => {
    let html = getPrerenderRedirectHtml(
      new Response(null, {
        status: 302,
        headers: { Location: "'//other.example/target" },
      }),
      "/source",
      requestUrl,
    );
    expect(html).not.toContain("url='");
    expect(html).toContain('content="2;url=/source/\'//other.example/target"');
  });

  test("escapes the source pathname as text", () => {
    let html = getPrerenderRedirectHtml(
      new Response(null, { status: 302, headers: { Location: "/target" } }),
      '/source"&<name>',
      requestUrl,
    );
    expect(html).toContain("/source&quot;&amp;&lt;name&gt;");
    expect(html).not.toContain("<name>");
  });
});
