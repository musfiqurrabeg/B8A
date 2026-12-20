# EventHive · Database Design and SQL Reports

EventHive is a PostgreSQL database for community events and ticket reservations. Organizers can review booking history, find events that have never been booked, check open seats at tech events, and measure ticket sales and revenue.

[Entity relationship diagram](assignment-3/submission/ERD.md) · [Draw.io source](assignment-3/submission/EventHive-ERD.drawio) · [PostgreSQL schema](assignment-3/submission/schema.sql) · [SQL reports](assignment-3/submission/queries.sql)

## Database design

| Table | What it stores | Main constraints |
| --- | --- | --- |
| `users` | Account name, email, password hash, and role | Unique email, a precomputed bcrypt hash, and a role of `attendee` or `organizer`. The default is `attendee`. |
| `events` | Title, description, category, start time, location, capacity, available seats, price, and organizer | Capacity is positive. Available seats range from zero to capacity. The ticket price is nonnegative. Titles can repeat. |
| `bookings` | Event, booker, ticket quantity, original total, and status | At least one ticket per booking. New bookings are confirmed and may be cancelled. |

Each table has a generated `id` primary key. All columns are required. `created_at` and `updated_at` are populated on insert, and an update refreshes `updated_at`. Event start times use `TIMESTAMPTZ`, and monetary values use `NUMERIC` with two decimal places.

## Table relationships

| Foreign key | References | Cardinality |
| --- | --- | --- |
| `events.organizer_id` | `users.id` | An organizer runs zero or more events. Each event has one organizer. |
| `bookings.attendee_id` | `users.id` | A user makes zero or more bookings. Each booking belongs to one user. |
| `bookings.event_id` | `events.id` | An event receives zero or more bookings. Each booking is for one event. |

Attendance is many-to-many through `bookings`. A user may book the same event multiple times. The organizer relationship records who runs the event. Both roles can book tickets, and organizers can book only events run by someone else.

### Seats and prices

- An event starts with all seats available. Confirmed bookings reduce availability by their ticket quantity. PostgreSQL rejects reservations that exceed the remaining capacity.
- Cancelling restores the seats and keeps the booking in the event's history.
- At booking time, PostgreSQL stores `tickets_booked × event price` in `total_price`. A later price change applies to future bookings and leaves existing totals intact.

## How the four reports work

1. **Booking history.** Two `INNER JOIN`s connect each booking to the user's name and the event title. All statuses appear in ascending booking ID order, with the original total from the booking row.
2. **Events with no booking history.** A correlated `NOT EXISTS` checks for any booking for the event. Cancelled bookings still count as history. Results are ordered by event ID.
3. **Available tech events.** `WHERE` and `AND` require the `tech` category, at least one available seat, and a start at or after `2027-02-01 09:00:00+06` in Dhaka. Results are ordered by start time, then event ID.
4. **Ticket sales and revenue.** `WHERE` keeps confirmed bookings before grouping by event ID and title, keeping events with the same title separate. `HAVING COUNT(*) > 2` selects qualifying events, and `SUM` gives tickets sold and revenue. Results are ordered by revenue descending, then event ID ascending.

## Run the reports locally

From the repository root, use the PostgreSQL command-line tools to create a fresh database, load the schema and sample bookings, and run the four reports.

```sh
cd assignment-3/submission
createdb eventhive
psql -X -v ON_ERROR_STOP=1 -d eventhive -f schema.sql -f tests/sample.sql -f queries.sql
```

The [sample fixture](assignment-3/submission/tests/sample.sql) creates five users, seven events, and 15 bookings. It replays the price change on event 104 and three cancellations through the database's normal booking rules.

| Report | Expected sample result |
| --- | --- |
| Booking history | All 15 bookings, including three cancellations |
| No booking history | Events `103` and `105` |
| Available tech events | Events `103` and `101`, in that order. Event `103` starts exactly at the cutoff. |
| Ticket sales and revenue | Events `101`, `107`, and `104`, with revenues of BDT 3,000.00, 3,000.00, and 1,950.00 respectively |

## Run the tests

From `assignment-3/submission`, use Node.js 22 or later to install the test dependency and run the suite.

```sh
npm ci
npm test
```

The tests run against an in-memory PostgreSQL instance and verify the schema rules and all four reports' exact column names, row order, and values.
