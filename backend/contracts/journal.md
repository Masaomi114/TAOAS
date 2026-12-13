# Journal API contract

> Current implementation reference. The [agreed target contract](v1/journal.md) supersedes the earlier design discussion. Target HTTP operations still require implementation where marked.

`/api/journal` stores a travel journal for each trip and lets the user share
selected entries. Every endpoint below uses `Depends(get_current_user)` from
`app.core.auth`. Without login they return 401. Endpoints that take a
`trip_id` look up the trip with `app.trips.service.get_trip_for_user()`; a
missing trip or another user's trip returns 404 `{"detail": "Trip not found"}`.
`GET /api/journal/ping` stays public.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/journal` | `JournalCreate` | 201, `JournalRead` (no entries yet); 404 if trip not found; 409 if it already has a journal |
| `GET /api/journal/trip/{trip_id}` | none | 200, `JournalRead` with entries; 404 if trip or journal not found |
| `POST /api/journal/{journal_id}/entries` | `EntryCreate` | 201, `EntryRead`; 404 if journal not found |
| `PATCH /api/journal/entries/{entry_id}` | `EntryUpdate` | 200, `EntryRead`; 404 if entry not found |
| `DELETE /api/journal/entries/{entry_id}` | none | 204; 404 if entry not found or not owned |
| `POST /api/journal/{journal_id}/share` | `ShareRequest` | 201, `ShareRead`; 404 if journal or any selected entry not found |

The target ownership requirement is that a journal or entry belonging to
another user returns 404. The current stub only checks trip ownership on
create/read-by-trip routes; ID-only entry/share helpers use fixed example IDs
and do not enforce a persisted ownership chain. They are not production
authorization implementations. All schemas are in `app/journal/schemas.py`.
Field-level descriptions and examples are also in [openapi.json](openapi.json)
and at `/docs`.

## Request fields

`JournalCreate`: `trip_id` (integer) and `title` (string, not empty).

`EntryCreate`: required `place_name` (1–200 characters after trimming whitespace), `text` (string, not empty), `notes` (string or `null`, default
`null`), `itinerary_item_id` (the `item_id` of an itinerary item, or `null`;
default `null`), and `photo_paths` (list of strings, default `[]`).

`EntryUpdate`: any subset of `place_name`, `text`, `notes`, `itinerary_item_id`,
`photo_paths`, `is_shared` (boolean) and `order` (integer >= 1). Omitted
fields stay unchanged. Only `notes`, `place_name` and `itinerary_item_id` may be set to
`null`; `null` for the other fields returns 422.

`ShareRequest`: `entry_ids`, a non-empty list of entry IDs from this journal.

## Response fields

`JournalRead`: `journal_id`, `trip_id`, `title`, `entries` (list of
`EntryRead`, sorted by `order`) and `created_at`.

`EntryRead`: `entry_id`, `journal_id`, `text`, `notes`, `place_name`, `itinerary_item_id`,
`photo_paths`, `is_shared` (false for a new entry), `order` (1 = first), and
`created_at` and `updated_at` (ISO 8601 datetimes).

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
