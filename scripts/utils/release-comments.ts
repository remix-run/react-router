export type Commit = { sha: string; subject: string; body: string };

/**
 * Issue numbers a PR body closes with one of GitHub's closing keywords, such
 * as `Fixes #123` or `fixes: #123`. The keyword must start a word, so "prefix
 * #12" doesn't match. The numbers may still be PRs rather than issues.
 * https://docs.github.com/en/issues/tracking-your-work-with-issues/linking-a-pull-request-to-an-issue#linking-a-pull-request-to-an-issue-using-a-keyword
 */
export function getIssuesClosedViaBody(prBody: string): Array<number> {
  if (!prBody) return [];
  let regex = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s#(\d+)\b/gi;
  return [...prBody.matchAll(regex)].map((match) => Number(match[1]));
}

/**
 * Drops the PRs reverted within the release together with their reverts, so
 * neither gets a release comment and the reverted PR's issues stay open. A
 * revert of a PR from an earlier release is kept.
 */
export function filterRevertedPrs<T extends { number: number; commit: Commit }>(
  prs: Array<T>,
) {
  let reverted: Array<{ original: number; revert: number }> = [];
  for (let revert of prs) {
    let original = prs.find((pr) => pr !== revert && reverts(revert, pr));
    if (original) {
      reverted.push({ original: original.number, revert: revert.number });
    }
  }
  let skipped = new Set(reverted.flatMap((r) => [r.original, r.revert]));
  return { prs: prs.filter((pr) => !skipped.has(pr.number)), reverted };
}

function reverts(
  revert: { commit: Commit },
  original: { number: number; commit: Commit },
) {
  // A squash-merged GitHub revert: Revert "<title>" (#<original>) (#<revert>)
  let { subject, body } = revert.commit;
  if (
    subject.startsWith('Revert "') &&
    subject.includes(`(#${original.number})`)
  ) {
    return true;
  }
  // A `git revert` commit
  return [...body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)].some(
    (match) => original.commit.sha.startsWith(match[1]),
  );
}
