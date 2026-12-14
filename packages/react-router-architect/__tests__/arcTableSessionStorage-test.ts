import type { ArcTable } from "@architect/functions/types/tables";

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
});
