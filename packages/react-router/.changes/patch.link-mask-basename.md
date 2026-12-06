Preserve the basename and resolve relative paths when writing a `<Link mask>` to the address bar

- Masked navigations now resolve relative masks from the root and prepend the basename before `history.push`/`replace`, so the address bar matches the link `href`
