import {
	type Database,
	type Transaction,
	createDatabaseService,
	schema,
} from "@dariah-eric/database";

import { env } from "~/config/env.config";

export const db = createDatabaseService({
	connection: {
		/** Fail instead of waiting forever when all connections are in use or the server is unreachable. */
		connectionTimeoutMillis: 10_000,
		database: env.DATABASE_NAME,
		host: env.DATABASE_HOST,
		password: env.DATABASE_PASSWORD,
		port: env.DATABASE_PORT,
		ssl: env.DATABASE_SSL_CONNECTION === "enabled",
		user: env.DATABASE_USER,
	},
	logger: env.NODE_ENV === "development",
}).unwrap();

export { type Database, schema, type Transaction };
