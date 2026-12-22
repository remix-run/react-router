/**
 * @jest-environment node
 */

import { createCookie } from "../../lib/server-runtime/cookies";
import {
  createSession,
  createSessionStorage,
  isSession,
} from "../../lib/server-runtime/sessions";
import { createCookieSessionStorage } from "../../lib/server-runtime/sessions/cookieStorage";
import { createMemorySessionStorage } from "../../lib/server-runtime/sessions/memoryStorage";

function getCookieFromSetCookie(setCookie: string): string {
  return setCookie.split(/;\s*/)[0];
}

const cookieSigningModes = [
  { signing: "signed", secrets: ["secret1"] },
  { signing: "unsigned", secrets: [] },
];

describe("Session", () => {
  it("has an empty id by default", () => {
    expect(createSession().id).toEqual("");
  });

  it("correctly stores and retrieves values", () => {
    let session = createSession();

    session.set("user", "mjackson");
    session.flash("error", "boom");

    expect(session.has("user")).toBe(true);
    expect(session.get("user")).toBe("mjackson");
    // Normal values should remain in the session after get()
    expect(session.has("user")).toBe(true);
    expect(session.get("user")).toBe("mjackson");

    expect(session.has("error")).toBe(true);
    expect(session.get("error")).toBe("boom");
    // Flash values disappear after the first get()
    expect(session.has("error")).toBe(false);
    expect(session.get("error")).toBeUndefined();

    session.flash("user", "temporary");
    session.unset("user");

    expect(session.has("user")).toBe(false);
    expect(session.get("user")).toBeUndefined();
  });

  it("removes flashed values when unset() is called", () => {
    let session = createSession<{ user: string }, { notice: string }>();

    session.set("user", "mjackson");
    session.flash("notice", "saved");
    expect(session.has("notice")).toBe(true);

    session.unset("notice");
    expect(session.has("notice")).toBe(false);
    expect(session.get("notice")).toBeUndefined();
    expect(session.get("user")).toBe("mjackson");
  });
});

describe("isSession", () => {
  it("returns `true` for Session objects", () => {
    expect(isSession(createSession())).toBe(true);
  });

  it("returns `false` for non-Session objects", () => {
    expect(isSession({})).toBe(false);
    expect(isSession([])).toBe(false);
    expect(isSession("")).toBe(false);
    expect(isSession(true)).toBe(false);
  });
});

describe("createSessionStorage", () => {
  it("does not delete data when destroying a session that was never stored", async () => {
    let deleteData = jest.fn(async (_id: string) => {});
    let { getSession, destroySession } = createSessionStorage({
      cookie: { secrets: ["secret1"] },
      createData: async () => "session-id",
      readData: async () => null,
      updateData: async () => {},
      deleteData,
    });
    let session = await getSession();
    let setCookie = await destroySession(session);

    expect(setCookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    expect(deleteData).not.toHaveBeenCalled();
  });

  it("deletes the data of a stored session when destroying it", async () => {
    let deleteData = jest.fn(async (_id: string) => {});
    let { getSession, commitSession, destroySession } = createSessionStorage({
      cookie: { secrets: ["secret1"] },
      createData: async () => "session-id",
      readData: async () => ({}),
      updateData: async () => {},
      deleteData,
    });
    let setCookie = await commitSession(await getSession());
    let session = await getSession(getCookieFromSetCookie(setCookie));
    await destroySession(session);

    expect(deleteData).toHaveBeenCalledWith("session-id");
  });

  it("expires the cookie when the data it stores expires", async () => {
    let createData = jest.fn(async (_data: unknown, _expires?: Date) => "id");
    let { getSession, commitSession } = createSessionStorage({
      cookie: { maxAge: 60, secrets: ["secret1"] },
      createData,
      readData: async () => null,
      updateData: async () => {},
      deleteData: async () => {},
    });
    let expires = new Date("2100-01-01T00:00:00.000Z");
    let setCookie = await commitSession(await getSession(), { expires });

    expect(createData).toHaveBeenCalledWith({}, expires);
    expect(setCookie).toContain("Expires=Fri, 01 Jan 2100 00:00:00 GMT");
    expect(setCookie).not.toContain("Max-Age");
  });

  it.each(cookieSigningModes)(
    "passes only nonempty string session ids from $signing cookies to readData",
    async ({ secrets }) => {
      let readData = jest.fn(async (_id: string) => ({ user: "mjackson" }));
      let cookie = createCookie("adapter-session-payload", { secrets });
      let { getSession } = createSessionStorage({
        cookie,
        createData: async () => "session-id",
        readData,
        updateData: async () => {},
        deleteData: async () => {},
      });

      for (let badId of ["", null, { foo: "bar" }, ["a"], 123, true]) {
        let setCookie = await cookie.serialize(badId);
        let session = await getSession(getCookieFromSetCookie(setCookie));

        expect(session.id).toBe("");
        expect(session.data).toEqual({});
      }
      expect(readData).not.toHaveBeenCalled();

      let setCookie = await cookie.serialize("session-id");
      let session = await getSession(getCookieFromSetCookie(setCookie));

      expect(readData).toHaveBeenCalledTimes(1);
      expect(readData).toHaveBeenCalledWith("session-id");
      expect(session.id).toBe("session-id");
      expect(session.data).toEqual({ user: "mjackson" });
    },
  );
});

describe("In-memory session storage", () => {
  it("persists session data across requests", async () => {
    let { getSession, commitSession } = createMemorySessionStorage({
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");
    let setCookie = await commitSession(session);
    session = await getSession(getCookieFromSetCookie(setCookie));

    expect(session.get("user")).toEqual("mjackson");
  });

  it("uses random UUIDs as session ids", async () => {
    let { getSession, commitSession } = createMemorySessionStorage({
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");
    let setCookie = await commitSession(session);
    session = await getSession(getCookieFromSetCookie(setCookie));
    expect(session.id).toMatch(/^\w{8}-\w{4}-\w{4}-\w{4}-\w{12}$/);
  });

  let invalidIds = [
    "0123456789abcdef",
    "not-a-session-id",
    "01234567-89ab-cdef-0123-456789abcdef0",
    "../../etc/passwd",
    1234567890123456,
    ["01234567-89ab-cdef-0123-456789abcdef"],
    { id: "01234567-89ab-cdef-0123-456789abcdef" },
  ];

  it.each(invalidIds.map((id) => [id]))(
    "returns a new session for unsupported session ID %j",
    async (id) => {
      let cookie = createCookie("__session", { secrets: ["secret1"] });
      let { getSession } = createMemorySessionStorage({ cookie });

      let session = await getSession(await cookie.serialize(id));

      expect(session.id).toBe("");
      expect(session.data).toEqual({});
    },
  );

  it.each(invalidIds.map((id) => [id]))(
    "stores committed data under a new session ID for unsupported session ID %j",
    async (id) => {
      let cookie = createCookie("__session", { secrets: ["secret1"] });
      let { getSession, commitSession } = createMemorySessionStorage({
        cookie,
      });

      let setCookie = await commitSession(
        createSession({ user: "mjackson" }, id as string),
      );
      let newId = await cookie.parse(getCookieFromSetCookie(setCookie));

      expect(newId).toMatch(/^\w{8}-\w{4}-\w{4}-\w{4}-\w{12}$/);
      expect((await getSession(setCookie)).get("user")).toBe("mjackson");
      let forged = await getSession(await cookie.serialize(id));
      expect(forged.get("user")).toBeUndefined();
    },
  );
});

describe("Cookie session storage", () => {
  it("persists session data across requests", async () => {
    let { getSession, commitSession } = createCookieSessionStorage({
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");
    let setCookie = await commitSession(session);
    session = await getSession(getCookieFromSetCookie(setCookie));

    expect(session.get("user")).toEqual("mjackson");
  });

  it("returns an empty session for cookies that are not signed properly", async () => {
    let { getSession, commitSession } = createCookieSessionStorage({
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");

    expect(session.get("user")).toEqual("mjackson");

    let setCookie = await commitSession(session);
    session = await getSession(
      // Tamper with the session cookie...
      getCookieFromSetCookie(setCookie).slice(0, -1),
    );

    expect(session.get("user")).toBeUndefined();
  });

  it.each(cookieSigningModes)(
    "accepts only object data from $signing cookies",
    async ({ secrets }) => {
      let cookie = createCookie("cookie-session-payload", { secrets });
      let { getSession } = createCookieSessionStorage({ cookie });

      for (let badPayload of ["abc", [1, 2], 123, true, null]) {
        let setCookie = await cookie.serialize(badPayload);
        let session = await getSession(getCookieFromSetCookie(setCookie));

        expect(session.data).toEqual({});
      }

      let data = { user: "mjackson", favorites: ["a", "b"] };
      let setCookie = await cookie.serialize(data);
      let session = await getSession(getCookieFromSetCookie(setCookie));

      expect(session.data).toEqual(data);
    },
  );

  it('"makes the default path of cookies to be /', async () => {
    let { getSession, commitSession } = createCookieSessionStorage({
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");
    let setCookie = await commitSession(session);
    expect(setCookie).toContain("Path=/");
  });

  it("throws an error when the cookie size exceeds 4096 bytes", async () => {
    let { getSession, commitSession } = createCookieSessionStorage({
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    let longString = new Array(4097).fill("a").join("");
    session.set("over4096bytes", longString);
    await expect(() => commitSession(session)).rejects.toThrow();
  });

  it("destroys sessions using a past date", async () => {
    let spy = jest.spyOn(console, "warn").mockImplementation(() => {});
    let { getSession, destroySession } = createCookieSessionStorage({
      cookie: {
        secrets: ["secret1"],
      },
    });
    let session = await getSession();
    let setCookie = await destroySession(session);
    expect(setCookie).toMatchInlineSnapshot(
      `"__session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax"`,
    );
    spy.mockRestore();
  });

  it("destroys sessions that leverage maxAge", async () => {
    let spy = jest.spyOn(console, "warn").mockImplementation(() => {});
    let { getSession, destroySession } = createCookieSessionStorage({
      cookie: {
        maxAge: 60 * 60, // 1 hour
        secrets: ["secret1"],
      },
    });
    let session = await getSession();
    let setCookie = await destroySession(session);
    expect(setCookie).toMatchInlineSnapshot(
      `"__session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax"`,
    );
    spy.mockRestore();
  });

  describe("warnings when providing options you may not want to", () => {
    let spy = spyConsole();

    it("warns against using `expires` when creating the session", async () => {
      createCookieSessionStorage({
        cookie: {
          secrets: ["secret1"],
          expires: new Date(Date.now() + 60_000),
        },
      });

      expect(spy.console).toHaveBeenCalledTimes(1);
      expect(spy.console).toHaveBeenCalledWith(
        'The "__session" cookie has an "expires" property set. This will cause the expires value to not be updated when the session is committed. Instead, you should set the expires value when serializing the cookie. You can use `commitSession(session, { expires })` if using a session storage object, or `cookie.serialize("value", { expires })` if you\'re using the cookie directly.',
      );
    });

    it("warns when not passing secrets when creating the session", async () => {
      createCookieSessionStorage({ cookie: {} });

      expect(spy.console).toHaveBeenCalledTimes(1);
      expect(spy.console).toHaveBeenCalledWith(
        'The "__session" cookie is not signed, but session cookies should be signed to prevent tampering on the client before they are sent back to the server. See https://reactrouter.com/explanation/sessions-and-cookies#signing-cookies for more information.',
      );
    });
  });

  describe("when a new secret shows up in the rotation", () => {
    it("unsigns old session cookies using the old secret and encodes new cookies using the new secret", async () => {
      let { getSession, commitSession } = createCookieSessionStorage({
        cookie: { secrets: ["secret1"] },
      });
      let session = await getSession();
      session.set("user", "mjackson");
      let setCookie = await commitSession(session);
      session = await getSession(getCookieFromSetCookie(setCookie));

      expect(session.get("user")).toEqual("mjackson");

      // A new secret enters the rotation...
      let storage = createCookieSessionStorage({
        cookie: { secrets: ["secret2", "secret1"] },
      });
      getSession = storage.getSession;
      commitSession = storage.commitSession;

      // Old cookies should still work with the old secret.
      session = await storage.getSession(getCookieFromSetCookie(setCookie));
      expect(session.get("user")).toEqual("mjackson");

      // New cookies should be signed using the new secret.
      let setCookie2 = await storage.commitSession(session);
      expect(setCookie2).not.toEqual(setCookie);
    });
  });
});

function spyConsole() {
  // https://github.com/facebook/react/issues/7047
  let spy: any = {};

  beforeAll(() => {
    spy.console = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(() => {
    spy.console.mockClear();
  });

  afterAll(() => {
    spy.console.mockRestore();
  });

  return spy;
}
