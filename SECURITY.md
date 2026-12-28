# Security Policy

## Supported Versions

The following versions are currently being supported with security updates:

| Version       | Supported          |
| ------------- | ------------------ |
| 8.x           | :white_check_mark: |
| 7.x           | :white_check_mark: |
| 6.x and below | :x:                |

## Scope and Threat Model

We publish security advisories and request CVEs when React Router fails to uphold a security boundary that applications reasonably rely on. Reports outside this scope are still welcome — report them through a [GitHub Security Advisory](https://github.com/remix-run/react-router/security/advisories/new). We fix valid ones as regular bugs, without an advisory or CVE by default, though we may choose to publish one if an issue is unusually severe or easy to exploit.

If you aren't sure whether an issue is in scope, report it privately as described below and we'll help determine that.

This scope is published as of December 2026.

### What React Router Trusts

- **Application code and configuration.** Route definitions, route modules, loaders, actions, middleware, and build or server configuration are written by the application's developers and are trusted.
- **The hosting environment.** The runtime, the server or platform invoking the adapter (such as Node.js, Express, Cloudflare Workers, or AWS API Gateway), and any reverse proxy in front of the application are trusted. Forwarded headers such as `X-Forwarded-Host` and `X-Forwarded-Proto` are only read by production server adapters when configured to trust a proxy (with the exception of `@react-router/architect` on v7 unless `useRequestContextDomainName: true` is set; the non-production `react-router dev` and `vite preview` servers also read `X-Forwarded-Proto`), and any trusted proxy is expected to set or overwrite them.

Everything that arrives over the network is untrusted: request URLs, headers, cookies, bodies, and any data derived from them.

### In Scope

Examples of issues that are generally in scope include:

- Bypasses of route middleware, so that a loader or action runs without the middleware that guards it
- Cross-site scripting through markup or script content that React Router generates
- Requests that make the server adapters build a `Request` whose origin or intended URL differs from the one the server received
- Access to server-only code or data from the client
- Denial of service where a small request causes a disproportionate amount of work
- Exposure of server error details that React Router documents as sanitized in production

### Out of Scope

Examples of issues that are generally out of scope include:

- **Application-level input validation.** Validating user-supplied URLs and redirect targets is the application's responsibility. React Router applies best-effort checks to destinations passed to navigation, redirect, form, and path-building APIs (such as `redirect()`, `<Link to>`, `navigate()`, `href()`, and `generatePath()`), but these are hardening, not a security boundary, and should not be relied on to make untrusted input safe.
- **Authorization outside the router.** Guarding routes by matching the request path in non-React Router server middleware (such as Express middleware), a proxy, or a loader on another route. The path a route matches can differ from the raw request path in encoding and normalization. Use React Router [route middleware](https://reactrouter.com/how-to/middleware#authentication) to protect routes.
- **Pre-existing vulnerabilities.** Attacks that require an existing vulnerability in the application or another dependency, such as prototype pollution, arbitrary object injection, or cross-site scripting.
- **Missing resource limits.** Denial of service that depends on very large or very frequent requests reaching an application with no body-size, rate, or timeout limits at the server or proxy.
- **Browser-mitigated attacks and non-compliant browsers.** Attacks that only work in browsers that do not implement standard controls — or that are already mitigated by standard browser controls such as the Same-Origin Policy, CORS preflight, or `SameSite` cookies. React Router's `Origin` header check on action submissions (configured via `allowedActionOrigins`) is best-effort hardening, not a standalone CSRF security boundary.
- **Unsupported versions.** Versions not listed under Supported Versions, including Remix v2 and its `@remix-run/*` packages.

### Unstable Features

React Router ships some features in an unstable state so they can be tested and refined before they are stabilized. An unstable feature is one you explicitly opt in to through an API, option, flag, or config value with an `unstable_` prefix. As described in our [API Development Strategy](https://reactrouter.com/community/api-development-strategy), unstable features are not recommended for production use.

Security issues that only affect unstable features are outside the scope of this policy: we fix them as regular bugs, and you should still report them through a [GitHub Security Advisory](https://github.com/remix-run/react-router/security/advisories/new). If an issue also affects stable features in an application that has not opted in to the unstable feature involved, it is in scope even if you found it through an unstable code path.

## Reporting a Vulnerability

We take security bugs in React Router seriously. We appreciate your efforts to responsibly disclose your findings, and will make every effort to acknowledge your contributions.

To report a security issue, please use the GitHub Security Advisory [Report a Vulnerability](https://github.com/remix-run/react-router/security/advisories/new) feature.

The React Router team will send a response indicating the next steps in handling your report. After the initial reply to your report, our team will keep you informed of the progress towards a fix and full announcement, and may ask for additional information or guidance.

Generally, the full process will look something like this when we receive a new advisory via Github:

- If the advisory is valid, we'll move it into `Draft` status as we begin our investigation
- We'll inform common hosting platforms of the vulnerability so they can make any preventative changes on their end even before the vulnerability is fixed/published
  - If you are a hosting provider and you want to be notified right away, please email us at [hello@remix.run](mailto:hello@remix.run) and we'll get you added
- We'll publish a new version of React Router with a fix
- We'll update our own sites with the new version
- After a period of time, potentially up to a month or so, we'll publish the advisory
  - This gives application developers time to update their applications to the latest version before we make the details of the advisory public

Report security bugs in third-party modules to the person or team maintaining the module. You can also report a vulnerability through the [npm contact form](https://www.npmjs.com/support) by selecting "I'm reporting a security vulnerability".
