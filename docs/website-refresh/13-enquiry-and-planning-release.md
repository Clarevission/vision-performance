# Enquiry and planning release - 7 December 2026

## Changes

- Homepage: three audience routes, specific supporting copy and a corrected live-product list. Removed the redundant three-card overview.
- Product pages: three-stage workflow walkthroughs, role-specific discussion prompts and direct corporate walkthrough enquiries.
- About: concise founder perspective using the owner's stated optometry and occupational health and safety background; no new licence, client or certification claims.
- Contact: software, employer and partnership routes; topic-specific guidance that preserves typed messages; clear follow-up expectations. Validation, minimum fill time, origin checks and spam protection are unchanged.
- Planning kits: four three-page branded PDFs and four editable Word counterparts, with Markdown retained as an alternative.

## Document sources and maintenance

`scripts/build-planning-kits.py` reads the four public Markdown kits and creates the Word files. Use a Python runtime with python-docx. Generated files carry v1.2, 7 December 2026. Export each final Word file to PDF using an approved document renderer and inspect all pages. The current PDFs were exported with Microsoft Word and rendered with Poppler for visual inspection. Their content remains program preparation rather than confirmation of live service delivery.

Use a new versioned filename when replacing published assets, because assets are cached for a year. Keep the PDF and Word versions paired and update the planning centre and four service pages together. Never populate public templates with worker or patient information.

## Validation

- 74 site checks and syntax checks passed.
- 11 browser journeys passed, covering desktop and narrow mobile layouts, all 12 planning-centre downloads, enquiry-topic guidance, message preservation, product disclosures and existing form/shortlist journeys.
- All four Word files opened in Word; all 12 exported PDF pages were rendered and inspected.

## Remaining product media

No signed-in product screenshots are included in this release. Automatic browser approval rejected access to the signed-in SafetyOS test dashboard for capture because private account information could be exposed. Use an explicitly authorized, sanitized demonstration workspace before capturing any authenticated interface. Do not substitute customer or patient records, or present an invented interface as a screenshot.

Product workflow sections explain the verified existing modules; they are not screenshots or recorded demonstrations.
