BEGIN;

CREATE TABLE users (
    id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE,
    password    TEXT NOT NULL
                CHECK (password ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$'),
    role        TEXT NOT NULL DEFAULT 'attendee'
                CHECK (role IN ('attendee', 'organizer')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE events (
    id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title            TEXT NOT NULL,
    description      TEXT NOT NULL,
    category         TEXT NOT NULL,
    date             TIMESTAMPTZ NOT NULL,
    location         TEXT NOT NULL,
    total_seats      INTEGER NOT NULL CHECK (total_seats > 0),
    available_seats  INTEGER NOT NULL CHECK (available_seats BETWEEN 0 AND total_seats),
    price            NUMERIC(10,2) NOT NULL CHECK (price >= 0 AND price <> 'NaN'),
    organizer_id     INTEGER NOT NULL REFERENCES users (id),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE bookings (
    id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id        INTEGER NOT NULL REFERENCES events (id),
    attendee_id     INTEGER NOT NULL REFERENCES users (id),
    tickets_booked  INTEGER NOT NULL CHECK (tickets_booked > 0),
    total_price     NUMERIC(19,2) NOT NULL CHECK (total_price >= 0 AND total_price <> 'NaN'),
    status          TEXT NOT NULL DEFAULT 'confirmed'
                    CHECK (status IN ('confirmed', 'cancelled')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX bookings_event_id_idx ON bookings (event_id);

CREATE FUNCTION refresh_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION refresh_updated_at();
CREATE TRIGGER events_updated_at BEFORE UPDATE ON events
FOR EACH ROW EXECUTE FUNCTION refresh_updated_at();
CREATE TRIGGER bookings_updated_at BEFORE UPDATE ON bookings
FOR EACH ROW EXECUTE FUNCTION refresh_updated_at();

CREATE FUNCTION keep_event_organizer_role() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.role = 'organizer' AND NEW.role IS DISTINCT FROM 'organizer'
       AND EXISTS (SELECT 1 FROM events WHERE organizer_id = OLD.id) THEN
        RAISE EXCEPTION 'A user organizing events must keep the organizer role'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_organizer_role BEFORE UPDATE OF role ON users
FOR EACH ROW EXECUTE FUNCTION keep_event_organizer_role();

CREATE FUNCTION prepare_event() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.organizer_id IS DISTINCT FROM OLD.organizer_id THEN
        PERFORM 1 FROM users
        WHERE id = NEW.organizer_id AND role = 'organizer'
        FOR SHARE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'An event requires an organizer account'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.available_seats := NEW.total_seats;
    ELSE
        SELECT NEW.total_seats - COALESCE(SUM(tickets_booked), 0)
        INTO NEW.available_seats
        FROM bookings
        WHERE event_id = OLD.id AND status = 'confirmed';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER events_prepare BEFORE INSERT OR UPDATE ON events
FOR EACH ROW EXECUTE FUNCTION prepare_event();

CREATE FUNCTION prepare_booking() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    booked_event events%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Cancel the booking to retain its history'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF ROW(NEW.id, NEW.event_id, NEW.attendee_id, NEW.tickets_booked, NEW.total_price)
           IS DISTINCT FROM
           ROW(OLD.id, OLD.event_id, OLD.attendee_id, OLD.tickets_booked, OLD.total_price)
           OR (OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM OLD.status) THEN
            RAISE EXCEPTION 'Booking details are fixed and cancellation is final'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    -- Serialize reservations and price changes for the same event.
    SELECT * INTO booked_event FROM events WHERE id = NEW.event_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Booking event does not exist' USING ERRCODE = '23503';
    END IF;

    IF NEW.status IS DISTINCT FROM 'confirmed' THEN
        RAISE EXCEPTION 'New bookings must be confirmed' USING ERRCODE = '23514';
    END IF;
    IF NEW.attendee_id = booked_event.organizer_id THEN
        RAISE EXCEPTION 'Organizers cannot book their own events' USING ERRCODE = '23514';
    END IF;
    IF NEW.tickets_booked > booked_event.available_seats THEN
        RAISE EXCEPTION 'Insufficient seats' USING ERRCODE = '23514';
    END IF;

    NEW.total_price := NEW.tickets_booked * booked_event.price;
    RETURN NEW;
END;
$$;

CREATE TRIGGER bookings_prepare BEFORE INSERT OR UPDATE OR DELETE ON bookings
FOR EACH ROW EXECUTE FUNCTION prepare_booking();

CREATE FUNCTION refresh_event_availability() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
        -- Recount after the booking change is visible, including multi-row writes.
        UPDATE events SET updated_at = DEFAULT WHERE id = NEW.event_id;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER bookings_refresh_event AFTER INSERT OR UPDATE OF status ON bookings
FOR EACH ROW EXECUTE FUNCTION refresh_event_availability();

COMMIT;
