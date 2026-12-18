import { sqliteTable, text, integer, primaryKey, uniqueIndex } from "drizzle-orm/sqlite-core";
export const users = sqliteTable("players", {
 id: text("id").primaryKey(), name: text("name").notNull(), handle: text("handle").notNull(), created: integer("created").notNull()
}, t => [uniqueIndex("players_handle").on(t.handle)]);
export const friends = sqliteTable("friends", {
 owner: text("owner").notNull(), friend: text("friend").notNull(), created: integer("created").notNull()
}, t => [primaryKey({columns:[t.owner,t.friend]})]);
export const rooms = sqliteTable("rooms", {
 code: text("code").primaryKey(), host: text("host").notNull(), state: text("state").notNull(), revision: integer("revision").notNull().default(0), updated: integer("updated").notNull()
});
export const invites = sqliteTable("invites", {
 room: text("room").notNull(), sender: text("sender").notNull(), recipient: text("recipient").notNull(), created: integer("created").notNull()
}, t => [primaryKey({columns:[t.room,t.recipient]})]);
