# EventHive entity relationship diagram

```mermaid
erDiagram
    direction TB
    users ||..o{ events : "organizes / is organized by"
    users ||..o{ bookings : "makes / is made by"
    events ||..o{ bookings : "receives / is for"

    users {
        INTEGER id PK "Generated identity"
        TEXT name
        TEXT email UK "Unique"
        TEXT password "Precomputed bcrypt hash"
        TEXT role "attendee or organizer. Default attendee"
        TIMESTAMPTZ created_at "Default CURRENT_TIMESTAMP"
        TIMESTAMPTZ updated_at "Default CURRENT_TIMESTAMP. Refresh on update"
    }

    events {
        INTEGER id PK "Generated identity"
        TEXT title "Titles can repeat"
        TEXT description
        TEXT category
        TIMESTAMPTZ date "Event start time"
        TEXT location
        INTEGER total_seats "Greater than zero"
        INTEGER available_seats "Starts at capacity. Range 0 to total_seats"
        NUMERIC price "Precision 10, scale 2. Finite and at least zero"
        INTEGER organizer_id FK "users.id with organizer role"
        TIMESTAMPTZ created_at "Default CURRENT_TIMESTAMP"
        TIMESTAMPTZ updated_at "Default CURRENT_TIMESTAMP. Refresh on update"
    }

    bookings {
        INTEGER id PK "Generated identity"
        INTEGER event_id FK "events.id"
        INTEGER attendee_id FK "users.id. Cannot be the event organizer"
        INTEGER tickets_booked "At least one"
        NUMERIC total_price "Precision 19, scale 2. Finite and at least zero"
        TEXT status "confirmed or cancelled. Default confirmed"
        TIMESTAMPTZ created_at "Default CURRENT_TIMESTAMP"
        TIMESTAMPTZ updated_at "Default CURRENT_TIMESTAMP. Refresh on update"
    }
```

All fields are required (`NOT NULL`). PK is primary key, FK is foreign key, and UK is unique key. The double bar marks exactly one and the circle with a crow's foot marks zero or more.

| Connector | Forward | Reverse |
| --- | --- | --- |
| User organizes event | 1 to 0..N | N to 1 |
| User makes booking | 1 to 0..N | N to 1 |
| Event receives booking | 1 to 0..N | N to 1 |

Attendance is M:N through `bookings`. A user can book many events, and one event can be booked by many users. The organizer foreign key represents the separate relationship for who runs the event.

## Booking rules

- A booking starts as `confirmed`. PostgreSQL calculates its total from the quantity and current event price, then reduces available seats. The database rejects requests above the remaining capacity.
- Cancelling restores the seats and retains the booking. Cancellation is final. Ticket sales and revenue count confirmed bookings only.
- Changing an event's ticket price affects future bookings. Earlier bookings retain their original total.
