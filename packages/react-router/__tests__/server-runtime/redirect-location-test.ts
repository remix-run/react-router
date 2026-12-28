import {
  toMetaRefreshUrl,
  validateRedirectLocation,
} from "../../lib/server-runtime/urls";

const currentUrl = new URL("https://remix.run/some/page");

// The implicit and explicit external forms are covered by the navigation
// validator tests. These cover how the checks combine.
describe("validateRedirectLocation", () => {
  test.each([
    "target",
    "'//other.example/target",
    "https://remix.run/target",
    "https://other.example/target",
  ])("allows %j", (location) => {
    expect(() => validateRedirectLocation(location, currentUrl)).not.toThrow();
  });

  test("rejects an implicit external location", () => {
    expect(() =>
      validateRedirectLocation("///other.example/path", currentUrl),
    ).toThrow("External navigation is not allowed");
  });

  // Resolves to the document origin here, but a browser resolving against a
  // different origin (for example behind a proxy) would leave it
  test("rejects an implicit external location that resolves to the current origin", () => {
    expect(() =>
      validateRedirectLocation("///remix.run/path", currentUrl),
    ).toThrow("External navigation is not allowed");
  });

  test.each(["javascript:alert(1)", "http://["])(
    "rejects the invalid location %j",
    (location) => {
      expect(() => validateRedirectLocation(location, currentUrl)).toThrow(
        "Invalid redirect location",
      );
    },
  );
});

describe("toMetaRefreshUrl", () => {
  test.each([
    // Unchanged
    ["/target?x=1#hash", "/target?x=1#hash"],
    ["target", "target"],
    ["https://other.example/target", "https://other.example/target"],
    // The refresh steps would strip a leading quote
    ["'//other.example/target", "./'//other.example/target"],
    ['"//other.example/target', './"//other.example/target'],
    // The URL parser drops leading control characters and spaces
    ["\f/target", "/target"],
    ["\t//other.example/target", "//other.example/target"],
    [" '//other.example/target", "./'//other.example/target"],
  ])("writes %j as %j", (location, expected) => {
    expect(toMetaRefreshUrl(location)).toBe(expected);
  });
});
