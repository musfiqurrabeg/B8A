# B8A3 · EventHive Database Design and SQL Queries

**Batch 8 · Assignment 3 · PostgreSQL**

[Sample data and expected results](QUERY.md) · [Submission guide](SUBMISSION-GUIDE.md)

## Submission files

Publish the contents of the [submission folder](submission/) as the root of your public GitHub repository.

| File | Purpose |
| --- | --- |
| [Project README](submission/README.md) | EventHive overview, table relationships, and instructions to run the reports and tests |
| [queries.sql](submission/queries.sql) | The four numbered PostgreSQL reports |
| [schema.sql](submission/schema.sql) | The database tables, constraints, and booking rules |
| [ERD](submission/ERD.md) | The table definitions, keys, and relationships in diagram form |

Submit three links and verify all of them in an incognito window. Use the [submission guide](SUBMISSION-GUIDE.md) for the exact form format.

- A public GitHub repo with the project `README.md` and `queries.sql` at its root.
- A view-only link to the ERD.
- One link to all four on-camera viva answers, each lasting 2–4 minutes.

## Overview and objectives

EventHive helps organizers find events that have never received a booking and measure ticket sales and revenue. A booking can cover multiple tickets, and cancelling it releases those seats while preserving its history.

Create a fresh PostgreSQL database, model its relationships in an entity relationship diagram (ERD), write four reports, and explain how the design affects the results. A local PostgreSQL database is sufficient.

## Database design and business rules

### Users

Each account has an `id`, `name`, unique `email`, hashed `password`, and `role`.

- The role is either `attendee` (the default) or `organizer`.
- Both roles can book tickets. Organizers can book tickets only for events run by someone else.

### Events

Each event has an `id`, `title`, `description`, `category`, `date` (date and time), `location`, `total_seats`, `available_seats`, `price` per ticket, and `organizer_id`.

- Each event belongs to one organizer. Different events can share a title.
- Capacity must be positive. An event starts with all seats available.
- Available seats must stay between zero and capacity, inclusive.
- The price can be zero but cannot be negative. Store monetary amounts with two decimal places.

### Bookings

Each booking has an `id`, `event_id`, `attendee_id`, `tickets_booked`, `total_price`, and `status`.

- A booking reserves at least one ticket for one user at one event. A user can book the same event more than once.
- A booking starts as `confirmed` and can change to `cancelled`. These are the only two statuses.
- A confirmed booking reduces availability by the number of tickets booked. Reject a booking if there are too few seats.
- Cancelling a booking restores its seats and keeps the record in the booking history. Exclude cancelled bookings from ticket sales and revenue.
- The booking total equals the number of tickets multiplied by the ticket price **at the time of booking**. Later price changes leave earlier totals unchanged.

### Rules shared by all three tables

- Use `id` as the primary key and make every listed field required.
- Populate `created_at` and `updated_at` automatically on insert.
- Refresh `updated_at` whenever a row changes.

## Part 1 · ERD design (24 marks, 40%)

Draw the three tables in [Lucidchart](https://www.lucidchart.com/), [diagrams.net](https://app.diagrams.net/), or another ERD tool. Show the field names, suitable PostgreSQL data types, primary keys (PK), foreign keys (FK), and the rules for unique values, required fields, defaults, and valid ranges.

### Relationships your diagram must show

Read **1:N** as “one can have many” and **N:1** as “many can belong to one.” Label each connector at both ends.

| Relationship | Forward | Reverse | How to read it |
|---|:---:|:---:|---|
| User organizes events | 1:N | N:1 | An organizer can run zero or more events. Each event has one organizer. |
| User makes bookings | 1:N | N:1 | A user can make zero or more bookings. Each booking belongs to one user. |
| Event receives bookings | 1:N | N:1 | An event can have zero or more bookings. Each booking is for one event. |

**Attendance is M:N.** A user can attend many events, and an event can have many attendees. Show this through `bookings` using the last two relationships above. The organizer relationship is separate.

## Part 2 · SQL queries (18 marks, 30%)

Write four PostgreSQL queries in `queries.sql` using the concepts specified for each task. Use the [sample data and expected results](QUERY.md) to check the column names, row order, and values. Your queries must also work when the data changes.

> **Column names must match the expected output exactly, word for word.** If they do not, that query receives zero marks. Each query below lists its required column names, in order. They also appear in the [expected results](QUERY.md#expected-results).

### Query 1 · Booking history (5 marks)

Return the booking ID, attendee’s name, event ID, event title, ticket quantity, original booking total, and status for every booking. Include cancelled bookings and order by booking ID from lowest to highest.

**Required columns in order**  
`booking_id`, `attendee_name`, `event_id`, `event_title`, `tickets_booked`, `total_price`, `status`

Use `INNER JOIN` across all three tables.

### Query 2 · Events with no booking history (4 marks)

Find events that have never received a booking. An event with only cancelled bookings still has booking history. Return the event ID, title, and category in ascending event ID order.

**Required columns in order**  
`event_id`, `title`, `category`

Use `NOT EXISTS`.

### Query 3 · Available tech events (3 marks)

Find events in the `tech` category that have at least one available seat and start **on or after 1 February 2027 at 09:00 in Dhaka** (`2027-02-01 09:00:00+06`). Use this fixed cutoff even if you run the query on another day. Return the event ID, title, available seats, and price. Sort by start time, then event ID, both ascending.

**Required columns in order**  
`event_id`, `title`, `available_seats`, `price`

Use `WHERE`, `AND`, and `ORDER BY`.

### Query 4 · Ticket sales and revenue (6 marks)

Report only events with **more than two confirmed bookings**. For each qualifying event, show its ID, title, number of confirmed bookings, total tickets sold, and revenue from confirmed bookings. Keep events with the same title separate. Show the highest revenue first. If two events have the same revenue, show the smaller event ID first.

**Required columns in order**  
`event_id`, `title`, `confirmed_bookings`, `tickets_sold`, `revenue`

Use `WHERE`, `GROUP BY`, `HAVING`, `COUNT`, and `SUM`.

## Part 3 · Viva video (18 marks, 30%)

### How to record your answers

- **Turn on your camera and keep your face visible throughout each answer. Do not share your screen.**
- Choose a quiet, well-lit place. Make a short test recording to check that your voice is clear.
- Answer **all four questions** in Bangla or English **(English would be preferable)** using your own words. Say the question number before you begin each answer.
- You may record one video per question or answer all four in one video. Time each answer separately.
- Examples are optional. If an example helps you explain a concept, choose any example you like.

### Time limit and marking rule

> **Each answer must last 2–4 minutes. An answer shorter than 2:00 or longer than 4:00 receives zero marks for that question only.**

### Viva questions

1. **Primary keys (4 marks).** What is a primary key? What properties must it have, and why do they matter when identifying a row?
2. **Foreign keys (4 marks).** What is a foreign key? How does it help maintain valid relationships between tables?
3. **Filtering (5 marks).** How do `WHERE` and `HAVING` differ? Explain what each clause filters and when it applies in a grouped query.
4. **Joins (5 marks).** How do `INNER JOIN` and `LEFT JOIN` differ? Explain what each returns when a row in the left table has no match in the right table.

## Evaluation criteria

| Section | What earns marks | Weight | Marks |
|---|---|---:|---:|
| ERD | Tables, fields and types, keys, relationships and cardinality, constraints and business rules | 40% | 24 |
| SQL queries | Booking history, never-booked events, filtering, sales report | 30% | 18 |
| Viva video | Clear, accurate answers | 30% | 18 |
| **Total** | | **100%** | **60** |

See the [submission guide](SUBMISSION-GUIDE.md) for the required files and links.

## Submission deadlines

| Maximum marks | Submission date (inclusive) |
|---:|---|
| 60 | Sunday, December 20, 2026 (11:59 PM) |
| 50 | Monday, December 21, 2026 (11:59 PM) |
| 30 | Sunday, January 10, 2027 (11:59 PM) |
