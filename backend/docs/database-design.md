# TAOAS database design (DRAFT)

> **Status: DRAFT for discussion.** This is a starting proposal, not a final design.
> It will be finalised **after the API contracts are frozen**.
> **Do not create tables or migrations for your module yet.**

## 1. The one idea to remember

Each module talks to other modules **only through its API**. That means:

- **Your module's API fields** (the contract in `backend/contracts/<module>.md`) are shared.
  Once frozen, removing, renaming or retyping a field needs team approval.
- **Your module's tables** are private. Only your module reads and writes them.
  You can change them whenever you like, as long as your API responses stay the same.

Example: if the budget module splits one table into two, the itinerary module does not
change at all, because it only calls `GET /api/budget/{trip_id}`.

Two things are shared by everyone and coordinated by the integration lead:
every table links to `trip_plan` (section 5), and the order of migration files (section 6).

## 2. Rules for every table

| Rule | Why | Example |
| --- | --- | --- |
| Table names start with your module prefix | Anyone can see who owns a table (AGENTS.md rule 1) | `budget_estimate`, `itin_item` |
| Missing data is `NULL`, never `0` | `0` means "bad"; `NULL` means "we don't know" (AGENTS.md rule 5) | Weather API failed → `normalized_score = NULL`, `status = "unavailable"` |
| Store external data with its source and time | Weather, news and prices change; we must be able to say where a value came from (rules 6–7) | Every news row has `source` and `published_at` |
| Store a snapshot of the inputs, not only the result | The user may change the trip later; old results must still make sense | A budget estimate also stores the budget at that moment |
| Don't store things that are cheap to recompute | Stored copies go out of date | Responsible-travel reminders and schedule conflicts are calculated when read |
| Small lists → JSON column; things you search, sort or link → own table | JSON is simple but cannot be filtered or joined | `interests`, `warnings` as JSON; factor scores, itinerary items, photos as tables |
| Photos are files, not database data | Images make the database huge and slow | `journal_photo.file_path` stores only the path |
| Datetimes are stored in UTC | Avoids timezone mix-ups; convert to local time only when showing it | `created_at`, `retrieved_at` |

## 3. Overview

```
user_account                      (exists – users module)
 └── trip_plan                    (exists – trips module, user_id → user_account)
      ├── M1  dest_analysis
      │        ├── dest_factor_score
      │        ├── dest_weather_day
      │        ├── dest_news_item
      │        └── dest_alternative
      ├── M2  budget_estimate
      ├── M3  itin_itinerary ── itin_item ──→ itin_attraction
      └── M4  journal_book ── journal_entry ── journal_photo
                   │            ┊ itinerary_item_id (soft link, no foreign key) ┈┈→ itin_item
                   └── journal_share ── journal_share_entry
```

Solid lines are **foreign keys** (the database guarantees the linked row exists).
The dotted line is a **soft link**: only an id is stored, with no foreign key (see section 5).

## 4. Suggested tables per module

Types: `int`, `str`, `float`, `bool`, `date`, `time`, `datetime`, `JSON`.
"FK" means foreign key. Every table also has an `id` primary key.

### M1 – destination (`dest_`)

Every analysis is saved as a new row; old analyses are kept so they can be compared.
"The latest analysis" is the newest `analyzed_at` for a trip, so no extra flag is needed.

| Table | Columns |
| --- | --- |
| `dest_analysis` | `trip_id` (FK → `trip_plan.id`), `destination` str, `total_score` float, `analyzed_at` datetime |
| `dest_factor_score` | `analysis_id` (FK), `name` str, `category` str, `weight` float, `normalized_score` float **nullable**, `status` str (`available`/`unavailable`), `source` str, `retrieved_at` datetime, `explanation` str |
| `dest_weather_day` | `analysis_id` (FK), `date` date, `condition` str, `temp_min_c` float, `temp_max_c` float, `precipitation_mm` float, `warnings` JSON, `source` str, `retrieved_at` datetime — nullable values + `status` when a day is unavailable |
| `dest_news_item` | `analysis_id` (FK), `title` str, `url` str, `source` str, `published_at` datetime, `relevance` str, `verified` bool |
| `dest_alternative` | `analysis_id` (FK), `destination` str, `total_score` float, `reasons` JSON |

Weather is stored **per day**, so the itinerary module can later warn about bad weather on a specific day.

To decide during review:
- Where do alternative destinations come from (a prepared list in a table such as `dest_candidate`, or an API search)?
- Which values can `relevance` have?

### M2 – budget (`budget_`)

One table is enough because every estimate has the same shape.

| Table | Columns |
| --- | --- |
| `budget_estimate` | `trip_id` (FK → `trip_plan.id`), `currency` str, `transport_mode` str nullable, `transport_amount` float, `transport_is_estimate` bool, `transport_source` str, `transport_details` str, `price_per_night` float, `nights` int, `accommodation_amount` float, `accommodation_is_estimate` bool, `accommodation_source` str, `accommodation_name` str nullable, `accommodation_lat` float nullable, `accommodation_lng` float nullable, `total` float, `budget_at_estimate` float, `difference` float, `over_budget` bool, `estimated_at` datetime |

`budget_at_estimate` keeps the trip budget **at the moment of the estimate**, so an old estimate
still makes sense after the user changes the trip budget. Round money to 2 decimal places when showing it.

To decide during review:
- Is the transport amount round-trip and for all travellers? (The proposal says round-trip.)
- Is accommodation priced per room or per person? If per room, add `rooms`.
- Which values can `transport_mode` have?

### M3 – itinerary (`itin_`)

| Table | Columns |
| --- | --- |
| `itin_attraction` | `name` str, `type` str, `destination` str, `lat` float, `lng` float, `open_time` time nullable, `close_time` time nullable, `visit_duration_min` int, `source` str |
| `itin_itinerary` | `trip_id` (FK → `trip_plan.id`), `version` int, `is_current` bool, `generated_at` datetime |
| `itin_item` | `itinerary_id` (FK), `attraction_id` (FK → `itin_attraction.id`), `day` date, `position` int, `start_time` time, `end_time` time, `travel_time_from_previous_min` int nullable, `priority` str, `locked` bool |

- **Versions:** regenerating an itinerary creates a new `itin_itinerary` row with `version + 1`
  and sets the old one's `is_current` to false. This gives version history with no extra table.
- **Reminders and conflicts are not stored.** Reminders come from the attraction type and
  conflicts come from the times, so they are calculated each time the itinerary is read.

### M4 – journal (`journal_`)

| Table | Columns |
| --- | --- |
| `journal_book` | `trip_id` (FK → `trip_plan.id`), `title` str, `created_at` datetime |
| `journal_entry` | `book_id` (FK), `itinerary_item_id` int **nullable, no FK** (see section 5), `text` str, `notes` str, `is_shared` bool, `position` int, `created_at` datetime, `updated_at` datetime |
| `journal_photo` | `entry_id` (FK), `file_path` str, `caption` str nullable, `uploaded_at` datetime |
| `journal_share` | `book_id` (FK), `share_code` str (random, unique), `created_at` datetime |
| `journal_share_entry` | `share_id` (FK), `entry_id` (FK) |

When the user shares, the selected entries are written to `journal_share_entry`. Reading a share
only reads from that table, so **entries the user did not select can never be returned**.
This is how we keep the proposal's promise that only chosen content is shared.

To decide during review:
- Can a trip have one journal or several?
- How are photos uploaded and where are the files stored?
- How does someone else open a share (is a "read share" endpoint needed)?

## 5. Links between modules

### Every module's top-level table links to `trip_plan`

- Each module's top-level table has `trip_id` with a foreign key to `trip_plan.id`.
- Reference it **by table name only**, the same way `trip_plan.user_id` references `user_account`.
  Never import `app.trips.models`.
- Use `ondelete="CASCADE"`, so deleting a trip automatically deletes that trip's analyses,
  estimates, itineraries and journals. No module has to write its own clean-up code.

Example in SQLModel:

```python
trip_id: int = Field(
    sa_column=Column(Integer, ForeignKey("trip_plan.id", ondelete="CASCADE"), index=True, nullable=False)
)
```

### Journal entries → itinerary items: a soft link

`journal_entry.itinerary_item_id` deliberately has **no foreign key**:

- A foreign key here would make the journal module depend on the itinerary module's tables.
- Itineraries are regenerated, so old items can disappear. With a foreign key we would either be
  unable to delete old itineraries, or the journal entries would be deleted with them. Both are wrong.

So we only store the id. If the item no longer exists, the journal entry stays and the page shows
"This activity is no longer in the current itinerary."

## 6. Migrations when four people work at the same time

Alembic migration files form a chain: each file says which file it comes after (`down_revision`).
If two people create a migration from the same point at the same time, the chain splits in two,
and Alembic cannot tell which one is "latest".

When you create a migration for your module:

1. Sync first: `git fetch origin`, then update your branch from `origin/dev`.
2. Create **one** migration for your change. Name it with the next number and your module,
   for example `0003_budget_estimate.py`.
3. Run the tests before opening your pull request.
4. If another teammate's migration was merged first, change your file's `down_revision`
   to the id of their migration and run the tests again. If you are not sure how, ask the integration lead.

The integration lead will add an automatic check so that a split migration chain makes CI fail
before it can be merged.

## 7. Checklist when you build your tables

- [ ] Every table name starts with my module prefix.
- [ ] My top-level table has `trip_id` → `trip_plan.id` with `ondelete="CASCADE"`.
- [ ] I don't import another module's `models.py` and I don't query another module's tables.
- [ ] Missing external data is stored as `NULL` with a `status`, never as `0`.
- [ ] External data has `source` and `retrieved_at` / `published_at`.
- [ ] Estimates have `is_estimate` and `source`.
- [ ] I added one Alembic migration, and it upgrades and downgrades cleanly.
- [ ] My API responses still match my frozen contract, and the contract tests still pass.
