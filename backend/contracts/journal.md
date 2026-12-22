# Journal API contract

> Current implementation reference. The [agreed target contract](v1/journal.md) supersedes the earlier design discussion. Target HTTP operations still require implementation where marked.

`/api/journal` stores a persisted travel journal for each trip, manages private
post photos, generates AI captions, and publishes revocable single-post share
snapshots. Every owner endpoint below uses `Depends(get_current_user)` from
`app.core.auth` (401 without login). Endpoints that take a `trip_id` look up
the trip with `app.trips.service.get_trip_for_user()`, and ID-only owner routes
verify ownership through the persisted `trip_plan` → `journal_book` →
`journal_entry` → `journal_photo` / `journal_post_share` chain; a missing
resource or another user's resource returns 404. `GET /api/journal/ping` and
the public snapshot routes under `/api/journal/shared/{code}` stay public.

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /api/journal/ping` | none | 200 `PingResponse`, public |
| `POST /api/journal` | `JournalCreate` | 201, `JournalRead` (no entries yet); 404 if trip not found; 409 if it already has a journal |
| `GET /api/journal/trip/{trip_id}` | none | 200, `JournalRead` with entries; 404 if trip or journal not found |
| `POST /api/journal/trip/{trip_id}/caption` | `CaptionRequest` | 200, `CaptionRead` (unsaved AI draft); 404 if trip not found; 503 if DeepSeek is unavailable |
| `POST /api/journal/{journal_id}/entries` | `EntryCreate` | 201, `EntryRead`; 404 if journal not found; 422 for invalid text/photos |
| `PATCH /api/journal/entries/{entry_id}` | `EntryUpdate` | 200, `EntryRead`; 404 if entry not found; 422 for invalid text/photos |
| `DELETE /api/journal/entries/{entry_id}` | none | 204; 404 if entry not found or not owned |
| `GET /api/journal/photos/{photo_id}` | none | 200 `image/webp` bytes (`private, no-store`); 404 if photo not found or not owned |
| `GET /api/journal/entries/{entry_id}/photos.zip` | none | 200 `application/zip` attachment of the post's photos; 404 if entry or photo not found |
| `POST /api/journal/{journal_id}/share` | `ShareRequest` | 201, `ShareRead` (owner-only preview); 404 if journal or any selected entry not found |
| `GET /api/journal/entries/{entry_id}/share-link` | none | 200 `PostShareLink` (`url` or `null`); 404 if entry not found or not owned |
| `POST /api/journal/entries/{entry_id}/share-link` | none | 200 `PostShareLink` (creates snapshot or returns active URL); 404 if entry not found or not owned |
| `DELETE /api/journal/entries/{entry_id}/share-link` | none | 204 (revokes snapshot and photo copies); 404 if entry not found or not owned |
| `GET /api/journal/shared/{code}` | none (public) | 200 read-only HTML page for an active 43-char share code; 404 if unknown or revoked |
| `GET /api/journal/shared/{code}/photos/{position}` | none (public) | 200 `image/webp` bytes from the share snapshot; 404 if unknown or revoked |
| `GET /api/journal/moments?page=` | query (optional login) | 200 paginated feed (24 visible posts/page; guests see `public_moment` posts, signed-in members also see member-only posts) |
| `GET /api/journal/moments/{entry_id}/photos/{photo_id}` | none (optional login) | 200 `image/webp` bytes when visible to caller; 404 otherwise |
| `PATCH /api/journal/moments/{entry_id}/like` | `LikeUpdate` (`liked`: bool) | 200 `{liked, like_count}` (signed-in members, idempotent); 401 without login; 404 if post not in Moments |
| `GET /api/journal/moments/{entry_id}/comments` | none | 200 list of `CommentRead` (signed-in members); 401 without login; 404 if post not in Moments |
| `POST /api/journal/moments/{entry_id}/comments` | `CommentCreate` (`text`: 1–500 chars) | 201 `CommentRead` (signed-in members); 401 without login; 422 invalid text |
| `GET /api/journal/{journal_id}/album-link` | none | 200 `AlbumLink` (`url` or `null`); 404 if journal not found or not owned |
| `POST /api/journal/{journal_id}/album-link` | `AlbumCreate` (`posts`: `[{entry_id, updated_at}]`) | 200/201 `AlbumLink`; 409 on stale/duplicate/missing entries or existing active link; 422 empty list |
| `DELETE /api/journal/{journal_id}/album-link` | none | 204 (revokes trip album snapshot and photo copies independently of single-post links) |
| `GET /api/journal/albums/{code}` | none (public) | 200 MYT-grouped read-only HTML album page; 404 if unknown or revoked |
| `GET /api/journal/albums/{code}/photos/{post}/{position}` | none (public) | 200 `image/webp` bytes from the album snapshot; 404 if unknown or revoked |

All schemas are in `app/journal/schemas.py`.
Field-level descriptions and examples are also in [openapi.json](openapi.json)
and at `/docs`.

## Request fields

`JournalCreate`: `trip_id` (integer) and `title` (string, not empty).

`CaptionRequest`: `place` (1–200 characters after trimming) and `details`
(1–2000 characters after trimming).

`EntryCreate`: required `place_name` (1–200 characters after trimming whitespace), `text` (string), `notes` (string or `null`, default
`null`), optional `photos` (up to 9 JPEG/PNG/WebP data URLs or existing private photo URLs), `itinerary_item_id` (the `item_id` of an itinerary item, or `null`;
default `null`), `photo_paths` (list of strings, default `[]`), optional `in_moments` (boolean, default `false`), optional `public_moment` (boolean, default `false`), and optional `verify_itinerary_item` (boolean, default `false`; when `true`, rejects non-null `itinerary_item_id` values that do not resolve within this journal's trip with 422 before modifying photos).

`EntryUpdate`: any subset of `place_name`, `text`, `notes`, `photos`, `itinerary_item_id`,
`photo_paths`, `is_shared` (boolean), `in_moments` (boolean), `public_moment` (boolean), `order` (integer >= 1) and `verify_itinerary_item` (boolean, default `false`). Omitted
fields stay unchanged (all boolean control fields remain optional in OpenAPI / TypeScript). Only `notes`, `place_name`, `photos` and `itinerary_item_id` may be set to
`null`; `null` for the other fields returns 422.

`ShareRequest`: `entry_ids`, a non-empty list of entry IDs from this journal.

## Response fields

`JournalRead`: `journal_id`, `trip_id`, `title`, `entries` (list of
`EntryRead`, sorted by `order`) and `created_at`.

`EntryRead`: `entry_id`, `journal_id`, `text`, `notes`, `place_name`, `itinerary_item_id`, `itinerary_item_status` (`"current"`, `"historical"`, `"missing"`, `"unlinked"` or `null`, resolved only on owner reads via `app.itinerary.service.resolve_item_reference` deduplicated per distinct `item_id`, without reading itinerary tables directly, auto-rebinding historical links, or exposing link status in public shares),
`photo_paths`, `is_shared` (false for a new entry), `in_moments` (boolean), `public_moment` (boolean), `share_link_active` (boolean,
true when the post has an active public share link), `order` (1 = first), and
`created_at` and `updated_at` (ISO 8601 datetimes).

`CaptionRead`: `caption` (string generated via DeepSeek through `app.integrations`).

`PostShareLink`: `url` (relative path `/api/journal/shared/{code}`, or `null` when not shared).

`ShareRead`: `share_id` (string), `entries` and `created_at`. `entries`
contains ONLY the selected entries, each with `is_shared: true`. Entries that
were not selected are never included.

## First-stage runtime behavior

A trip has at most one journal. The first post in the Journal tab creates
the journal automatically when needed. A GET never creates one and returns
404 until it exists. Journals and entries persist, and new entries are private.
PATCH keeps omitted fields and moves an entry to the requested position when
`order` is supplied. Only the trip owner can read or edit its entries.

The existing share endpoint returns an owner-only preview of selected
entries. It does not publish or persist a share. Public sharing is described in the [target contract](v1/journal.md).

## Private photos

Entry create and update accept an optional ordered `photos` array. Include
JPEG, PNG or WebP data URLs for new images, and include a post's existing
private URLs to retain them when editing. Omit `photos` to leave images alone.
Removing all photos requires non-blank text. The server validates image
contents, strips metadata, and stores display-sized WebP bytes transactionally.
Each post allows up to nine photos, up to 5 MiB and 24 megapixels each.
`GET /api/journal/photos/{photo_id}` requires the trip owner. New photo URLs
appear in `photo_paths`; no public sharing URL is created.


## Single-post share links

The trip owner can GET, POST or DELETE `/api/journal/entries/{entry_id}/share-link`.
GET returns the current relative URL or null. POST creates a snapshot of the
saved text, optional place and managed photos, or returns the already active
link. DELETE revokes it. A post has at most one active link.

Anyone with the link can open `/api/journal/shared/{code}` and its scoped
photo URLs. The snapshot omits notes, owner IDs, trip details and other posts.
Editing the source post does not change the snapshot. Revocation deletes it
and its photo copies. During local preview, the URL is reachable only from
the computer hosting TAOAS.

Deleting a post also removes its photos and revokes its share link.

## Travel Moments

Posts default to private. With in_moments enabled, only signed-in members can
read the post unless the owner also sets public_moment. Existing member posts
stay members-only. Omit both flags when editing to preserve the audience.
Both flags are optional non-nullable booleans in EntryUpdate. An explicit null
returns 422. Order-only and text-only patches keep likes and comments.
Withdrawal permanently removes likes and comments. Snapshot links remain independent.

- GET /api/journal/moments?page=1 returns 24 visible posts per page, newest first.
- GET /api/journal/moments/{entry_id}/photos/{photo_id} checks visibility each time.
- PATCH /api/journal/moments/{entry_id}/like requires login and a boolean liked.
- GET and POST /api/journal/moments/{entry_id}/comments require login.
  Comments use trimmed plain text of 1 to 500 characters. Guests see counts only.

## Trip album links

Owners GET, POST or DELETE `/api/journal/{journal_id}/album-link`. POST takes a nonempty
`posts` list of entry_id and updated_at pairs from the preview. Missing, duplicate, stale
or foreign entries and an existing link return 409. Revoke before changing the selection.
Guests can read `/api/journal/albums/{code}` and its `/photos/{post}/{position}` paths.
The snapshot contains the journal title, Malaysia posting dates, places, captions and
managed photo copies. Edits do not change it. Deleting a post removes it from the album.
Deleting the final included post or revoking the link invalidates the whole album.
Single-post links and Moments visibility are independent.
