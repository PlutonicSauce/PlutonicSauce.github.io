# Portfolio maintenance

The home page uses plain HTML, CSS and JavaScript. Cloudflare Pages serves the checked-in files. The three featured cards are hand-edited in `index.html`. The project archive is rendered into the marked block from `projects.json`, including the expandable list. Visitors can read and expand it with JavaScript disabled.

## Set up synchronization

1. Merge the reviewed portfolio pull request into `master`, the repository’s default branch.
2. In GitHub **Settings → Actions → General → Workflow permissions**, enable **Allow GitHub Actions to create and approve pull requests**. The sync uses this permission to open review PRs. It does not approve or merge them.
3. In **Settings → Secrets and variables → Actions**, add the secret `OPENAI_API_KEY` for automatic descriptions. The seeded projects already have written descriptions and work without a key. Optionally set the repository variable `PORTFOLIO_OPENAI_MODEL` to a Responses API model supporting Structured Outputs. The default is `gpt-5.4-mini`.
4. **Actions → Sync portfolio projects → Run workflow** starts an immediate run. Leave **Publish** on to apply the configured mode, or turn it off for a preview in the run summary. The schedule runs daily at 11:23 UTC.

GitHub supplies a short-lived `GITHUB_TOKEN` for commits and PRs. Public discovery uses that token by default and can fall back to anonymous reads on public repositories outside the token's scope. If public reads hit the anonymous limit, set a read-only `PORTFOLIO_GITHUB_TOKEN` repository secret for discovery. Keep API keys in Actions secrets.

## Edit the catalog

Make changes in [projects.config.json](projects.config.json), then run the workflow. Repository names are case-insensitive. Use `owner/repository` for projects under another account or organization.

| Setting | Effect |
| --- | --- |
| `include: true` | Consider a public repository explicitly, including external repositories and forks you want to show. Featured, profile, portfolio and empty repositories are still protected where identified by the hard exclusions. |
| `exclude: true` | Remove the project from the catalog. This takes priority over include and hide. |
| `hidden: true` | Hide a project and keep its last catalog entry so it can be restored. |
| `title`, `description`, `technologies` | Override discovered values. A complete written entry skips model calls. |
| `lockDescription: true` | Require a written description and reuse the last title and technologies for any fields without overrides. A new entry can still use the model to fill missing fields. |
| `github`, `demo` | Set an HTTPS URL, or use `null` to hide that link. By default GitHub points to the canonical repository, and Live demo uses its GitHub homepage. |
| `order` | Lower numbers appear first. Unordered entries follow by creation year and title. |
| `featured` | List repository slugs for the featured cards. Update this list whenever you change the featured selection. |
| `publish` | `pull-request` opens or updates a review PR from `automation/portfolio-projects`. `automatic` pushes changes to the default branch if its protections allow the Actions bot to push. |

Edit the configuration on the default branch or in your own PR. The workflow manages its review branch and may replace its commits. The preview run reports changes and items that need review. Unknown or thin repositories stay out of the catalog until supported by evidence or a handwritten entry. An existing description is retained if new evidence is inconclusive.

## Change detection and deployment

The workflow starts with GitHub's public repository metadata. If metadata changed, it checks the default branch commit and fingerprints up to ten ranked implementation files. Unchanged source, dependency-only updates, and formatting normalized by the fingerprint skip model calls. It can analyze up to three projects per run. For a changed project it sends at most five code excerpts, a README excerpt, up to two manifest excerpts, a short directory outline and the overlap with recent GitHub-authored code files. File contents are untrusted input. Model output must cite a verbatim quote from an implementation excerpt to enter the catalog. Projects needing a decision appear in the run summary.

Actions caches the fingerprints and prior analyses separately from the committed catalog. Incomplete API runs leave the live catalog in place. The workflow pushes only if the generated public HTML changed, so Actions cache updates never cause a deployment. With the existing Git integration, merging a review PR or pushing a catalog change in automatic mode lets Cloudflare Pages build it as usual. If you configure Pages build watch paths later, include `index.html` and the site's other static assets.

## Local checks

From the repository root with Node.js 24 or newer:

```sh
node --test scripts/portfolio/*.test.mjs
node scripts/portfolio/sync.mjs --check
python3 -m http.server 8781
```

Use `node scripts/portfolio/sync.mjs --render` to regenerate the HTML from committed data without API calls. To run discovery locally, set `GH_TOKEN` and optionally `OPENAI_API_KEY` in the environment and run `node scripts/portfolio/sync.mjs`. The local command updates files only. It never pushes changes.

## Site and artwork

- The portfolio is buildless. Keep Cloudflare Pages pointed at the existing repository and root. A review branch receives a separate Pages preview.
- The portfolio lap is an original Canvas driving game. The route, grip and timing logic live in `assets/lap/course.mjs`, and the browser controls and artwork live in `assets/lap/game.mjs`. Keep the checkpoint links in the same order as the gates. Lap times stay in the visitor’s browser.
- Wake Study is an optional graphics experiment under About. Its two original plates are generated by `python3 scripts/art/render-wake.py` with NumPy and Pillow. The script accepts an optional output directory and roll angle in radians. No Python dependencies are needed for deployment.
- `assets/wake/flow.mjs` pairs a low-resolution WebGL 2 feedback texture with a second pass that displaces and composites the surface and thermal plates. The renderer lowers resolution under sustained slow frames and idles after the wake settles. Motion preferences, missing WebGL, and context loss expose the same static artwork.
- The Clayzer walkthrough uses screenshots captured from the real UI at Clayzer commit `bfd21c6`, running in read-only mode against its checked-in demo pack. The Case screen also loads its matching reference fixture. The aerial imagery is from USDA NAIP. The Insider diagram models the repository's trade checks. The MissionPay image was captured from the locally running frontend prototype and shows mock data.
- The web résumé is `resume.html`. Update it directly, then check it in the browser and print preview. It uses the public contact details on the GitHub profile.
- With the site being served, run `node scripts/portfolio/browser-smoke.cjs http://127.0.0.1:8781/` with Playwright and Chromium available. To point at a local installation, supply its module path with `PLAYWRIGHT_MODULE`. Use `PLAYWRIGHT_CHANNEL=chrome` for installed Google Chrome. This covers the desktop and mobile layouts, the thermal and evaluation controls, navigation, the archive, reduced motion, and JavaScript-disabled content.
