import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { RoomState } from '../shared/pokerTypes.ts';

export interface RoomInternalMeta {
  undoStack: unknown[];
  vpipTracked: string[];
  pfrTracked: string[];
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Jugador'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pokerRooms = pgTable('poker_rooms', {
  code: text('code').primaryKey(),
  hostUid: text('host_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  hostPlayerId: text('host_player_id').notNull(),
  stage: text('stage').notNull().default('WAITING'),
  handNumber: integer('hand_number').notNull().default(0),
  pot: integer('pot').notNull().default(0),
  stateJson: jsonb('state_json').$type<RoomState>().notNull(),
  internalJson: jsonb('internal_json').$type<RoomInternalMeta>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pokerRoomPlayers = pgTable(
  'poker_room_players',
  {
    id: serial('id').primaryKey(),
    roomCode: text('room_code')
      .notNull()
      .references(() => pokerRooms.code, { onDelete: 'cascade' }),
    playerId: text('player_id').notNull(),
    userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
    playerName: text('player_name').notNull(),
    seatIndex: integer('seat_index').notNull(),
    stack: integer('stack').notNull(),
    totalBuyIn: integer('total_buy_in').notNull(),
    handsPlayed: integer('hands_played').notNull().default(0),
    handsWon: integer('hands_won').notNull().default(0),
    isLocalGuest: boolean('is_local_guest').notNull().default(false),
    connected: boolean('connected').notNull().default(true),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('poker_room_players_room_player_uidx').on(
      table.roomCode,
      table.playerId
    ),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  hostedRooms: many(pokerRooms),
  roomSeats: many(pokerRoomPlayers),
}));

export const pokerRoomsRelations = relations(pokerRooms, ({ one, many }) => ({
  host: one(users, {
    fields: [pokerRooms.hostUid],
    references: [users.uid],
  }),
  players: many(pokerRoomPlayers),
}));

export const pokerRoomPlayersRelations = relations(
  pokerRoomPlayers,
  ({ one }) => ({
    room: one(pokerRooms, {
      fields: [pokerRoomPlayers.roomCode],
      references: [pokerRooms.code],
    }),
    user: one(users, {
      fields: [pokerRoomPlayers.userUid],
      references: [users.uid],
    }),
  })
);
