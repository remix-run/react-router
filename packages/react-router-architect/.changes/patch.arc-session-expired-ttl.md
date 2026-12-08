Don't return expired sessions from `createArcTableSessionStorage` when the `ttl` attribute is set

- DynamoDB removes expired items lazily (often hours later), and reads still return them until then, so `getSession` now treats an item whose TTL has passed as missing, matching the memory and file session storages
