// 1. get all tags sorted by creation date
// 2. get all commits between current and last tag that changed ./packages using `git`
// 3. check if commit is a PR and get the number,title,body using `gh`
// 4. skip PRs reverted within the release, along with their reverts
// 5. get issues that are linked in the PR using `gh api`
// 6. comment on PRs and issues with the release version using `gh issue comment` and `gh pr comment`
// 7. close issues that are referenced in the PRs using `gh issue close`

import semver from "semver";
import { parseArgs } from "node:util";
import { logAndExec } from "./utils/process.ts";

let PACKAGE_NAME = "react-router"; // Package name used in git tags: react-router@x.x.x
let DIRECTORY_TO_CHECK = "packages/.";
let GITHUB_REPOSITORY = "remix-run/react-router";
let PR_LABELS_TO_REMOVE = "awaiting release";
let ISSUE_LABELS_TO_REMOVE = "awaiting release";
let ISSUE_LABELS_TO_KEEP_OPEN = "🗺 Roadmap";

let isIssueCache = new Map<number, boolean>();

let { values } = parseArgs({
  strict: true,
  options: {
    "dry-run": {
      type: "boolean",
    },
    release: {
      type: "string",
    },
  },
});

let DRY_RUN = values["dry-run"];
let RELEASE = values.release;

if (RELEASE) {
  invariant(
    semver.valid(RELEASE),
    `Expected --release to be a semver version, got ${RELEASE}`,
  );
}

if (DRY_RUN) {
  console.log("⚠️ Running in dry-run mode -- no changes will be made");
}

let { latest, previous } = findBoundingTags(RELEASE);

// Find the git comments between the tags
let gitCommits = getCommits(previous, latest);

// Find any PRs associated with those commits
let mergedPrs = await findMergedPRs(gitCommits, latest);

// Skip PRs reverted within this release, and their reverts
let { prs, reverted } = filterRevertedPrs(mergedPrs);
for (let { original, revert } of reverted) {
  debug(`> skipping PR #${original} and its revert #${revert}`);
}

// Find the issues each PR closes
let prsWithIssues = prs.map((pr) => ({
  number: pr.number,
  issues: getClosedIssues(pr),
}));

let plural = prs.length > 1 ? "s" : "";
debug(
  `> found ${prs.length} merged PR${plural} that changed ${DIRECTORY_TO_CHECK}`,
);

// Comment on PRs + comment on/close linked issues
for (let pr of prsWithIssues) {
  await commentOnPrAndLinkedIssues(pr, latest);
}

function findBoundingTags(release?: string) {
  // Determine the tags making up the delta from the prior release to this release
  let packageRegex = new RegExp(`^${PACKAGE_NAME}@`);
  let stdout = logAndExec(
    [
      "git tag",
      `-l ${PACKAGE_NAME}@*`,
      "--sort -creatordate",
      "--format %\\(refname:strip=2\\)",
    ],
    true,
  );
  let stableGitTags = stdout
    .split("\n")
    .map((tag): Tag => ({ raw: tag, clean: tag.replace(packageRegex, "") }));

  let latest = release
    ? stableGitTags.find(
        (tag) =>
          tag.raw === `${PACKAGE_NAME}@${release}` || tag.clean === release,
      )
    : stableGitTags[0];
  invariant(latest, `No stable release found for ${release}`);

  let expectedMajor = semver.major(latest.clean);
  if (semver.minor(latest.clean) === 0 && semver.patch(latest.clean) === 0) {
    expectedMajor -= 1;
  }
  let previous = stableGitTags.find(
    (t) => t.clean !== latest.clean && semver.major(t.clean) === expectedMajor,
  );
  invariant(
    previous,
    `No previous stable release found for prior major version ${expectedMajor}`,
  );
  debug(JSON.stringify({ latest, previous }));

  return { previous, latest };
}

function getCommits(from: Tag, to: Tag): Array<Commit> {
  let stdout = logAndExec(
    [
      "git",
      "log",
      "-z",
      "--pretty=format:%H%x00%s%x00%b",
      `${from.raw}...${to.raw}`,
      DIRECTORY_TO_CHECK!,
    ],
    true,
  );

  invariant(stdout.trim() !== "", "No commits found between tags");

  // Commit messages can't contain NUL, so it separates fields and commits
  let fields = stdout.split("\0");
  let gitCommits: Array<Commit> = [];
  for (let i = 0; i < fields.length; i += 3) {
    let [sha, subject, body] = fields.slice(i, i + 3).map((f) => f.trim());
    invariant(/^[0-9a-f]{40}$/.test(sha), `Unexpected commit SHA: ${sha}`);
    gitCommits.push({ sha, subject, body });
  }
  debug(`> commitCount: ${gitCommits.length}`);
  return gitCommits;
}

async function commentOnPrAndLinkedIssues(
  pr: { number: number; issues: Array<number> },
  latest: Tag,
) {
  let prComment = `🤖 Hello there,\n\nWe recently published version \`${latest.clean}\` which includes this pull request. If you'd like to take it for a test run please try it out and let us know what you think!\n\nThanks!`;

  debug(`\nPR: https://github.com/${GITHUB_REPOSITORY}/pull/${pr.number}`);

  if (DRY_RUN) {
    debug(`[dry-run] would comment on PR #${pr.number}`);
  } else {
    // Comment on PR
    logAndExec(["gh", "pr", "comment", String(pr.number), "--body", prComment]);

    // Remove PR labels
    logAndExec([
      "gh",
      "pr",
      "edit",
      String(pr.number),
      "--remove-label",
      PR_LABELS_TO_REMOVE,
    ]);
  }

  let promises = pr.issues.map((issue) => commentOnIssue(issue, latest));

  let results = await Promise.allSettled(promises);
  let failures = results.filter((result) => result.status === "rejected");
  if (failures.length > 0) {
    throw new Error(
      `the following commands failed: ${JSON.stringify(failures)}`,
    );
  }
}

async function commentOnIssue(issue: number, latest: Tag) {
  let issueComment = `🤖 Hello there,\n\nWe recently published version \`${latest.clean}\` which involves this issue. If you'd like to take it for a test run please try it out and let us know what you think!\n\nThanks!`;

  debug(`Issue: https://github.com/${GITHUB_REPOSITORY}/issues/${issue}`);

  let shouldClose = true;
  if (ISSUE_LABELS_TO_KEEP_OPEN) {
    try {
      let labels = getIssueLabels(String(issue));
      console.log("Labels on issue #" + issue + ": " + labels.join(", "));
      shouldClose = !labels.includes(ISSUE_LABELS_TO_KEEP_OPEN);
    } catch (err) {
      debug(`⚠️ Unable to get labels for issue #${issue}: ${String(err)}`);
    }
  }

  if (DRY_RUN) {
    debug(`[dry-run] would comment on issue #${issue}`);
    if (shouldClose) {
      debug(`[dry-run] would close issue #${issue}`);
    }
    debug(
      `[dry-run] would remove label "${ISSUE_LABELS_TO_REMOVE}" from issue #${issue}`,
    );
  } else {
    // Comment on linked issue
    logAndExec([
      "gh",
      "issue",
      "comment",
      String(issue),
      "--body",
      issueComment,
    ]);

    // Close linked issue
    if (shouldClose) {
      logAndExec(["gh", "issue", "close", String(issue)]);
    } else {
      debug(
        `Skipping close of issue #${issue} due to "${ISSUE_LABELS_TO_KEEP_OPEN}" label`,
      );
    }

    // Remove labels from linked issue
    logAndExec([
      "gh",
      "issue",
      "edit",
      String(issue),
      "--remove-label",
      ISSUE_LABELS_TO_REMOVE,
    ]);
  }
}

type MergedPR = {
  number: number;
  url: string;
  body: string;
  commit: Commit;
};

type Tag = {
  clean: string;
  raw: string;
};

type Commit = { sha: string; subject: string; body: string };

/**
 * Issue numbers a PR body closes with one of GitHub's closing keywords, such
 * as `Fixes #123` or `fixes: #123`. The keyword must start a word, so "prefix
 * #12" doesn't match. The numbers may still be PRs rather than issues.
 * https://docs.github.com/en/issues/tracking-your-work-with-issues/linking-a-pull-request-to-an-issue#linking-a-pull-request-to-an-issue-using-a-keyword
 */
function getIssuesClosedViaBody(prBody: string): Array<number> {
  if (!prBody) return [];
  let regex = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s#(\d+)\b/gi;
  return [...prBody.matchAll(regex)].map((match) => Number(match[1]));
}

/**
 * Drops the PRs reverted within the release together with their reverts, so
 * neither gets a release comment and the reverted PR's issues stay open. A
 * revert of a PR from an earlier release is kept.
 */
function filterRevertedPrs(prs: Array<MergedPR>) {
  let reverted: Array<{ original: number; revert: number }> = [];
  for (let revert of prs) {
    let original = findRevertedPr(revert, prs);
    if (original) {
      reverted.push({ original: original.number, revert: revert.number });
    }
  }
  let skipped = new Set(reverted.flatMap((r) => [r.original, r.revert]));
  return { prs: prs.filter((pr) => !skipped.has(pr.number)), reverted };
}

function findRevertedPr(revert: MergedPR, prs: Array<MergedPR>) {
  // A `git revert` commit: This reverts commit <sha>.
  let sha = revert.commit.body.match(/This reverts commit ([0-9a-f]{40})/)?.[1];
  if (sha) return prs.find((pr) => pr.commit.sha === sha);

  // A squash-merged revert PR: Revert "<title>" (#<original>) (#<revert>)
  let number = revert.commit.subject.match(
    /^Revert ".*" \(#(\d+)\)(?: \(#\d+\))?$/,
  )?.[1];
  if (number) {
    return prs.find((pr) => pr !== revert && pr.number === Number(number));
  }
}

type PRResult = { number: number; title: string; url: string; body: string };

async function findMergedPRs(
  commits: Array<Commit>,
  tag: Tag,
): Promise<MergedPR[]> {
  let result = await Promise.all(
    commits.map(async (commit) => {
      let stdout = logAndExec(
        [
          "gh",
          "pr",
          "list",
          "--search",
          commit.sha,
          "--state",
          "merged",
          "--json",
          "number,title,url,body",
        ],
        true,
      );

      let parsed = JSON.parse(stdout);

      if (parsed.length === 0) return;

      let pr = (parsed[0] as PRResult) ?? null;

      if (!pr) return;

      if (pr.title.includes(`Release v${tag.clean}`)) {
        debug(`skipping release PR ${pr.number}`);
        return;
      }

      return { number: pr.number, url: pr.url, body: pr.body, commit };
    }),
  );

  return result.filter((pr: any): pr is MergedPR => pr != null);
}

function getClosedIssues(pr: MergedPR): Array<number> {
  let linkedIssues = getIssuesLinkedToPullRequest(pr.url);
  let issuesClosedViaBody = getIssuesClosedViaBody(pr.body).filter(isIssue);

  debug(JSON.stringify({ pr: pr.number, linkedIssues, issuesClosedViaBody }));

  return [...new Set([...linkedIssues, ...issuesClosedViaBody])];
}

type ReferencedIssueResult = {
  data: {
    resource: { closingIssuesReferences: { nodes: Array<{ number: number }> } };
  };
};

function getIssuesLinkedToPullRequest(prHtmlUrl: string): Array<number> {
  let gql = String.raw;

  let query = gql`
    query ($prHtmlUrl: URI!, $endCursor: String) {
      resource(url: $prHtmlUrl) {
        ... on PullRequest {
          closingIssuesReferences(first: 100, after: $endCursor) {
            nodes {
              number
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      }
    }
  `;

  let stdout = logAndExec(
    [
      "gh api graphql",
      "--paginate",
      `--field prHtmlUrl=${prHtmlUrl}`,
      `--raw-field query='${trimNewlines(query)}'`,
    ],
    true,
  );

  debug(stdout);

  let parsed = JSON.parse(stdout);

  return (
    parsed as ReferencedIssueResult
  ).data.resource.closingIssuesReferences.nodes.map((node) => node.number);
}

// Issues and PRs share numbers, so a closing keyword can point at a PR
function isIssue(number: number): boolean {
  let cached = isIssueCache.get(number);
  if (cached !== undefined) return cached;

  let stdout = logAndExec(
    [
      "gh",
      "api",
      `repos/${GITHUB_REPOSITORY}/issues/${number}`,
      "--jq",
      'has("pull_request")',
    ],
    true,
  );
  let result = stdout === "false";
  if (!result) debug(`> skipping #${number}: not an issue`);
  isIssueCache.set(number, result);
  return result;
}

type IssueLabelsResult = {
  data: {
    repository: { issue: { labels: { nodes: Array<{ name: string }> } } };
  };
};

function getIssueLabels(number: string): Array<string> {
  let gql = String.raw;

  let query = gql`
    query ($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        issue(number: $number) {
          number
          title
          url
          labels(first: 25) {
            nodes {
              name
            }
          }
        }
      }
    }
  `;

  let [owner, repo] = GITHUB_REPOSITORY.split("/");
  let stdout = logAndExec(
    [
      "gh api graphql",
      `--field owner=${owner}`,
      `--field repo=${repo}`,
      `--field number=${number}`,
      `--raw-field query='${trimNewlines(query)}'`,
    ],
    true,
  );

  debug(stdout);

  let parsed = JSON.parse(stdout);

  return (parsed as IssueLabelsResult).data.repository.issue.labels.nodes.map(
    (node) => node.name,
  );
}

function trimNewlines(str: string) {
  return str.replace(/[\n\r]+/g, "").replace(/ +/g, " ");
}

function debug(message: string) {
  console.debug(message);
}

export function invariant(value: boolean, message?: string): asserts value;
export function invariant<T>(
  value: T | null | undefined,
  message?: string,
): asserts value is T;
export function invariant(value: any, message?: string) {
  if (value === false || value === null || typeof value === "undefined") {
    console.warn("Test invariant failed:", message);
    throw new Error(message);
  }
}
