# Security Policy

## Supported Versions

The following versions are currently being supported with security updates:

| Version       | Supported          |
| ------------- | ------------------ |
| 8.x           | :white_check_mark: |
| 7.x           | :white_check_mark: |
| 6.x and below | :x:                |

## Unstable Features

React Router ships some features in an unstable state so they can be tested and refined before they are stabilized. An unstable feature is one you explicitly opt in to through an API, option, flag, or config value with an `unstable_` prefix. As described in our [API Development Strategy](https://reactrouter.com/community/api-development-strategy), unstable features are not recommended for production use.

Security issues that only affect unstable features are outside the scope of this policy:

- We fix them as regular bugs. Report them through a [GitHub Security Advisory](https://github.com/remix-run/react-router/security/advisories/new)
- By default, we do not publish advisories or request CVEs for them, though we may choose to do so if an issue is unusually severe or easy to exploit
- If an issue also affects stable features in an application that has not opted in to the unstable feature involved, it is covered by this policy even if you found it through an unstable code path, and should be reported as described below
- If you aren't sure whether an issue affects stable features, report it privately as described below and we'll help determine its scope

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
