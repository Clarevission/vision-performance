# Search visibility and search experience

## Which pages answer which searches

| Search intent | Primary page |
| --- | --- |
| Occupational vision in Alberta or workplace vision services | [Homepage](/) |
| Occupational vision programs for employers | [Occupational vision service](/solutions/occupational-vision) |
| How to set up an occupational vision program | [Employer implementation guide](/resources/occupational-vision-program-guide) |
| Employer prescription safety eyewear programs | [Prescription safety eyewear service](/solutions/prescription-safety-eyewear) |
| Workplace visual ergonomics services or workstation reviews | [Visual ergonomics service](/solutions/visual-ergonomics) |
| Workplace eye health education or staff training | [Workplace eye health education](/solutions/workplace-eye-health) |
| On-site or mobile vision clinics for employers | [Mobile clinic development and pilot interest](/mobile-clinics) |

## Checks with each release

1. Run `npm run check` and `npm test`. Verify key landing pages, navigation and enquiry flows with `npm run test:e2e` where a browser is available.
2. For a changed public page, check its title, search description, canonical URL, visible offer, relevant internal links and mobile enquiry path. Use the existing URL for revisions and a permanent redirect if a URL must change.
3. Set or update the page’s `lastmod` to the date of a substantive content, structured data or internal link change. Keep it optional for pages without a reliable date. Verify public canonical URLs appear in [the sitemap](https://visionperformanceinc.ca/sitemap.xml).
4. After a major release, use [Google Search Console](https://search.google.com/search-console) URL Inspection on the affected pages and [Bing Webmaster Tools](https://www.bing.com/webmasters/) URL Inspection for Bing. Check both the live test and the engine’s indexed status. Submit major changes for recrawl where supported.
5. Keep offers, addresses, service areas, author attribution and mobile pilot availability consistent in visible content and markup. Check the public host’s crawler and preview rules if a search or AI engine stops finding a page.

## Measure monthly

- In Google Search Console, compare the most recent 28 complete days with the previous period using Web search and Canada. Review impressions, clicks, CTR and average position by non-branded query and landing page. Track the four available services and mobile pilot interest on their own URLs.
- Review Bing organic visibility and Bing’s AI Performance report when data is available. Record cited URLs and grounding queries by month.
- Compare employer enquiries and mobile pilot interest from organic landing pages when conversion analytics are available. Check which visitors reach a relevant enquiry form, where they leave and which pages generate qualified leads.
- Use the [accepted enquiry measurement report](15-enquiry-measurement.md) for server-recorded counts by source and landing page. It does not measure total visits or conversion rates, and source labels are inferred rather than verified organic attribution.
- Use actual employer examples and approved program data to improve existing guides. Check that each page still answers its main question early and gives readers a relevant next step.

## IndexNow on release

The `Notify IndexNow after deployment` GitHub Actions workflow runs on pushes to `main`. It compares the previous and current server-rendered public pages, including shared navigation, metadata and structured data. It submits only added, changed or removed public URLs to IndexNow. An unchanged release sends nothing. This covers Bing and participating engines; Google Search Console remains a separate workflow.

The workflow waits for `/health` to report the exact deployed Git commit, and for the public IndexNow ownership file to be reachable with the correct contents. Render supplies `RENDER_GIT_COMMIT`; if deploying elsewhere, provide the full deployed SHA through that environment variable. No submission occurs before these checks pass. Neither a server restart nor a page visit triggers a submission.

The ownership key in `lib/indexnow.js` and `public/<key>.txt` is a public protocol verification file, not an account credential. No GitHub or Bing account secrets are required. Keep both copies in sync if rotating it.

To preview a comparison between two checkouts:

```sh
node scripts/indexnow.js /path/to/previous-checkout FULL_CURRENT_COMMIT_SHA --dry-run
```

To submit that comparison after production is deployed, use `--submit`. HTTP 200 means received; HTTP 202 means received with ownership validation pending. Neither response confirms indexing. Rejected requests fail the workflow. If deployment times out, rerun the failed workflow after the matching release is live. If a newer release has superseded it, compare the last successfully notified revision with the current release using the CLI instead, so changes from the skipped release are included.

## December 8, 2026 indexing audit

The guide, visual ergonomics, workplace eye health and resources URLs returned HTTP 200 with `index, follow`, no `X-Robots-Tag` restriction, one correct self-referencing canonical, one H1 and valid JSON-LD. All four were present in the production sitemap and had crawlable internal links. The guide had links from the homepage, resources, safety eyewear guide and occupational vision service. Every one of the 33 sitemap URLs returned HTTP 200. The robots file allows these pages and lists the canonical sitemap.

Google Search Console under the verified VPI business account accepted indexing/recrawl requests for all eight PR #35 URLs and the sitemap. At inspection, the homepage, occupational vision service, prescription safety eyewear service and safety eyewear guide were indexed. The new guide, visual ergonomics and workplace eye health URLs were unknown; resources was discovered but not indexed. Bing also accepted all eight URLs and the sitemap. These are submission results, not confirmation of subsequent indexing. No blocking technical defect was found in the HTTP, metadata, sitemap or internal-link checks; search engines still decide whether and when to index.

[Google Search guidance for AI features](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) · [OpenAI crawler documentation](https://developers.openai.com/api/docs/bots) · [Bing AI Performance](https://blogs.bing.com/webmaster/2026/2/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview/)
