# Cursor pagination

High-volume feed endpoints accept an opaque `cursor` query parameter while
retaining their existing `page` parameter for offset-based compatibility.
When both are supplied, a valid cursor takes precedence.

Paginated responses include:

- `data`: the current page of items
- `nextCursor`: an opaque signed cursor for the next page, or `null`
- `hasMore`: whether another page exists
- `limit`: the requested page size

Cursors contain the keyset position used by the endpoint and are authenticated
with HMAC-SHA256. Treat them as opaque; clients must pass `nextCursor`
unchanged. A malformed, modified, or oversized cursor returns HTTP 400. A
cursor is valid only while the application signing secret remains unchanged.
Configure `APP_SECRET` for deployments; `JWT_SECRET` is used as the fallback
when `APP_SECRET` is not set.

Keyset queries order by the selected indexed fields and a unique ID tie-breaker
where supported, so inserts and deletes before the current position do not
shift the next page. Offset pagination remains supported for clients migrating
to cursors.
