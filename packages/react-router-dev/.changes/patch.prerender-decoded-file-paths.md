Write prerendered files for paths with spaces or non-ASCII characters using decoded file names

- `/blog/café` is now written to `blog/café/index.html` instead of `blog/caf%C3%A9/index.html`. Static file servers decode the URL before looking up a file, so these pages and their `.data` files returned a 404.
