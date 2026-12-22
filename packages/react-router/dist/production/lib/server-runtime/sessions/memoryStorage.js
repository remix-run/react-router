/**
 * react-router v8.5.5
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */
import { createSession, createSessionStorage } from "../sessions.js";
//#region lib/server-runtime/sessions/memoryStorage.ts
/**
* Creates and returns a simple in-memory SessionStorage object.
*
* Intended for local development and testing. It does not scale beyond a single
* process, and all session data is lost when the server process stops/restarts.
*
* @public
* @category Utils
* @mode framework
* @mode data
* @mode rsc
* @param options Options for creating the in-memory session storage.
* @returns A {@link SessionStorage} object that stores session data in memory.
*/
function createMemorySessionStorage({ cookie } = {}) {
	let map = /* @__PURE__ */ new Map();
	let storage = createSessionStorage({
		cookie,
		async createData(data, expires) {
			let id = crypto.randomUUID();
			map.set(id, {
				data,
				expires
			});
			return id;
		},
		async readData(id) {
			if (!isValidSessionId(id)) return null;
			if (map.has(id)) {
				let { data, expires } = map.get(id);
				if (!expires || expires > /* @__PURE__ */ new Date()) return data;
				if (expires) map.delete(id);
			}
			return null;
		},
		async updateData(id, data, expires) {
			if (!isValidSessionId(id)) return;
			map.set(id, {
				data,
				expires
			});
		},
		async deleteData(id) {
			if (!isValidSessionId(id)) return;
			map.delete(id);
		}
	});
	return {
		...storage,
		async getSession(cookieHeader, options) {
			let session = await storage.getSession(cookieHeader, options);
			return isValidSessionId(session.id) ? session : createSession();
		},
		async commitSession(session, options) {
			return storage.commitSession(isValidSessionId(session.id) ? session : {
				...session,
				id: ""
			}, options);
		}
	};
}
function isValidSessionId(id) {
	return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}
//#endregion
export { createMemorySessionStorage };
