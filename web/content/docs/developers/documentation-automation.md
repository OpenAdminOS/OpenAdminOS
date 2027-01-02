---
title: "Documentation automation"
description: "How OpenAdminOS keeps its documentation current."
---

# Documentation Automation

The documentation at docs.openadminos.com is built from `docs/gitbook` by the website in `web/`. `docs/gitbook/SUMMARY.md` sets the sidebar groups and page order.

Hand-authored pages live directly under `docs/gitbook`. Generated pages live under `docs/gitbook/generated` and should not be edited manually.

To add instructions to an agent page, create `docs/gitbook/agents/guides/<agent-slug>.md`. Start with a level-two heading and omit front matter. The generator inserts the guide after the agent description and before the technical reference.

The website build only sees the `web/` folder, so the generator also copies every page listed in `SUMMARY.md` into `web/content/docs`, together with a `manifest.json` of page URLs and redirects for older URLs. Edit `docs/gitbook`, not the copy.

## Add a guide or screenshot

Create the page in `docs/gitbook` and add its title and path to `summaryPage` in `scripts/generate-gitbook-docs.mjs`. The generator rebuilds `SUMMARY.md` from that list. Use relative links to the source Markdown files so the website can resolve both the docs host and preview URLs.

Capture the desktop with synthetic data. Exclude credentials, pairing tokens, private addresses and real tenant details. Crop around the relevant controls, keep enough resolution for magnification and save the WebP in `web/public/screenshots`. You can reuse a screenshot from `web/public/app`. Put each image in its own paragraph with descriptive alt text and a short caption.

```markdown
![Run review showing the organization, permissions and model](/screenshots/review.webp "Check where prompts go before starting the run.")
```

Hover to magnify a detail, or choose **Enlarge** and select **2×** or **4×**. Scroll with the arrow keys after focusing the image area, drag with the mouse or swipe on a touchscreen. Choose **Fit** to see the whole image and press Escape to return to the guide.

## Commands

```sh
npm run docs:generate
npm run docs:check
```

`docs:generate` refreshes `agents/index.json`, rebuilds the summary, regenerates agent/reference pages from manifests, and refreshes the copy in `web/content/docs`.

`docs:check` runs the generator and fails if the checked-in docs or the copy are stale.

## GitHub Action

The documentation workflow runs on commits to `main` that touch app, package, agent, docs, or workflow files. If generated docs change, the workflow opens a pull request instead of pushing directly to `main`.

That keeps the docs self-updating while preserving human review.
