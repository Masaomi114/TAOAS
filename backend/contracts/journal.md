# Journal API contract

> Current implementation reference. The [agreed target contract](v1/journal.md) supersedes the open questions below. Target HTTP operations still require implementation where marked.

`/api/journal` stores a travel journal for each trip and lets the user share
selected entries. Every endpoint below uses `Depends(get_current_user)` from
`app.core.auth`. Without login they return 401. Endpoints that take a
`trip_id` look up the trip with `app.trips.service.get_trip_for_user()`; a
missing trip or another user's trip returns 404 `{"detail": "Trip not found"}`.
`GET /api/journal/ping` stays public.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/journal` | `JournalCreate` | 201, `JournalRead` (no entries yet); 404 if trip not found |
| `GET /api/journal/trip/{trip_id}` | none | 200, `JournalRead` with entries; 404 if trip or journal not found |
| `POST /api/journal/{journal_id}/entries` | `EntryCreate` | 201, `EntryRead`; 404 if journal not found |
| `PATCH /api/journal/entries/{entry_id}` | `EntryUpdate` | 200, `EntryRead`; 404 if entry not found |
| `POST /api/journal/{journal_id}/share` | `ShareRequest` | 201, `ShareRead`; 404 if journal or any selected entry not found |

A journal or entry that belongs to another user's trip must return 404, the
same as a missing one. All schemas are in `app/journal/schemas.py`.
Field-level descriptions and examples are also in [openapi.json](openapi.json)
and at `/docs`.

## Request fields

`JournalCreate`: `trip_id` (integer) and `title` (string, not empty).

`EntryCreate`: `text` (string, not empty), `notes` (string or `null`, default
`null`), `itinerary_item_id` (the `item_id` of an itinerary item, or `null`;
default `null`), and `photo_paths` (list of strings, default `[]`).

`EntryUpdate`: any subset of `text`, `notes`, `itinerary_item_id`,
`photo_paths`, `is_shared` (boolean) and `order` (integer >= 1). Omitted
fields stay unchanged. Only `notes` and `itinerary_item_id` may be set to
`null`; `null` for the other fields returns 422.

`ShareRequest`: `entry_ids`, a non-empty list of entry IDs from this journal.

## Response fields

`JournalRead`: `journal_id`, `trip_id`, `title`, `entries` (list of
`EntryRead`, sorted by `order`) and `created_at`.

`EntryRead`: `entry_id`, `journal_id`, `text`, `notes`, `itinerary_item_id`,
`photo_paths`, `is_shared` (false for a new entry), `order` (1 = first), and
`created_at` and `updated_at` (ISO 8601 datetimes).

`ShareRead`: `share_id` (string), `entries` and `created_at`. `entries`
contains ONLY the selected entries, each with `is_shared: true`. Entries that
were not selected are never included.

## Stub status — fixed IDs

The stub does not use the database, so it returns example data with **fixed
IDs** and forgets every change after each request:

- `POST /api/journal` always returns `journal_id: 1`, with the trip and title
  from the request and no entries.
- `GET /api/journal/trip/{trip_id}` always returns journal 1 with three
  example entries (`entry_id` 1, 2 and 3), even when no journal was created.
- Journal 1 is the only journal. Any other `journal_id` returns 404.
- `POST /{journal_id}/entries` always returns `entry_id: 4`. The entry is not
  saved, so it does not appear in `GET`.
- `PATCH /entries/{entry_id}` works for entries 1 to 4. It applies the changes
  to the example entry, so fields that were not sent show example values,
  not earlier edits. Other IDs return 404.
  `test_update_entry_keeps_fields_not_sent` in
  `tests/journal/test_journal_contract.py` checks that unsent fields are kept.
  It is marked `xfail(strict=True)` because the stub cannot pass it. When the
  real implementation passes, pytest reports it as a failure (XPASS strict)
  until you remove the marker.
- `POST /{journal_id}/share` accepts entries 1, 2 and 3 and always returns
  `share_id: "share-example-1"`.

**Real now:** login and trip checks (401/404), validation (422), and the
"only selected entries are shared" rule. Frontend code and contract tests
should always use IDs taken from earlier responses, never hard-coded IDs.
The journal has no external data, so none of its fields use the
`"unavailable"` status. The stub does not create tables.

## Open questions for review

- One journal per trip, or several? If one, should a second `POST` return
  409 Conflict?
- How are photos uploaded? `photo_paths` assumes files are uploaded
  separately and only their paths are stored here.
- Should creating a share also set `is_shared: true` on the saved entries, or
  only on the copies in the share?
- Who can see a share: anyone with the `share_id`, or only logged-in users?
  Do we need an endpoint to read or delete a share?
- When an entry's `order` changes, should the service renumber the other
  entries automatically?
