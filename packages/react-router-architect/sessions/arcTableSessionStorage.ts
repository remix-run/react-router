import type {
  SessionData,
  SessionStorage,
  SessionIdStorageStrategy,
} from "react-router";
import { createSession, createSessionStorage } from "react-router";
import arc from "@architect/functions";
import type { ArcTable } from "@architect/functions/types/tables";

interface ArcTableSessionStorageOptions {
  /**
   * The Cookie used to store the session id on the client, or options used
   * to automatically create one.
   */
  cookie?: SessionIdStorageStrategy["cookie"];

  /**
   * The table used to store sessions, or its name as it appears in your
   * project's app.arc file.
   */
  table: ArcTable<SessionData> | string;

  /**
   * The name of the DynamoDB attribute used to store the session ID.
   * This should be the table's partition key.
   */
  idx: string;

  /**
   * The name of the DynamoDB attribute used to store the expiration time.
   * If absent, then no TTL will be stored and session records will not expire.
   */
  ttl?: string;
}

/**
 * Session storage using a DynamoDB table managed by Architect.
 *
 * Add the following lines to your project's `app.arc` file:
 *
 *   @tables
 *   arc-sessions
 *     _idx *String
 *     _ttl TTL
 */
export function createArcTableSessionStorage<
  Data = SessionData,
  FlashData = Data,
>({
  cookie,
  ...props
}: ArcTableSessionStorageOptions): SessionStorage<Data, FlashData> {
  async function getTable() {
    if (typeof props.table === "string") {
      let tables = await arc.tables();
      return tables[props.table];
    } else {
      return props.table;
    }
  }
  let storage = createSessionStorage<Data, FlashData>({
    cookie,
    async createData(data, expires) {
      let table = await getTable();
      while (true) {
        let randomBytes = crypto.getRandomValues(new Uint8Array(8));
        // This storage manages an id space of 2^64 ids, which is far greater
        // than the maximum number of files allowed on an NTFS or ext4 volume
        // (2^32). However, the larger id space should help to avoid collisions
        // with existing ids when creating new sessions, which speeds things up.
        let id = [...randomBytes]
          .map((x) => x.toString(16).padStart(2, "0"))
          .join("");

        if (await table.get({ [props.idx]: id })) {
          continue;
        }

        let params: Record<string, unknown> = {
          [props.idx]: id,
          ...data,
        };
        if (props.ttl) {
          params[props.ttl] = expires
            ? Math.round(expires.getTime() / 1000)
            : undefined;
        }
        await table.put(params);

        return id;
      }
    },
    async readData(id) {
      if (!isValidSessionId(id)) {
        return null;
      }
      let table = await getTable();
      let data = await table.get({ [props.idx]: id });
      if (data) {
        // DynamoDB deletes expired items lazily, so reads can still return them
        if (
          props.ttl &&
          typeof data[props.ttl] === "number" &&
          data[props.ttl] * 1000 <= Date.now()
        ) {
          return null;
        }
        delete data[props.idx];
        if (props.ttl) delete data[props.ttl];
      }
      return data;
    },
    async updateData(id, data, expires) {
      if (!isValidSessionId(id)) {
        return;
      }
      let table = await getTable();
      let params: Record<string, unknown> = {
        [props.idx]: id,
        ...data,
      };
      if (props.ttl) {
        params[props.ttl] = expires
          ? Math.round(expires.getTime() / 1000)
          : undefined;
      }
      await table.put(params);
    },
    async deleteData(id) {
      if (!isValidSessionId(id)) {
        return;
      }
      let table = await getTable();
      await table.delete({ [props.idx]: id });
    },
  });

  return {
    ...storage,
    async getSession(cookieHeader, options) {
      let session = await storage.getSession(cookieHeader, options);
      return isValidSessionId(session.id)
        ? session
        : createSession<Data, FlashData>();
    },
    async commitSession(session, options) {
      // A rejected id must create a new record instead of persisting in the cookie.
      return storage.commitSession(
        isValidSessionId(session.id) ? session : { ...session, id: "" },
        options,
      );
    },
  };
}

function isValidSessionId(id: unknown): id is string {
  return (
    typeof id === "string" && id.length === 16 && /^[0-9a-f]{16}$/i.test(id)
  );
}
