---
name: site-crawl
description: Crawl a website starting from a URL, store page-level SEO metadata in ext_seo_auditor.pages.
inputs:
  type: object
  required: [start_url]
  properties:
    start_url:
      type: string
      format: uri
      description: Origin URL to start crawling from. Crawl is restricted to the same host.
    max_pages:
      type: integer
      default: 10
      minimum: 1
      maximum: 200
      description: Hard cap on the number of pages fetched. Slice 0b targets 5-10.
outputs:
  type: object
  required: [audit_id, pages_crawled]
  properties:
    audit_id:
      type: string
      format: uuid
      description: Newly-created row in ext_seo_auditor.audits.
    pages_crawled:
      type: integer
      description: Number of rows landed in ext_seo_auditor.pages for this audit.
tables:
  - ext_seo_auditor.audits
  - ext_seo_auditor.pages
risk_class: low
---

Crawl4AI-backed BFS crawl bounded to the start URL's host. For each page hit,
extracts `<title>`, meta description, the first `<h1>`, a word count from the
extracted markdown, and the full markdown body. One row per page lands in
`ext_seo_auditor.pages`, linked to a single `ext_seo_auditor.audits` row that
tracks run status (running -> done | failed).
