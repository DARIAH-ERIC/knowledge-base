# @dariah-eric/maintenance

Recurring **data-cleanup** operations that modify data — distinct from `@dariah-eric/audit` (read-only
checks, never mutates). Each script runs as a
dry run by default and only mutates when passed `--apply`.

For the `data:clean:*` scripts the detection and mutation logic is the **same shared implementation**
the admin dashboard's Maintenance page uses (in `@dariah-eric/database`), so the CLI and the dashboard
can never diverge on what counts as, say, an "unused" asset.

## scripts

### versions

Every script here writes to **all** of a document's versions, draft and published alike.

Scoping a maintenance script to `entity_status = 'published'` reads as the safe choice and is the
opposite. The CMS edit pages call `ensureDraftVersion` and render the draft
(`latestEditableEntityVersionWhere` prefers it), so a fix that lands only on the published version is
invisible to editors — and is undone the next time somebody opens that item and saves, because the
untouched draft then publishes over it. Nothing surfaces the divergence either: these scripts touch
`content_blocks` and the subtype tables but never `entity_versions`, so `updated_at` does not move
and `document_lifecycle.state` still reads `published`.

That last property is also what makes writing to the draft safe: it cannot flip an item to
`published_with_changes` or manufacture a draft that an editor then has to reconcile.

Matching is done **per version**, never across versions pooled together: evaluated over a draft and a
published version at once, a check like "exactly one block uses this" would count everything twice.

### `data:clean:unused-assets`

Finds assets that are not referenced anywhere — neither by a foreign key to `assets.id` (columns
discovered from the Postgres catalog, so new references are covered automatically) nor embedded by
`key` in any rich-text (`jsonb`) field. Writes a TSV report to `.cache/unused-assets.tsv`.

```bash
pnpm --filter @dariah-eric/maintenance run data:clean:unused-assets            # dry run (report only)
pnpm --filter @dariah-eric/maintenance run data:clean:unused-assets -- --apply # delete rows + objects
pnpm --filter @dariah-eric/maintenance run data:clean:unused-assets -- --apply --backup  # + download to .cache/unused-assets/ first
```

The unused set is recomputed at deletion time, so a reference added since the report protects the
asset. With `--backup`, each object is downloaded before deletion and a failed backup aborts that
asset's removal.

Requires `DATABASE_HOST`, `DATABASE_NAME`, `DATABASE_PASSWORD`, `DATABASE_PORT`, `DATABASE_USER` and
`S3_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_HOST`, `S3_PORT`, `S3_PROTOCOL`, `S3_SECRET_KEY` in the
environment.

### `data:deduplicate:assets`

Finds binary-identical image assets in the database/object store and rewrites every reference to one
canonical asset. Writes a TSV report to `.cache/duplicate-assets.tsv`.

```bash
pnpm --filter @dariah-eric/maintenance run data:deduplicate:assets                         # dry run (report only)
pnpm --filter @dariah-eric/maintenance run data:deduplicate:assets -- --label hiring-banner # narrow the scan
pnpm --filter @dariah-eric/maintenance run data:deduplicate:assets -- --canonical-key images/...
pnpm --filter @dariah-eric/maintenance run data:deduplicate:assets -- --label hiring-banner --apply
```

Duplicates are matched by mime type, file size, dimensions and SHA-256 hash of the stored object.
The oldest asset is canonical by default; pass `--canonical-key` to force one after reviewing the
report. The script rewrites both foreign-key references to `assets.id` and exact asset-key strings in
JSON/rich-text fields. It does not delete stale rows or objects — run
`data:clean:unused-assets` afterwards to review and remove the now-unused duplicates.

Requires the same `DATABASE_*` and `S3_*` environment variables as `data:clean:unused-assets`.

### `data:clean:empty-content-blocks`

Removes semantically empty `rich_text` content blocks (empty paragraphs, stray hard breaks,
whitespace) — accordion items are left alone. Writes a TSV report to `.cache/empty-content-blocks.tsv`.

```bash
pnpm --filter @dariah-eric/maintenance run data:clean:empty-content-blocks            # dry run
pnpm --filter @dariah-eric/maintenance run data:clean:empty-content-blocks -- --apply # delete
```

The empty set is recomputed at deletion time, so a block edited to have content since the report is
protected. Only the database is touched (needs the `DATABASE_*` env vars).

### `data:clean:unused-social-media`

Finds social-media entries not referenced by any project, organisational unit, service, or report
(referencing columns discovered from the Postgres catalog). Social-media rows are only ever linked by
id, so a foreign-key check is exhaustive. Writes a TSV report to `.cache/unused-social-media.tsv`.

```bash
pnpm --filter @dariah-eric/maintenance run data:clean:unused-social-media            # dry run
pnpm --filter @dariah-eric/maintenance run data:clean:unused-social-media -- --apply # delete
```

The unused set is recomputed at deletion time. Only the database is touched (needs the `DATABASE_*`
env vars).

### `data:normalise:identifier-urls`

Rewrites `persons.orcid` and `organisational_units.ror` to canonical urls (`https://orcid.org/…`,
`https://ror.org/…`). The forms store canonical urls, so this is only needed for values saved before they did. Writes a TSV report to
`.cache/identifier-urls.tsv`.

```bash
pnpm --filter @dariah-eric/maintenance run data:normalise:identifier-urls            # dry run (report only)
pnpm --filter @dariah-eric/maintenance run data:normalise:identifier-urls -- --apply # write canonical urls
```

A value that holds no recognisable ORCID or ROR id is left untouched and listed in the report with
`action=unrecognised` for a human to look at — the script never guesses. Normalisation is idempotent
and runs per version row, so a document's draft and published copies are both corrected. Only the
database is touched (needs the `DATABASE_*` env vars).
