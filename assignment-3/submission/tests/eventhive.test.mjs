import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

async function exercise(query) {
  const { rows } = await db.query(query, [], { rowMode: 'array' });
  return rows.map((row) => row.map(String));
}

before(async () => {
  await db.exec(await read('../schema.sql'));
  await db.exec(await read('./sample.sql'));
});
after(() => db.close());

test('the fresh database has the three EventHive tables', async () => {
  assert.deepEqual(await exercise(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name
  `), [['bookings'], ['events'], ['users']]);
});

test('booking and cancellation preserve seats, history, and the original price', async () => {
  assert.deepEqual(await exercise('SELECT available_seats FROM events ORDER BY id'),
    [['6'], ['5'], ['20'], ['0'], ['25'], ['15'], ['5']]);
  assert.deepEqual(await exercise('SELECT total_price, status FROM bookings WHERE id IN (4, 10) ORDER BY id'),
    [['300.00', 'confirmed'], ['500.00', 'cancelled']]);
  await db.exec("UPDATE bookings SET status = 'cancelled' WHERE id = 10");
  assert.deepEqual(await exercise('SELECT available_seats FROM events WHERE id = 106'), [['15']]);
});

test('a rejected booking leaves inventory and history intact', async () => {
  for (const values of ['(104, 3, 1)', '(101, 1, 1)', '(999, 3, 1)', '(101, 99, 1)', '(101, 3, 0)', '(101, 3, -1)']) {
    await assert.rejects(db.exec(`INSERT INTO bookings (event_id, attendee_id, tickets_booked) VALUES ${values}`),
      { code: /^(23503|23514)$/ });
  }
  await assert.rejects(db.exec(`
    INSERT INTO bookings (event_id, attendee_id, tickets_booked)
    VALUES (101, 3, 4), (101, 4, 3)
  `), { code: '23514' });
  await assert.rejects(db.exec(`
    INSERT INTO bookings (event_id, attendee_id, tickets_booked, status)
    VALUES (101, 3, 1, 'cancelled')
  `), { code: '23514' });
  assert.deepEqual(await exercise('SELECT available_seats FROM events WHERE id = 101'), [['6']]);
  assert.deepEqual(await exercise('SELECT COUNT(*) FROM bookings'), [['15']]);
});

test('confirmed booking details remain fixed and cancellation is permanent', async () => {
  await assert.rejects(db.exec("UPDATE bookings SET status = 'confirmed' WHERE id = 10"), { code: '23514' });
  await assert.rejects(db.exec('UPDATE bookings SET total_price = 0 WHERE id = 4'), { code: '23514' });
  await assert.rejects(db.exec('UPDATE bookings SET tickets_booked = 4 WHERE id = 4'), { code: '23514' });
  await assert.rejects(db.exec('DELETE FROM bookings WHERE id = 10'), { code: '23514' });
});

test('required values, uniqueness, role and event bounds are checked', async () => {
  const hash = '$2y$10$r.R4w8cxfN2s6DvMXL/Kke7.iLPmUeHWwspXppxKuOI/X97vLWkNq';
  assert.deepEqual(await exercise(`
    INSERT INTO users (name, email, password) VALUES ('Default role', 'default@example.com', '${hash}')
    RETURNING role, created_at IS NOT NULL, updated_at IS NOT NULL
  `), [['attendee', 'true', 'true']]);
  await assert.rejects(db.exec(`
    INSERT INTO users (name, email, password) VALUES ('Duplicate', 'farah@example.com', '${hash}')
  `), { code: '23505' });
  await assert.rejects(db.exec("UPDATE users SET role = 'guest' WHERE id = 3"), { code: '23514' });
  await assert.rejects(db.exec('UPDATE users SET name = NULL WHERE id = 3'), { code: '23502' });
  await assert.rejects(db.exec("UPDATE users SET role = 'attendee' WHERE id = 2"), { code: '23514' });
  await assert.rejects(db.exec('UPDATE events SET organizer_id = 3 WHERE id = 101'), { code: '23514' });
  await assert.rejects(db.exec('UPDATE events SET total_seats = 5 WHERE id = 101'), { code: '23514' });
  await assert.rejects(db.exec('UPDATE events SET total_seats = 0 WHERE id = 103'), { code: '23514' });
  await assert.rejects(db.exec('UPDATE events SET price = -1 WHERE id = 103'), { code: '23514' });
  await assert.rejects(db.exec("UPDATE events SET price = 'NaN' WHERE id = 103"), { code: '23514' });
});

test('user passwords must be supplied as bcrypt hashes', async () => {
  await assert.rejects(db.exec(`
    INSERT INTO users (name, email, password)
    VALUES ('Plain password', 'plain@example.com', 'password123')
  `), { code: '23514' });
  await assert.rejects(db.exec("UPDATE users SET password = 'password123' WHERE id = 3"),
    { code: '23514' });
});

test('updates refresh timestamps in all three tables', async () => {
  for (const [table, id, change] of [
    ['users', 3, 'name = name'],
    ['events', 101, 'title = title'],
    ['bookings', 4, 'status = status'],
  ]) {
    const [[previous]] = await exercise(`SELECT updated_at::text FROM ${table} WHERE id = ${id}`);
    const [[advanced]] = await exercise(`
      UPDATE ${table} SET ${change} WHERE id = ${id}
      RETURNING updated_at > '${previous}'::timestamptz
    `);
    assert.equal(advanced, 'true', table);
  }
});

test('each report matches the required column names, values, and order', async (t) => {
  const queries = await read('../queries.sql');
  const runReports = async () => {
    const results = await db.exec(queries, { rowMode: 'array' });
    return results.filter(({ fields }) => fields.length).map(({ fields, rows }) =>
      [fields.map(({ name }) => name), ...rows.map((row) => row.map(String))]);
  };

  const reports = await runReports();
  await t.test('booking history includes all 15 rows with original totals', () => {
    assert.deepEqual(reports[0], [
      ['booking_id', 'attendee_name', 'event_id', 'event_title', 'tickets_booked', 'total_price', 'status'],
      ['1', 'Nadia Islam', '101', 'SQL Bootcamp', '2', '1000.00', 'confirmed'],
      ['2', 'Arif Rahman', '102', 'Acoustic Night', '4', '3200.00', 'confirmed'],
      ['3', 'Sami Khan', '101', 'SQL Bootcamp', '1', '500.00', 'confirmed'],
      ['4', 'Nadia Islam', '104', 'SQL Bootcamp', '1', '300.00', 'confirmed'],
      ['5', 'Nadia Islam', '102', 'Acoustic Night', '1', '800.00', 'cancelled'],
      ['6', 'Jui Roy', '101', 'SQL Bootcamp', '3', '1500.00', 'confirmed'],
      ['7', 'Arif Rahman', '104', 'SQL Bootcamp', '2', '600.00', 'confirmed'],
      ['8', 'Farah Ahmed', '102', 'Acoustic Night', '1', '800.00', 'confirmed'],
      ['9', 'Jui Roy', '104', 'SQL Bootcamp', '1', '350.00', 'confirmed'],
      ['10', 'Arif Rahman', '106', 'Cloud Basics', '2', '500.00', 'cancelled'],
      ['11', 'Nadia Islam', '104', 'SQL Bootcamp', '2', '700.00', 'confirmed'],
      ['12', 'Arif Rahman', '101', 'SQL Bootcamp', '2', '1000.00', 'cancelled'],
      ['13', 'Nadia Islam', '107', 'Photo Walk', '2', '1200.00', 'confirmed'],
      ['14', 'Jui Roy', '107', 'Photo Walk', '2', '1200.00', 'confirmed'],
      ['15', 'Farah Ahmed', '107', 'Photo Walk', '1', '600.00', 'confirmed'],
    ]);
  });
  await t.test('no-history events exclude events with only cancellations', () => {
    assert.deepEqual(reports[1], [
      ['event_id', 'title', 'category'],
      ['103', 'Git Workshop', 'tech'],
      ['105', 'Design Lab', 'workshop'],
    ]);
  });
  await t.test('available tech events include the exact Dhaka cutoff', () => {
    assert.deepEqual(reports[2], [
      ['event_id', 'title', 'available_seats', 'price'],
      ['103', 'Git Workshop', '20', '0.00'],
      ['101', 'SQL Bootcamp', '6', '500.00'],
    ]);
  });
  await t.test('sales use confirmed bookings and keep matching titles separate', () => {
    assert.deepEqual(reports[3], [
      ['event_id', 'title', 'confirmed_bookings', 'tickets_sold', 'revenue'],
      ['101', 'SQL Bootcamp', '3', '6', '3000.00'],
      ['107', 'Photo Walk', '3', '5', '3000.00'],
      ['104', 'SQL Bootcamp', '4', '6', '1950.00'],
    ]);
  });
  await t.test('the cutoff holds across time zones and equal start times sort by ID', async () => {
    await db.exec(`
      SET TIME ZONE 'America/New_York';
      INSERT INTO events (id, title, description, category, date, location, total_seats, price, organizer_id)
      OVERRIDING SYSTEM VALUE VALUES
        (109, 'Same start', 'Practice cutoff.', 'tech', '2027-02-01 03:00:00+00', 'Online', 2, 0, 1),
        (108, 'One second early', 'Practice cutoff.', 'tech', '2027-02-01 02:59:59+00', 'Online', 2, 0, 1);
    `);
    const changed = await runReports();
    assert.deepEqual(changed[2]?.slice(1).map(([id]) => id), ['103', '109', '101']);
  });
  assert.equal(reports.length, 4);
});
