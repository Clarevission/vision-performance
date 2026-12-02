# VPI search visibility: SEO, GEO and AEO

## Review and implemented changes — 2 December 2026

The repository already provides server-rendered pages, unique titles and descriptions,
canonical URLs, redirects for retired URLs, responsive images, an XML sitemap,
Organization and software markup, and noindex for authenticated apps. These are
existing capabilities, not new work in this change.

This change adds stable organization, website, page, breadcrumb and software identities;
connects the corporate product pages with their published software entities; gives
About, Contact and collection pages appropriate page types; and removes the default
Article social type from commercial pages. Error and noindex pages omit structured data.

Visible FAQs on the homepage and both product summaries answer what VPI does, who
the software serves and how to enquire. Their structured answers use the same source
as the visible text. Existing mobile-clinic FAQ markup is preserved. No clinic launch,
certification, review, price, clinical licence or product integration is invented.

Automated checks cover visible/schema parity, entity relationships and exclusion of
error and noindex pages, alongside the existing site regression suite.

## Launch and measurement tasks requiring account access

1. Verify a domain property in Google Search Console using the DNS record supplied
   by Google. Submit https://visionperformanceinc.ca/sitemap.xml. Inspect the homepage,
   both product pages and representative service pages after deployment. Check the
   selected canonical, crawl/index status and rendered content. DNS verification
   cannot be completed from this repository alone.
2. Verify Bing Webmaster Tools, submit the sitemap and inspect the same URLs.
3. Record the deployment date and a baseline: indexed pages, impressions, clicks,
   queries, organic landing pages, product-site outbound clicks and qualified enquiries.
   Compare 28-day windows and review monthly; a new site may have little baseline data.
4. Check structured data using Google's Rich Results Test and Schema.org Validator.
   Valid FAQ markup does not guarantee FAQ rich results. Eligibility is restricted;
   do not report markup validity as ranking improvement or an AI citation.
5. Review the actual hosting/CDN firewall and bot rules. The repository's robots.txt
   allows public crawling and disallows /api/. It cannot prove CDN bot accessibility.
   Preserve private-route authentication and noindex headers.
6. Set up or update business profiles only with an accurate business name, contact
   details and eligibility. A published mailing address alone does not establish
   eligibility for a customer-facing clinic listing. No clinical service is live yet.

## Content priorities

| Audience and intent | Preferred page | Next editorial work |
| --- | --- | --- |
| Alberta contractor evaluating H&S software | /technology/safetyos | Verified screenshots, workflow walkthrough, deployment requirements and buyer questions |
| Canadian optometry practice evaluating software | /technology/mires | Verified scheduling-to-dispensary workflow, migration questions and integration scope |
| Employer planning workforce vision services | /solutions/occupational-vision | Program eligibility, authorization, replacement and reporting examples, clearly marked as in development |
| Employer seeking onsite eye care | /mobile-clinics | Maintain planned status; publish verified coverage and provider details only when established |
| Employer evaluating eyewear programs | /solutions/prescription-safety-eyewear | Publish the actual employer guide after subject-matter review |

The resources page currently advertises guides in preparation. Publishing reviewed,
substantive guides is the largest remaining content opportunity. Use real examples,
named authors/reviewers with verified credentials, sources for clinical or legal claims,
and meaningful revision dates. Link guides to relevant product/service pages. Do not
create near-identical town pages, fabricated case studies or unsupported comparisons.

Keep SafetyOS and Mires product sites consistent with these corporate summaries.
Their repositories and analytics have not been audited in this change. Command Centre
remains an internal platform, not a commercial product.

## AI and answer visibility

Use concise, directly answerable text, consistent entity names, accessible public HTML
and factual structured data. There is no guaranteed placement in AI answers and no
special schema that guarantees inclusion. Do not treat an llms.txt file, bot traffic or
a manually observed citation as a substitute for measured qualified leads.

Monthly, sample relevant questions about VPI and its verified offerings in search and
AI tools. Record date, tool, question, cited URL and accuracy; results vary by context.
Track actual AI referrals where available without claiming complete attribution.

References checked for this implementation:
- https://developers.google.com/search/docs/appearance/ai-features
- https://developers.google.com/search/docs/appearance/structured-data/sd-policies
- https://developers.google.com/search/blog/2023/08/howto-faq-changes

## Release

Run `npm run check` and `npm test`. Review the pull request, merge through the normal
deployment process, and verify production URLs and account reports after deployment.
This change does not itself verify webmaster accounts, publish guides, alter DNS or
deploy the website.
