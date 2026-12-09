#### Setting Response Headers and Status in RSC

RSC Server Functions don't return a `Response`, so until now there was no way to set a cookie or a 4xx status from one without redirecting. This release adds two unstable APIs for RSC Data and RSC Framework modes: `unstable_responseHeaders()` and `unstable_responseStatus()`. They set the headers and status on the response React Router creates for the request, which also carries the revalidated UI.

```tsx
"use server";

import {
  unstable_responseHeaders,
  unstable_responseStatus,
} from "react-router";
import { themeCookie } from "./cookies.server.ts";

export async function setTheme(formData: FormData) {
  let theme = formData.get("theme");
  if (typeof theme !== "string") {
    unstable_responseStatus(400);
    return { error: "Theme is required" };
  }
  unstable_responseHeaders().append(
    "Set-Cookie",
    await themeCookie.serialize(theme),
  );
}
```

Both APIs also work in loaders, actions, resource routes, and middleware (before calling `next()`). They don't apply to a fresh `Response` that middleware returns or throws, and they can't set headers React Router manages, such as `Content-Type` and `Location`. See [Setting Response Headers and Status](https://reactrouter.com/how-to/react-server-components#setting-response-headers-and-status) for the full rules.
