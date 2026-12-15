import { promises as fsp } from "node:fs";
import * as path from "node:path";
import type {
  SessionStorage,
  SessionIdStorageStrategy,
  SessionData,
} from "react-router";
import { createSession, createSessionStorage } from "react-router";

interface FileSessionStorageOptions {
  /**
   * The Cookie used to store the session id on the client, or options used
   * to automatically create one.
   */
  cookie?: SessionIdStorageStrategy["cookie"];

  /**
   * The directory to use to store session files.
   */
  dir: string;
}

/**
 * Creates a SessionStorage that stores session data on a filesystem.
 *
 * The advantage of using this instead of cookie session storage is that
 * files may contain much more data than cookies.
 *
 * @see https://api.reactrouter.com/v7/functions/_react-router_node.createFileSessionStorage
 */
export function createFileSessionStorage<Data = SessionData, FlashData = Data>({
  cookie,
  dir,
}: FileSessionStorageOptions): SessionStorage<Data, FlashData> {
  let storage = createSessionStorage<Data, FlashData>({
    cookie,
    async createData(data, expires) {
      let content = JSON.stringify({ data, expires });

      while (true) {
        let randomBytes = crypto.getRandomValues(new Uint8Array(8));
        // This storage manages an id space of 2^64 ids, which is far greater
        // than the maximum number of files allowed on an NTFS or ext4 volume
        // (2^32). However, the larger id space should help to avoid collisions
        // with existing ids when creating new sessions, which speeds things up.
        let id = Buffer.from(randomBytes).toString("hex");

        try {
          let file = getFile(dir, id);
          if (!file) {
            throw new Error("Error generating session");
          }
          await fsp.mkdir(path.dirname(file), { recursive: true });
          await fsp.writeFile(file, content, { encoding: "utf-8", flag: "wx" });
          return id;
        } catch (error: any) {
          if (error.code !== "EEXIST") throw error;
        }
      }
    },
    async readData(id) {
      try {
        let file = getFile(dir, id);
        if (!file) {
          return null;
        }
        let content = JSON.parse(await fsp.readFile(file, "utf-8"));
        let data = content.data;
        let expires =
          typeof content.expires === "string"
            ? new Date(content.expires)
            : null;

        if (!expires || expires > new Date()) {
          return data;
        }

        // Remove expired session data.
        if (expires) await fsp.unlink(file);

        return null;
      } catch (error: any) {
        if (error.code !== "ENOENT") throw error;
        return null;
      }
    },
    async updateData(id, data, expires) {
      let content = JSON.stringify({ data, expires });
      let file = getFile(dir, id);
      if (!file) {
        return;
      }
      await fsp.mkdir(path.dirname(file), { recursive: true });
      let mode: number | undefined;
      try {
        mode = (await fsp.stat(file)).mode & 0o777;
      } catch (error: any) {
        if (error.code !== "ENOENT") throw error;
      }

      // Write to a temporary file and rename it into place so a concurrent
      // commit or read of the same session never sees a partially written file.
      // The temporary directory sits next to the session file because rename()
      // fails with EXDEV across filesystems (e.g. a tmpfs os.tmpdir()).
      let tmpDir = await fsp.mkdtemp(path.join(path.dirname(file), ".tmp-"));
      try {
        let tmpFile = path.join(tmpDir, "session");
        await fsp.writeFile(tmpFile, content, "utf-8");
        if (mode !== undefined) {
          // Preserve existing permissions independently of the current umask.
          await fsp.chmod(tmpFile, mode);
        }
        await fsp.rename(tmpFile, file);
      } finally {
        await fsp.rm(tmpDir, { recursive: true, force: true });
      }
    },
    async deleteData(id) {
      // Return early if the id is empty, otherwise we'll end up trying to
      // unlink the dir, which will cause the EPERM error.
      if (!id) {
        return;
      }
      let file = getFile(dir, id);
      if (!file) {
        return;
      }
      try {
        await fsp.unlink(file);
      } catch (error: any) {
        if (error.code !== "ENOENT") throw error;
      }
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
      // A rejected id must create a new file instead of persisting in the cookie.
      return storage.commitSession(
        isValidSessionId(session.id) ? session : { ...session, id: "" },
        options,
      );
    },
  };
}

export function getFile(dir: string, id: string): string | null {
  if (!isValidSessionId(id)) {
    return null;
  }

  // Divide the session id up into a directory (first 2 bytes) and filename
  // (remaining 6 bytes) to reduce the chance of having very large directories,
  // which should speed up file access. This is a maximum of 2^16 directories,
  // each with 2^48 files.
  return path.join(dir, id.slice(0, 4), id.slice(4));
}

function isValidSessionId(id: unknown): id is string {
  return (
    typeof id === "string" && id.length === 16 && /^[0-9a-f]{16}$/i.test(id)
  );
}
