import type { ArcTable } from "@architect/functions/types/tables";
import { createCookie, createSession } from "react-router";

import { createArcTableSessionStorage } from "../sessions/arcTableSessionStorage";

function getCookieFromSetCookie(setCookie: string): string {
  return setCookie.split(/;\s*/)[0];
}

// In-memory stand-in for a DynamoDB table, which (like DynamoDB) does not
// remove items as soon as their TTL passes
function createMockTable() {
  let items = new Map<string, Record<string, any>>();
  return {
    async get(key: Record<string, any>) {
      let item = items.get(key._idx);
      return item ? { ...item } : undefined;
    },
    async put(item: Record<string, any>) {
      items.set(item._idx, { ...item });
      return item;
    },
    async delete(key: Record<string, any>) {
      items.delete(key._idx);
      return {};
    },
  } as unknown as ArcTable<any>;
}

describe("Arc table session storage", () => {
  it("persists session data across requests", async () => {
    let { getSession, commitSession } = createArcTableSessionStorage({
      table: createMockTable(),
      idx: "_idx",
      ttl: "_ttl",
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");
    let setCookie = await commitSession(session, { maxAge: 60 });
    session = await getSession(getCookieFromSetCookie(setCookie));

    expect(session.get("user")).toEqual("mjackson");
  });

  it("persists session data that has no expiration", async () => {
    let { getSession, commitSession } = createArcTableSessionStorage({
      table: createMockTable(),
      idx: "_idx",
      ttl: "_ttl",
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");
    let setCookie = await commitSession(session);
    session = await getSession(getCookieFromSetCookie(setCookie));

    expect(session.get("user")).toEqual("mjackson");
  });

  it("does not return session data that has expired", async () => {
    let { getSession, commitSession } = createArcTableSessionStorage({
      table: createMockTable(),
      idx: "_idx",
      ttl: "_ttl",
      cookie: { secrets: ["secret1"] },
    });
    let session = await getSession();
    session.set("user", "mjackson");
    let setCookie = await commitSession(session, {
      expires: new Date(Date.now() - 60_000),
    });
    session = await getSession(getCookieFromSetCookie(setCookie));

    expect(session.get("user")).toBeUndefined();
  });

  let invalidIds = [
    "0123456789abcdeg",
    "0123456789abcde",
    "0123456789abcdef0",
    "../../etc/passwd",
    1234567890123456,
    ["0123456789abcdef"],
    { id: "0123456789abcdef" },
  ];

  it.each(invalidIds.map((id) => [id]))(
    "returns a new session for unsupported session ID %j",
    async (id) => {
      let table = createMockTable();
      let get = jest.spyOn(table, "get");
      let cookie = createCookie("__session", { secrets: ["secret1"] });
      let { getSession } = createArcTableSessionStorage({
        table,
        idx: "_idx",
        cookie,
      });

      let session = await getSession(await cookie.serialize(id));

      expect(session.id).toBe("");
      expect(get).not.toHaveBeenCalledWith({ _idx: id });
    },
  );

  it.each(invalidIds.map((id) => [id]))(
    "stores committed data under a new session ID for unsupported session ID %j",
    async (id) => {
      let table = createMockTable();
      let put = jest.spyOn(table, "put");
      let cookie = createCookie("__session", { secrets: ["secret1"] });
      let { getSession, commitSession } = createArcTableSessionStorage({
        table,
        idx: "_idx",
        cookie,
      });

      let session = createSession({ user: "mjackson" }, id as string);
      let setCookie = await commitSession(session);
      let newId = await cookie.parse(getCookieFromSetCookie(setCookie));

      expect(newId).toMatch(/^[0-9a-f]{16}$/);
      expect(put).toHaveBeenCalledTimes(1);
      expect(put).toHaveBeenCalledWith(
        expect.objectContaining({ _idx: newId, user: "mjackson" }),
      );
      expect((await getSession(setCookie)).get("user")).toBe("mjackson");
    },
  );

  it.each(invalidIds.map((id) => [id]))(
    "does not delete data for unsupported session ID %j",
    async (id) => {
      let table = createMockTable();
      let del = jest.spyOn(table, "delete");
      let cookie = createCookie("__session", { secrets: ["secret1"] });
      let { destroySession } = createArcTableSessionStorage({
        table,
        idx: "_idx",
        cookie,
      });

      await destroySession(createSession({}, id as string));

      expect(del).not.toHaveBeenCalled();
    },
  );
});
