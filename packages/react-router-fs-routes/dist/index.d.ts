
import { RouteConfigEntry } from "@react-router/dev/routes";

//#region index.d.ts
/**
 * Creates route config from the file system using a convention that matches
 * [Remix v2's route file
 * naming](https://v2.remix.run/docs/file-conventions/routes), for use
 * within `routes.ts`.
 */
declare function flatRoutes(options?: {
  /**
   * An array of [minimatch](https://www.npmjs.com/package/minimatch) globs
   * for routes to ignore. Paths are relative to the app directory, including
   * when `rootDirectory` is set. Folder routes are matched by their folder
   * path.
   * Defaults to `[]`.
   */
  ignoredRouteFiles?: string[];
  /**
   * The directory containing file system routes, relative to the app directory.
   * Defaults to `"./routes"`.
   */
  rootDirectory?: string;
}): Promise<RouteConfigEntry[]>;
//#endregion
export { flatRoutes };