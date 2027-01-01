Fix route branch ranking to use a valid strict weak ordering

- Equal-score route branches now tie-break by flattened (depth-first) position instead of a `childrenIndex` comparator that returned `0` for non-sibling routes, whose equivalence was not transitive
- Existing equal-score behavior is preserved: sibling routes with identical paths still match in declaration order, child branches still come before their parents, and exploded optional-segment variants keep their required-before-omitted order
