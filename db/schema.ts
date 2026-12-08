import {sqliteTable, text, integer} from 'drizzle-orm/sqlite-core';
export const drafts = sqliteTable('drafts', {
  id: text('id').primaryKey(), title: text('title').notNull(), brief: text('brief').notNull(),
  briefRevision: integer('brief_revision').notNull().default(1),
  latestVersion: text('latest_version'), publishedVersion: text('published_version'),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull()
});
export const versions = sqliteTable('versions', {
  id: text('id').primaryKey(), draftId: text('draft_id').notNull().references(()=>drafts.id),
  number: integer('number').notNull(), briefRevision: integer('brief_revision').notNull(),
  story: text('story').notNull(), notes: text('notes').notNull(), status: text('status').notNull().default('building'),
  review: text('review'), createdAt: text('created_at').notNull()
});
export const feedback = sqliteTable('feedback', {
  id: text('id').primaryKey(), draftId: text('draft_id').notNull().references(()=>drafts.id),
  versionId: text('version_id').references(()=>versions.id), text: text('text').notNull(), createdAt: text('created_at').notNull()
});
export const narration = sqliteTable('narration', {
  hash: text('hash').primaryKey(), createdAt: text('created_at').notNull()
});
export const studioJobs = sqliteTable('studio_jobs', {
  id: text('id').primaryKey(), draftId: text('draft_id').notNull().references(()=>drafts.id),
  request: text('request').notNull(), state: text('state').notNull(),
  status: text('status').notNull().default('queued'), leaseToken: text('lease_token'),
  leaseUntil: integer('lease_until').notNull().default(0), error: text('error'),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull()
});
