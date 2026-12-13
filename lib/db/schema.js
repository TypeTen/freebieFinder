import { pgSchema, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Everything lives in the `freebies` Postgres schema. The database is shared with
 * other *.23.zone apps, so this app never creates or touches tables outside it.
 *
 * `user_id` is the 23.zone user id, always taken from get-session on the server,
 * never from the client. There's no foreign key, since accounts live in 23.zone's
 * own database.
 */
export const freebies = pgSchema('freebies');

/** Stores (e.g. "IndieGala", "Mobile") a user has hidden from the dashboard. */
export const hiddenStores = freebies.table(
  'hidden_stores',
  {
    userId: text('user_id').notNull(),
    store: text('store').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // The primary key (user_id, store) also serves lookups by user_id.
  (t) => [primaryKey({ columns: [t.userId, t.store] })],
);

/**
 * One row per user who has saved preferences, even if they hide nothing. This
 * tells "saved an empty list" apart from "never saved", so the browser knows
 * whether to upload its locally stored choices on first login.
 */
export const preferences = freebies.table('preferences', {
  userId: text('user_id').primaryKey(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
