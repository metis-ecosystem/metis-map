# METIS ecosystem map: website files

These files are the public website. They contain no secrets: `config.js` holds only the project address and the *publishable* key.
Never put the secret key, the service_role key or the database password in any of these files.

Files: index.html, app.js, style.css, config.js, metis-mark.png, .nojekyll, vendor/ (two libraries).

## Put the site online (GitHub Pages)
1. On github.com, create a repository (Public, e.g. `metis-map`). If IFPRI has a GitHub organisation, create it there.
2. Click "uploading an existing file", then drag in EVERYTHING from this folder, including the `vendor` folder and `.nojekyll`. Commit.
3. Repository Settings > Pages > Build and deployment: Source "Deploy from a branch", Branch `main`, folder `/ (root)`, Save.
4. After a minute the address appears at the top of that page, like https://YOUR-NAME.github.io/metis-map/
5. In Supabase: Authentication > URL Configuration. Set Site URL to that address (with the trailing slash) and add the same address under Redirect URLs. Invite and password-reset emails need this.
6. Open the address, click Sign in, and test with your admin account.
