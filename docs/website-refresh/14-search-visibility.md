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
- Use actual employer examples and approved program data to improve existing guides. Check that each page still answers its main question early and gives readers a relevant next step.

[Google Search guidance for AI features](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) · [OpenAI crawler documentation](https://developers.openai.com/api/docs/bots) · [Bing AI Performance](https://blogs.bing.com/webmaster/2026/2/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview/)
