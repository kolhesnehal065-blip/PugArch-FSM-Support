import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import pg from "pg";
import type { Pool as PgPool } from "pg";
import type { AuditLog, ChatbotInteraction, ChatMessage, SupportStaff, Ticket, User } from "../shared/types.js";

dotenv.config();

const LEGACY_DB_PATH = path.join(process.cwd(), "server-db.json");
const { Pool } = pg;
const IS_VERCEL = Boolean(process.env.VERCEL);
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const IS_DEPLOYED_RUNTIME = IS_VERCEL || IS_PRODUCTION;
const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

function normalizeEnvValue(value: string | undefined): string {
  return (value || "").trim().replace(/^['"]|['"]$/g, "");
}

function getDatabaseUrl(): string {
  return normalizeEnvValue(process.env.DATABASE_URL);
}

function isPostgresUrl(databaseUrl = getDatabaseUrl()): boolean {
  return /^(postgres|postgresql):\/\//i.test(databaseUrl);
}

function isFileDatabaseUrl(databaseUrl = getDatabaseUrl()): boolean {
  return /^file:/i.test(databaseUrl);
}

function getPostgresUrlHost(databaseUrl: string): string {
  try {
    return new URL(databaseUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function redactDatabaseUrl(databaseUrl = getDatabaseUrl()): string | undefined {
  if (!databaseUrl) {
    return undefined;
  }

  if (isFileDatabaseUrl(databaseUrl)) {
    return "file:***";
  }

  try {
    const parsed = new URL(databaseUrl);
    if (parsed.password) parsed.password = "***";
    if (parsed.username) parsed.username = "***";
    return parsed.toString();
  } catch {
    return "***";
  }
}

function validateDatabaseConfiguration(): void {
  const databaseUrl = getDatabaseUrl();

  if (IS_DEPLOYED_RUNTIME) {
    if (!databaseUrl) {
      throw new Error(
        "DATABASE_URL is required in production/Vercel. Set it to your remote Postgres connection string in Vercel Project Settings."
      );
    }

    if (!isPostgresUrl(databaseUrl)) {
      throw new Error(
        "DATABASE_URL must be a postgres:// or postgresql:// connection string in production/Vercel. SQLite/file databases are only supported locally."
      );
    }

    const host = getPostgresUrlHost(databaseUrl);
    if (!host || LOCAL_DB_HOSTS.has(host)) {
      throw new Error(
        `DATABASE_URL points to ${host || "an invalid host"}, which is not reachable from Vercel. Use a remote Postgres host from Neon, Supabase, Railway, Vercel Postgres, or another cloud provider.`
      );
    }
  }
}

function getDatabasePath(): string {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    return path.join(process.cwd(), "dev.db");
  }

  if (databaseUrl.startsWith("file:")) {
    const rawPath = databaseUrl.slice("file:".length);
    return path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
  }

  return path.isAbsolute(databaseUrl) ? databaseUrl : path.resolve(process.cwd(), databaseUrl);
}

validateDatabaseConfiguration();

const DB_PATH = getDatabasePath();
const USE_POSTGRES = isPostgresUrl();
const SSL_UNSUPPORTED_MESSAGE = "does not support SSL connections";
type SQLiteDatabase = import("node:sqlite").DatabaseSync;
type SQLiteModule = typeof import("node:sqlite");

interface LegacyDBStructure {
  users: User[];
  staff: SupportStaff[];
  tickets: Ticket[];
  auditLogs: AuditLog[];
}

type ChatbotInteractionInput = Omit<ChatbotInteraction, "id" | "createdAt" | "ticketCreated" | "ticketId"> & {
  ticketCreated?: boolean;
  ticketId?: string | null;
  createdAt?: string;
};

const DEFAULT_STAFF: SupportStaff[] = [
  {
    id: "STF-001",
    name: "Snehal Kolhe",
    email: "snehalkolhe2628@gmail.com",
    phone: "9876543210",
    status: "active",
    createdAt: new Date().toISOString(),
  },
  {
    id: "STF-002",
    name: "Rajesh Kumar",
    email: "rajesh@pugarch.com",
    phone: "9876543211",
    status: "active",
    createdAt: new Date().toISOString(),
  },
  {
    id: "STF-003",
    name: "Amit Sharma",
    email: "amit.sharma@pugarch.com",
    phone: "9876543212",
    status: "active",
    createdAt: new Date().toISOString(),
  },
];

const SEED_USERS: User[] = [
  {
    id: "USR-001",
    name: "Rahul Verma",
    email: "rahul.verma@company.com",
    phone: "9911223344",
    designation: "Field Officer",
    companyName: "Vanguard Guarding",
    createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "USR-002",
    name: "Priya Patel",
    email: "priya@enterprise.com",
    phone: "9922334455",
    designation: "Site Manager",
    companyName: "Securitas India",
    createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
  },
];

const SEED_TICKETS: Ticket[] = [
  {
    id: "TIC-8421",
    userId: "USR-001",
    userName: "Rahul Verma",
    userEmail: "rahul.verma@company.com",
    userPhone: "9911223344",
    category: "Location, GPS & Geofence",
    issueCode: "B1",
    issueTitle: "Out of geofence message",
    status: "closed",
    assignedStaffId: "STF-001",
    assignedStaffName: "Snehal Kolhe",
    resolutionNotes:
      "Instructed officer to step outside the basement area to improve GPS signal accuracy. Re-tested and verified GPS was fetching correctly with 5m accuracy.",
    language: "en",
    createdAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
    closedAt: new Date(Date.now() - 3.8 * 24 * 60 * 60 * 1000).toISOString(),
    conversation: [
      {
        sender: "user",
        message: "Hello, I am getting an Out of Geofence error even when standing right at the gate.",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "bot",
        message:
          "Hi! Welcome to PugArch FSM Support. I can help you resolve app issues instantly. Please select the type of problem you are facing:\nA — Login & Account\nB — Location, GPS & Geofence\nC — Attendance & Tracking\nD — App Crashes & Performance\nE — Data & Sync\nF — Something else",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "user",
        message: "B",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "bot",
        message:
          "Got it — Location, GPS & Geofence issues. Which problem are you facing?\nB1 — Out of geofence message\nB2 — Site or geofence not visible\nB3 — Geofence missing\nB4 — Location not fetching",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "user",
        message: "B1",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "bot",
        message:
          "**Out of Geofence Message**\n\nPossible reason: Low GPS accuracy.\n\nSolution:\n1. Open the app and check your current location on the map.\n2. Move to an open area (away from buildings or rooftops).\n3. Wait 30 seconds and retry.\n\nWas this helpful?",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "user",
        message: "NO",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "bot",
        message:
          "Sorry the solution did not work! I am creating a support ticket for you. Please share your details.",
        timestamp: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ],
  },
  {
    id: "TIC-4019",
    userId: "USR-002",
    userName: "Priya Patel",
    userEmail: "priya@enterprise.com",
    userPhone: "9922334455",
    category: "Attendance & Tracking",
    issueCode: "C1",
    issueTitle: "Face recognition failed",
    status: "assigned",
    assignedStaffId: "STF-002",
    assignedStaffName: "Rajesh Kumar",
    resolutionNotes: null,
    language: "hi",
    createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    closedAt: null,
    conversation: [
      {
        sender: "user",
        message: "मेरा फेस स्कैन काम नहीं कर रहा है। बार-बार एरर आ रहा है।",
        timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "bot",
        message:
          "**Face Recognition Failed**\n\nPossible reason: Camera permission is denied.\n\nSolution:\n1. Go to phone Settings > Apps > PugArch FSM > Permissions.\n2. Allow Camera permission.\n3. Retry face recognition.\n\nIf it still fails, please share a clear selfie with your full name and details on this chat. Our team will update your face data.\n\nक्या यह मददगार था?",
        timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "user",
        message: "नहीं",
        timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "bot",
        message: "खेद है कि समाधान काम नहीं आया! आपके लिए सहायता टिकट बनाया जा रहा है।",
        timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ],
  },
  {
    id: "TIC-9102",
    userId: "USR-001",
    userName: "Rahul Verma",
    userEmail: "rahul.verma@company.com",
    userPhone: "9911223344",
    category: "Login & Account",
    issueCode: "A1",
    issueTitle: "User not found during signup",
    status: "pending",
    assignedStaffId: null,
    assignedStaffName: null,
    resolutionNotes: null,
    language: "en",
    createdAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
    closedAt: null,
    conversation: [
      {
        sender: "user",
        message: "I cannot complete my signup. App says user not found.",
        timestamp: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "bot",
        message:
          "**User Not Found During Signup**\n\nPossible reason: Your user account has not been created in the system yet.\n\nSolution: Please share the following details with our team on this chat:\n- Full name\n- Contact number\n- Designation\n- Company name\n\nOur team will register you and confirm within 1 working day.\n\nWas this helpful?",
        timestamp: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
      },
      {
        sender: "user",
        message: "NO",
        timestamp: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
      },
    ],
  },
];

const SEED_AUDIT_LOGS: AuditLog[] = [
  {
    id: "AUD-001",
    action: "Database initialized with seed data",
    userId: "SYSTEM",
    userName: "System",
    timestamp: new Date().toISOString(),
  },
  {
    id: "AUD-002",
    action: "Assigned ticket TIC-8421 to Snehal Kolhe",
    userId: "SYSTEM",
    userName: "System",
    timestamp: new Date(Date.now() - 3.9 * 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "AUD-003",
    action: "Closed ticket TIC-8421 with resolution: signal correction",
    userId: "STF-001",
    userName: "Snehal Kolhe",
    timestamp: new Date(Date.now() - 3.8 * 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "AUD-004",
    action: "Assigned ticket TIC-4019 to Rajesh Kumar",
    userId: "SYSTEM",
    userName: "System",
    timestamp: new Date(Date.now() - 1.9 * 24 * 60 * 60 * 1000).toISOString(),
  },
];

let database: SQLiteDatabase | null = null;
let sqliteReady: Promise<SQLiteModule> | null = null;
let postgresPool: PgPool | null = null;
let postgresReady: Promise<PgPool> | null = null;

async function getSqliteModule(): Promise<SQLiteModule> {
  if (!sqliteReady) {
    sqliteReady = import("node:sqlite").catch((error) => {
      throw new Error(
        `SQLite is unavailable in this runtime. Set DATABASE_URL to a Postgres URL for production deployments. ${error?.message || error}`
      );
    });
  }

  return sqliteReady;
}

async function getDatabase(): Promise<SQLiteDatabase> {
  if (USE_POSTGRES) {
    throw new Error("SQLite database requested while DATABASE_URL points to Postgres.");
  }

  if (database) {
    return database;
  }

  const { DatabaseSync } = await getSqliteModule();
  database = new DatabaseSync(DB_PATH);
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      contactNumber TEXT NOT NULL UNIQUE,
      designation TEXT NOT NULL,
      companyName TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL UNIQUE,
      password TEXT,
      status TEXT NOT NULL CHECK(status IN ('active', 'inactive')),
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      userName TEXT NOT NULL,
      userEmail TEXT NOT NULL,
      userPhone TEXT NOT NULL,
      category TEXT NOT NULL,
      issueCode TEXT NOT NULL,
      issueTitle TEXT NOT NULL,
      conversation TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'assigned', 'closed')),
      assignedStaffId TEXT,
      assignedStaffName TEXT,
      resolutionNotes TEXT,
      language TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      closedAt TEXT
    );

    CREATE TABLE IF NOT EXISTS chatbot_interactions (
      id TEXT PRIMARY KEY,
      eventKey TEXT NOT NULL UNIQUE,
      eventType TEXT NOT NULL CHECK(eventType IN ('category_selected', 'subcategory_selected', 'solution_provided')),
      category TEXT NOT NULL,
      issueCode TEXT,
      issueTitle TEXT NOT NULL,
      userId TEXT,
      sessionId TEXT NOT NULL,
      language TEXT NOT NULL,
      ticketCreated INTEGER NOT NULL DEFAULT 0,
      ticketId TEXT,
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_createdAt ON chatbot_interactions(createdAt);
    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_sessionId ON chatbot_interactions(sessionId);
    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_category ON chatbot_interactions(category);
    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_issueCode ON chatbot_interactions(issueCode);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      userId TEXT NOT NULL,
      userName TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_userId ON tickets(userId);
  `);

  migrateSqliteUsers(database);
  seedDatabaseIfNeeded(database);
  return database;
}

async function getPostgresPool(): Promise<PgPool> {
  if (!USE_POSTGRES) {
    throw new Error("Postgres database requested without a postgres DATABASE_URL.");
  }

  if (postgresPool) {
    return postgresPool;
  }

  if (!postgresReady) {
    postgresReady = (async () => {
      const databaseUrl = getDatabaseUrl();
      validateDatabaseConfiguration();
      const ssl = getPostgresSslConfig(databaseUrl);
      const pool = new Pool({
        connectionString: databaseUrl,
        ssl,
        max: IS_DEPLOYED_RUNTIME ? 5 : 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      });

      try {
        await initializePostgres(pool);
        postgresPool = pool;
        return pool;
      } catch (error: any) {
        await pool.end().catch(() => undefined);
        if (!IS_DEPLOYED_RUNTIME && ssl && !isPostgresSslExplicitlyRequired(databaseUrl) && String(error?.message || "").includes(SSL_UNSUPPORTED_MESSAGE)) {
          console.warn("[Database] Postgres rejected SSL; retrying connection without SSL. Add ?sslmode=require if your database requires SSL.");
          const fallbackPool = new Pool({
            connectionString: databaseUrl,
            ssl: false,
            max: 10,
            idleTimeoutMillis: 30_000,
            connectionTimeoutMillis: 10_000,
          });
          await initializePostgres(fallbackPool);
          postgresPool = fallbackPool;
          return fallbackPool;
        }

        throw error;
      }
    })();
  }

  return postgresReady;
}

function getPostgresSslMode(databaseUrl: string): string {
  return normalizeEnvValue(process.env.PGSSLMODE).toLowerCase() || getPostgresUrlSslMode(databaseUrl);
}

function getPostgresUrlSslMode(databaseUrl: string): string {
  try {
    return new URL(databaseUrl).searchParams.get("sslmode")?.toLowerCase() || "";
  } catch {
    return "";
  }
}

function isPostgresSslExplicitlyRequired(databaseUrl: string): boolean {
  return ["require", "verify-ca", "verify-full", "no-verify"].includes(getPostgresSslMode(databaseUrl));
}

function getPostgresSslConfig(databaseUrl: string): false | { rejectUnauthorized: false } {
  const sslMode = getPostgresSslMode(databaseUrl);
  if (sslMode === "disable") {
    return false;
  }

  if (isPostgresSslExplicitlyRequired(databaseUrl) || IS_DEPLOYED_RUNTIME) {
    return { rejectUnauthorized: false };
  }

  return false;
}

async function initializePostgres(pool: PgPool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      "contactNumber" TEXT NOT NULL UNIQUE,
      designation TEXT NOT NULL,
      "companyName" TEXT NOT NULL,
      "createdAt" TEXT NOT NULL,
      "updatedAt" TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL UNIQUE,
      password TEXT,
      status TEXT NOT NULL CHECK(status IN ('active', 'inactive')),
      "createdAt" TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "userName" TEXT NOT NULL,
      "userEmail" TEXT NOT NULL,
      "userPhone" TEXT NOT NULL,
      category TEXT NOT NULL,
      "issueCode" TEXT NOT NULL,
      "issueTitle" TEXT NOT NULL,
      conversation TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'assigned', 'closed')),
      "assignedStaffId" TEXT,
      "assignedStaffName" TEXT,
      "resolutionNotes" TEXT,
      language TEXT NOT NULL,
      "createdAt" TEXT NOT NULL,
      "closedAt" TEXT
    );

    CREATE TABLE IF NOT EXISTS chatbot_interactions (
      id TEXT PRIMARY KEY,
      "eventKey" TEXT NOT NULL UNIQUE,
      "eventType" TEXT NOT NULL CHECK("eventType" IN ('category_selected', 'subcategory_selected', 'solution_provided')),
      category TEXT NOT NULL,
      "issueCode" TEXT,
      "issueTitle" TEXT NOT NULL,
      "userId" TEXT,
      "sessionId" TEXT NOT NULL,
      language TEXT NOT NULL,
      "ticketCreated" BOOLEAN NOT NULL DEFAULT FALSE,
      "ticketId" TEXT,
      "createdAt" TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_created_at ON chatbot_interactions("createdAt");
    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_session_id ON chatbot_interactions("sessionId");
    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_category ON chatbot_interactions(category);
    CREATE INDEX IF NOT EXISTS idx_chatbot_interactions_issue_code ON chatbot_interactions("issueCode");

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "userName" TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_user_id ON tickets("userId");
  `);

  await migratePostgresUsers(pool);
  await seedPostgresIfNeeded(pool);
}

function getSqliteColumns(db: SQLiteDatabase, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

function normalizeUserRow(row: any): User {
  const contactNumber = String(row.contactNumber ?? row.phone ?? "").trim();
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: contactNumber,
    contactNumber,
    designation: row.designation,
    companyName: row.companyName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? row.createdAt,
  };
}

function migrateSqliteUsers(db: SQLiteDatabase): void {
  const columns = getSqliteColumns(db, "users");
  const selectContact = columns.has("contactNumber") ? "contactNumber" : columns.has("phone") ? "phone" : "''";
  const selectUpdatedAt = columns.has("updatedAt") ? "updatedAt" : "createdAt";
  const rows = db.prepare(`
    SELECT id, name, email, ${selectContact} AS contactNumber, designation, companyName, createdAt, ${selectUpdatedAt} AS updatedAt
    FROM users
    ORDER BY contactNumber ASC, createdAt ASC, id ASC
  `).all() as any[];

  const keepByContact = new Map<string, any>();
  const duplicateIds = new Map<string, string>();
  for (const row of rows) {
    const contactNumber = String(row.contactNumber || "").trim();
    if (!contactNumber) {
      continue;
    }

    const existing = keepByContact.get(contactNumber);
    if (!existing) {
      keepByContact.set(contactNumber, row);
      continue;
    }

    duplicateIds.set(row.id, existing.id);
  }

  db.exec("BEGIN");
  try {
    for (const [duplicateId, keeperId] of duplicateIds.entries()) {
      db.prepare(`UPDATE tickets SET userId = ? WHERE userId = ?`).run(keeperId, duplicateId);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS users_normalized (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        contactNumber TEXT NOT NULL UNIQUE,
        designation TEXT NOT NULL,
        companyName TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
      DELETE FROM users_normalized;
    `);

    const insertUser = db.prepare(`
      INSERT INTO users_normalized (id, name, email, contactNumber, designation, companyName, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const row of keepByContact.values()) {
      insertUser.run(
        row.id,
        row.name,
        row.email,
        String(row.contactNumber).trim(),
        row.designation,
        row.companyName,
        row.createdAt,
        row.updatedAt || row.createdAt
      );
    }

    db.exec(`
      DROP TABLE users;
      ALTER TABLE users_normalized RENAME TO users;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_contactNumber_unique ON users(contactNumber);
      CREATE INDEX IF NOT EXISTS idx_users_contactNumber ON users(contactNumber);
      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
      CREATE INDEX IF NOT EXISTS idx_users_createdAt ON users(createdAt);
      CREATE INDEX IF NOT EXISTS idx_tickets_userId ON tickets(userId);
    `);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

async function migratePostgresUsers(pool: PgPool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const columnResult = await client.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'users' AND table_schema = current_schema()`
    );
    const columns = new Set(columnResult.rows.map((row: { column_name: string }) => row.column_name));
    const fallbackContactColumn = columns.has("phone") ? `NULLIF(phone, '')` : "NULL";
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS "contactNumber" TEXT`);
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS "updatedAt" TEXT`);
    await client.query(`UPDATE users SET "contactNumber" = COALESCE(NULLIF("contactNumber", ''), ${fallbackContactColumn}, id) WHERE "contactNumber" IS NULL OR "contactNumber" = ''`);
    await client.query(`UPDATE users SET "updatedAt" = "createdAt" WHERE "updatedAt" IS NULL OR "updatedAt" = ''`);
    await client.query(`
      WITH ranked AS (
        SELECT id, "contactNumber",
          FIRST_VALUE(id) OVER (PARTITION BY "contactNumber" ORDER BY "createdAt" ASC, id ASC) AS keeper_id,
          ROW_NUMBER() OVER (PARTITION BY "contactNumber" ORDER BY "createdAt" ASC, id ASC) AS row_num
        FROM users
        WHERE "contactNumber" IS NOT NULL AND "contactNumber" <> ''
      )
      UPDATE tickets
      SET "userId" = ranked.keeper_id
      FROM ranked
      WHERE tickets."userId" = ranked.id AND ranked.row_num > 1
    `);
    await client.query(`
      DELETE FROM users
      USING (
        SELECT id,
          ROW_NUMBER() OVER (PARTITION BY "contactNumber" ORDER BY "createdAt" ASC, id ASC) AS row_num
        FROM users
        WHERE "contactNumber" IS NOT NULL AND "contactNumber" <> ''
      ) duplicates
      WHERE users.id = duplicates.id AND duplicates.row_num > 1
    `);
    await client.query(`ALTER TABLE users ALTER COLUMN "contactNumber" SET NOT NULL`);
    await client.query(`ALTER TABLE users ALTER COLUMN "updatedAt" SET NOT NULL`);
    await client.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key`);
    await client.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_phone_key`);
    // Drop the legacy phone column if it still exists — the INSERT in addUser only
    // provides contactNumber, so a NOT NULL phone column causes ticket creation to fail.
    await client.query(`ALTER TABLE users DROP COLUMN IF EXISTS phone`);
    await client.query(`DROP INDEX IF EXISTS idx_users_contact_number_unique`);
    await client.query(`CREATE UNIQUE INDEX idx_users_contact_number_unique ON users("contactNumber")`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_contact_number ON users("contactNumber")`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_created_at ON users("createdAt")`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_tickets_user_id ON tickets("userId")`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function countRows(db: SQLiteDatabase, tableName: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${tableName}`).get() as { count: number } | undefined;
  return row?.count ?? 0;
}

function readLegacyDatabase(): LegacyDBStructure | null {
  try {
    if (!fs.existsSync(LEGACY_DB_PATH)) {
      return null;
    }

    const parsed = JSON.parse(fs.readFileSync(LEGACY_DB_PATH, "utf8")) as Partial<LegacyDBStructure>;
    if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.staff) || !Array.isArray(parsed.tickets) || !Array.isArray(parsed.auditLogs)) {
      return null;
    }

    return {
      users: parsed.users,
      staff: parsed.staff,
      tickets: parsed.tickets,
      auditLogs: parsed.auditLogs,
    };
  } catch (error) {
    console.error("Error reading legacy database file:", error);
    return null;
  }
}

function seedDatabaseIfNeeded(db: SQLiteDatabase) {
  const hasData = countRows(db, "users") > 0 || countRows(db, "staff") > 0 || countRows(db, "tickets") > 0 || countRows(db, "audit_logs") > 0;
  if (hasData) {
    return;
  }

  const legacy = readLegacyDatabase();
  const source = normalizeUserSeedData(legacy ?? {
    users: SEED_USERS,
    staff: DEFAULT_STAFF,
    tickets: SEED_TICKETS,
    auditLogs: SEED_AUDIT_LOGS,
  });

  const insertUser = db.prepare(`
    INSERT OR REPLACE INTO users (id, name, email, contactNumber, designation, companyName, createdAt, updatedAt)
    VALUES (@id, @name, @email, @contactNumber, @designation, @companyName, @createdAt, @updatedAt)
  `);
  const insertStaff = db.prepare(`
    INSERT OR REPLACE INTO staff (id, name, email, phone, password, status, createdAt)
    VALUES (@id, @name, @email, @phone, @password, @status, @createdAt)
  `);
  const insertTicket = db.prepare(`
    INSERT OR REPLACE INTO tickets (
      id, userId, userName, userEmail, userPhone, category, issueCode, issueTitle,
      conversation, status, assignedStaffId, assignedStaffName, resolutionNotes, language, createdAt, closedAt
    ) VALUES (
      @id, @userId, @userName, @userEmail, @userPhone, @category, @issueCode, @issueTitle,
      @conversation, @status, @assignedStaffId, @assignedStaffName, @resolutionNotes, @language, @createdAt, @closedAt
    )
  `);
  const insertAudit = db.prepare(`
    INSERT OR REPLACE INTO audit_logs (id, action, userId, userName, timestamp)
    VALUES (@id, @action, @userId, @userName, @timestamp)
  `);

  for (const user of source.users) {
    const contactNumber = user.contactNumber || user.phone;
    insertUser.run({
      id: user.id,
      name: user.name,
      email: user.email,
      contactNumber,
      designation: user.designation,
      companyName: user.companyName,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt || user.createdAt,
    } as any);
  }
  for (const staff of source.staff) {
    insertStaff.run(staff as any);
  }
  for (const ticket of source.tickets) {
    insertTicket.run({
      ...ticket,
      conversation: JSON.stringify(ticket.conversation ?? []),
    } as any);
  }
  for (const auditLog of source.auditLogs) {
    insertAudit.run(auditLog as any);
  }
}

async function countPostgresRows(pool: PgPool, tableName: string): Promise<number> {
  const result = await pool.query(`SELECT COUNT(*)::int AS count FROM ${tableName}`);
  return Number(result.rows[0]?.count ?? 0);
}

async function seedPostgresIfNeeded(pool: PgPool) {
  const hasData =
    (await countPostgresRows(pool, "users")) > 0 ||
    (await countPostgresRows(pool, "staff")) > 0 ||
    (await countPostgresRows(pool, "tickets")) > 0 ||
    (await countPostgresRows(pool, "audit_logs")) > 0;
  if (hasData) {
    return;
  }

  const legacy = readLegacyDatabase();
  const source = normalizeUserSeedData(legacy ?? {
    users: SEED_USERS,
    staff: DEFAULT_STAFF,
    tickets: SEED_TICKETS,
    auditLogs: SEED_AUDIT_LOGS,
  });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const user of source.users) {
      await client.query(
        `INSERT INTO users (id, name, email, "contactNumber", designation, "companyName", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [user.id, user.name, user.email, user.contactNumber || user.phone, user.designation, user.companyName, user.createdAt, user.updatedAt || user.createdAt]
      );
    }
    for (const staff of source.staff) {
      await client.query(
        `INSERT INTO staff (id, name, email, phone, password, status, "createdAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [staff.id, staff.name, staff.email, staff.phone, staff.password ?? null, staff.status, staff.createdAt]
      );
    }
    for (const ticket of source.tickets) {
      await client.query(
        `INSERT INTO tickets (
          id, "userId", "userName", "userEmail", "userPhone", category, "issueCode", "issueTitle",
          conversation, status, "assignedStaffId", "assignedStaffName", "resolutionNotes", language, "createdAt", "closedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        ON CONFLICT (id) DO NOTHING`,
        [
          ticket.id,
          ticket.userId,
          ticket.userName,
          ticket.userEmail,
          ticket.userPhone,
          ticket.category,
          ticket.issueCode,
          ticket.issueTitle,
          serializeConversation(ticket.conversation ?? []),
          ticket.status,
          ticket.assignedStaffId,
          ticket.assignedStaffName,
          ticket.resolutionNotes,
          ticket.language,
          ticket.createdAt,
          ticket.closedAt,
        ]
      );
    }
    for (const auditLog of source.auditLogs) {
      await client.query(
        `INSERT INTO audit_logs (id, action, "userId", "userName", timestamp)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [auditLog.id, auditLog.action, auditLog.userId, auditLog.userName, auditLog.timestamp]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function serializeConversation(conversation: ChatMessage[]): string {
  return JSON.stringify(conversation ?? []);
}

function deserializeConversation(serialized: string | null): ChatMessage[] {
  if (!serialized) {
    return [];
  }

  try {
    const parsed = JSON.parse(serialized);
    return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
  } catch {
    return [];
  }
}

function mapTicketRow(row: any): Ticket {
  return {
    id: row.id,
    userId: row.userId,
    userName: row.userName,
    userEmail: row.userEmail,
    userPhone: row.userPhone,
    category: row.category,
    issueCode: row.issueCode,
    issueTitle: row.issueTitle,
    conversation: deserializeConversation(row.conversation),
    status: row.status,
    assignedStaffId: row.assignedStaffId ?? null,
    assignedStaffName: row.assignedStaffName ?? null,
    resolutionNotes: row.resolutionNotes ?? null,
    language: row.language,
    createdAt: row.createdAt,
    closedAt: row.closedAt ?? null,
  };
}

function makeId(prefix: string): string {
  return `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;
}

function mapChatbotInteractionRow(row: any): ChatbotInteraction {
  return {
    id: row.id,
    eventKey: row.eventKey,
    eventType: row.eventType,
    category: row.category,
    issueCode: row.issueCode ?? null,
    issueTitle: row.issueTitle,
    userId: row.userId ?? null,
    sessionId: row.sessionId,
    language: row.language,
    ticketCreated: Boolean(row.ticketCreated),
    ticketId: row.ticketId ?? null,
    createdAt: row.createdAt,
  };
}

function normalizeUserSeedData(source: LegacyDBStructure): LegacyDBStructure {
  const usersByContact = new Map<string, User>();
  const userIdMap = new Map<string, string>();

  const sortedUsers = [...source.users].sort((left, right) => {
    const createdDiff = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return createdDiff || left.id.localeCompare(right.id);
  });

  for (const user of sortedUsers) {
    const contactNumber = String(user.contactNumber || user.phone || "").trim();
    if (!contactNumber) {
      continue;
    }

    const normalizedUser: User = {
      ...user,
      phone: contactNumber,
      contactNumber,
      updatedAt: user.updatedAt || user.createdAt,
    };
    const existing = usersByContact.get(contactNumber);
    if (!existing) {
      usersByContact.set(contactNumber, normalizedUser);
    } else {
      userIdMap.set(user.id, existing.id);
    }
  }

  return {
    ...source,
    users: [...usersByContact.values()],
    tickets: source.tickets.map((ticket) => ({
      ...ticket,
      userId: userIdMap.get(ticket.userId) || ticket.userId,
    })),
  };
}

async function addAuditLog(action: string, userId: string, userName: string) {
  if (USE_POSTGRES) {
    const pool = await getPostgresPool();
    await pool.query(
      `INSERT INTO audit_logs (id, action, "userId", "userName", timestamp)
       VALUES ($1, $2, $3, $4, $5)`,
      [makeId("AUD"), action, userId, userName, new Date().toISOString()]
    );
    return;
  }

  const db = await getDatabase();
  db.prepare(
    `INSERT INTO audit_logs (id, action, userId, userName, timestamp)
     VALUES (?, ?, ?, ?, ?)`
  ).run(makeId("AUD"), action, userId, userName, new Date().toISOString());
}

export const dbService = {
  getInfo() {
    const databaseUrl = getDatabaseUrl();
    return {
      mode: USE_POSTGRES ? "postgres" : "sqlite",
      configured: Boolean(databaseUrl),
      url: redactDatabaseUrl(databaseUrl),
      host: USE_POSTGRES ? getPostgresUrlHost(databaseUrl) : undefined,
      ssl: USE_POSTGRES ? getPostgresSslConfig(databaseUrl) !== false : undefined,
      path: USE_POSTGRES ? undefined : DB_PATH,
    };
  },

  async testConnection(): Promise<void> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      await pool.query("SELECT 1");
      return;
    }

    await getDatabase();
  },

  async getUsers(): Promise<User[]> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM users ORDER BY "createdAt" DESC`);
      return result.rows.map(normalizeUserRow);
    }

    const db = await getDatabase();
    return (db.prepare(`SELECT * FROM users ORDER BY createdAt DESC`).all() as any[]).map(normalizeUserRow);
  },

  async getUserByContactNumber(contactNumber: string): Promise<User | undefined> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM users WHERE "contactNumber" = $1 LIMIT 1`, [contactNumber]);
      return result.rows[0] ? normalizeUserRow(result.rows[0]) : undefined;
    }

    const db = await getDatabase();
    const row = db.prepare(`SELECT * FROM users WHERE contactNumber = ? LIMIT 1`).get(contactNumber) as any | undefined;
    return row ? normalizeUserRow(row) : undefined;
  },

  async addUser(user: Omit<User, "id" | "createdAt">): Promise<User> {
    const contactNumber = String(user.contactNumber || user.phone || "").trim();
    const nextUserData = {
      name: user.name.trim(),
      email: user.email.trim(),
      contactNumber,
      designation: user.designation.trim(),
      companyName: user.companyName.trim(),
    };

    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const now = new Date().toISOString();
      const newUser: User = {
        ...nextUserData,
        phone: contactNumber,
        id: makeId("USR"),
        createdAt: now,
        updatedAt: now,
      };

      const upserted = await pool.query(
        `INSERT INTO users (id, name, email, "contactNumber", designation, "companyName", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT ("contactNumber") DO UPDATE
         SET name = EXCLUDED.name,
             email = EXCLUDED.email,
             designation = EXCLUDED.designation,
             "companyName" = EXCLUDED."companyName",
             "updatedAt" = EXCLUDED."updatedAt"
         RETURNING *`,
        [newUser.id, newUser.name, newUser.email, contactNumber, newUser.designation, newUser.companyName, newUser.createdAt, newUser.updatedAt]
      );

      if (upserted.rows[0]?.id === newUser.id) {
        await addAuditLog(`Created user profile for ${user.name} (${user.email})`, "SYSTEM", "System");
      }
      return normalizeUserRow(upserted.rows[0]);
    }

    const db = await getDatabase();
    const existing = db
      .prepare(`SELECT * FROM users WHERE contactNumber = ? LIMIT 1`)
      .get(contactNumber) as any | undefined;

    if (existing) {
      const updatedAt = new Date().toISOString();
      db.prepare(`
        UPDATE users
        SET name = ?, email = ?, designation = ?, companyName = ?, updatedAt = ?
        WHERE id = ?
      `).run(nextUserData.name, nextUserData.email, nextUserData.designation, nextUserData.companyName, updatedAt, existing.id);
      const updated = db.prepare(`SELECT * FROM users WHERE id = ?`).get(existing.id) as any;
      return normalizeUserRow(updated);
    }

    const newUser: User = {
      ...nextUserData,
      phone: contactNumber,
      id: makeId("USR"),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    db.prepare(
      `INSERT INTO users (id, name, email, contactNumber, designation, companyName, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(newUser.id, newUser.name, newUser.email, contactNumber, newUser.designation, newUser.companyName, newUser.createdAt, newUser.updatedAt);

    await addAuditLog(`Created user profile for ${user.name} (${user.email})`, "SYSTEM", "System");
    return newUser;
  },

  async getStaff(): Promise<SupportStaff[]> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM staff ORDER BY "createdAt" DESC`);
      return result.rows as SupportStaff[];
    }

    const db = await getDatabase();
    return db.prepare(`SELECT * FROM staff ORDER BY createdAt DESC`).all() as unknown as SupportStaff[];
  },

  async addStaff(staff: Omit<SupportStaff, "id" | "createdAt">): Promise<SupportStaff> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const newStaff: SupportStaff = {
        ...staff,
        id: makeId("STF"),
        createdAt: new Date().toISOString(),
      };

      await pool.query(
        `INSERT INTO staff (id, name, email, phone, password, status, "createdAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [newStaff.id, newStaff.name, newStaff.email, newStaff.phone, newStaff.password ?? null, newStaff.status, newStaff.createdAt]
      );

      await addAuditLog(`Added support staff member: ${staff.name}`, "SYSTEM", "System");
      return newStaff;
    }

    const db = await getDatabase();
    const newStaff: SupportStaff = {
      ...staff,
      id: makeId("STF"),
      createdAt: new Date().toISOString(),
    };

    db.prepare(
      `INSERT INTO staff (id, name, email, phone, password, status, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newStaff.id,
      newStaff.name,
      newStaff.email,
      newStaff.phone,
      newStaff.password ?? null,
      newStaff.status,
      newStaff.createdAt
    );

    await addAuditLog(`Added support staff member: ${staff.name}`, "SYSTEM", "System");
    return newStaff;
  },

  async updateStaff(id: string, staffData: Partial<SupportStaff>): Promise<SupportStaff> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const existingResult = await pool.query<SupportStaff>(`SELECT * FROM staff WHERE id = $1`, [id]);
      const existing = existingResult.rows[0];
      if (!existing) {
        throw new Error("Support staff not found");
      }

      const updated: SupportStaff = {
        ...existing,
        ...staffData,
        password: staffData.password ?? existing.password,
      };

      await pool.query(
        `UPDATE staff
         SET name = $1, email = $2, phone = $3, password = $4, status = $5
         WHERE id = $6`,
        [updated.name, updated.email, updated.phone, updated.password ?? null, updated.status, id]
      );

      await addAuditLog(`Updated staff member details for ${updated.name}`, "SYSTEM", "System");
      return updated;
    }

    const db = await getDatabase();
    const existing = db.prepare(`SELECT * FROM staff WHERE id = ?`).get(id) as unknown as SupportStaff | undefined;
    if (!existing) {
      throw new Error("Support staff not found");
    }

    const updated: SupportStaff = {
      ...existing,
      ...staffData,
      password: staffData.password ?? existing.password,
    };

    db.prepare(
      `UPDATE staff
       SET name = ?, email = ?, phone = ?, password = ?, status = ?
       WHERE id = ?`
    ).run(
      updated.name,
      updated.email,
      updated.phone,
      updated.password ?? null,
      updated.status,
      id
    );

    await addAuditLog(`Updated staff member details for ${updated.name}`, "SYSTEM", "System");
    return updated;
  },

  async deleteStaff(id: string): Promise<void> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const staffResult = await pool.query<SupportStaff>(`SELECT * FROM staff WHERE id = $1`, [id]);
      const staff = staffResult.rows[0];
      if (!staff) {
        return;
      }

      await pool.query(`DELETE FROM staff WHERE id = $1`, [id]);
      await addAuditLog(`Deleted staff member: ${staff.name}`, "SYSTEM", "System");
      return;
    }

    const db = await getDatabase();
    const staff = db.prepare(`SELECT * FROM staff WHERE id = ?`).get(id) as unknown as SupportStaff | undefined;
    if (!staff) {
      return;
    }

    db.prepare(`DELETE FROM staff WHERE id = ?`).run(id);
    await addAuditLog(`Deleted staff member: ${staff.name}`, "SYSTEM", "System");
  },

  async getTickets(): Promise<Ticket[]> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM tickets ORDER BY "createdAt" DESC`);
      return result.rows.map(mapTicketRow);
    }

    const db = await getDatabase();
    const rows = db.prepare(`SELECT * FROM tickets ORDER BY createdAt DESC`).all() as unknown as any[];
    return rows.map(mapTicketRow);
  },

  async getTicketById(id: string): Promise<Ticket | undefined> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM tickets WHERE id = $1`, [id]);
      return result.rows[0] ? mapTicketRow(result.rows[0]) : undefined;
    }

    const db = await getDatabase();
    const row = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id) as unknown as any | undefined;
    return row ? mapTicketRow(row) : undefined;
  },

  async getTicketsByUserId(userId: string): Promise<Ticket[]> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM tickets WHERE "userId" = $1 ORDER BY "createdAt" DESC`, [userId]);
      return result.rows.map(mapTicketRow);
    }

    const db = await getDatabase();
    const rows = db.prepare(`SELECT * FROM tickets WHERE userId = ? ORDER BY createdAt DESC`).all(userId) as any[];
    return rows.map(mapTicketRow);
  },

  async addTicket(ticketData: Omit<Ticket, "id" | "createdAt" | "closedAt">): Promise<Ticket> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const newTicket: Ticket = {
        ...ticketData,
        id: makeId("TIC"),
        createdAt: new Date().toISOString(),
        closedAt: null,
      };

      await pool.query(
        `INSERT INTO tickets (
          id, "userId", "userName", "userEmail", "userPhone", category, "issueCode", "issueTitle",
          conversation, status, "assignedStaffId", "assignedStaffName", "resolutionNotes", language, "createdAt", "closedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [
          newTicket.id,
          newTicket.userId,
          newTicket.userName,
          newTicket.userEmail,
          newTicket.userPhone,
          newTicket.category,
          newTicket.issueCode,
          newTicket.issueTitle,
          serializeConversation(newTicket.conversation),
          newTicket.status,
          newTicket.assignedStaffId,
          newTicket.assignedStaffName,
          newTicket.resolutionNotes,
          newTicket.language,
          newTicket.createdAt,
          newTicket.closedAt,
        ]
      );

      await addAuditLog(
        `Ticket ${newTicket.id} raised by ${newTicket.userName} (${newTicket.issueTitle})`,
        "SYSTEM",
        "System"
      );
      return newTicket;
    }

    const db = await getDatabase();
    const newTicket: Ticket = {
      ...ticketData,
      id: makeId("TIC"),
      createdAt: new Date().toISOString(),
      closedAt: null,
    };

    db.prepare(
      `INSERT INTO tickets (
        id, userId, userName, userEmail, userPhone, category, issueCode, issueTitle,
        conversation, status, assignedStaffId, assignedStaffName, resolutionNotes, language, createdAt, closedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newTicket.id,
      newTicket.userId,
      newTicket.userName,
      newTicket.userEmail,
      newTicket.userPhone,
      newTicket.category,
      newTicket.issueCode,
      newTicket.issueTitle,
      serializeConversation(newTicket.conversation),
      newTicket.status,
      newTicket.assignedStaffId,
      newTicket.assignedStaffName,
      newTicket.resolutionNotes,
      newTicket.language,
      newTicket.createdAt,
      newTicket.closedAt
    );

    await addAuditLog(
      `Ticket ${newTicket.id} raised by ${newTicket.userName} (${newTicket.issueTitle})`,
      "SYSTEM",
      "System"
    );
    return newTicket;
  },

  async recordChatbotInteraction(interaction: ChatbotInteractionInput): Promise<ChatbotInteraction | null> {
    const eventType = interaction.eventType;
    const createdAt = interaction.createdAt || new Date().toISOString();
    const ticketCreated = Boolean(interaction.ticketCreated);
    const ticketId = interaction.ticketId ?? null;
    const normalized: ChatbotInteraction = {
      id: makeId("INT"),
      eventKey: interaction.eventKey,
      eventType,
      category: interaction.category,
      issueCode: interaction.issueCode ?? null,
      issueTitle: interaction.issueTitle,
      userId: interaction.userId ?? null,
      sessionId: interaction.sessionId,
      language: interaction.language,
      ticketCreated,
      ticketId,
      createdAt,
    };

    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(
        `INSERT INTO chatbot_interactions (
          id, "eventKey", "eventType", category, "issueCode", "issueTitle", "userId",
          "sessionId", language, "ticketCreated", "ticketId", "createdAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        ON CONFLICT ("eventKey") DO NOTHING
        RETURNING *`,
        [
          normalized.id,
          normalized.eventKey,
          normalized.eventType,
          normalized.category,
          normalized.issueCode,
          normalized.issueTitle,
          normalized.userId,
          normalized.sessionId,
          normalized.language,
          normalized.ticketCreated,
          normalized.ticketId,
          normalized.createdAt,
        ]
      );

      return result.rows[0] ? mapChatbotInteractionRow(result.rows[0]) : null;
    }

    const db = await getDatabase();
    const result = db.prepare(
      `INSERT INTO chatbot_interactions (
        id, eventKey, eventType, category, issueCode, issueTitle, userId,
        sessionId, language, ticketCreated, ticketId, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      normalized.id,
      normalized.eventKey,
      normalized.eventType,
      normalized.category,
      normalized.issueCode,
      normalized.issueTitle,
      normalized.userId,
      normalized.sessionId,
      normalized.language,
      normalized.ticketCreated ? 1 : 0,
      normalized.ticketId,
      normalized.createdAt
    );

    if (!result.changes) {
      return null;
    }

    return normalized;
  },

  async markChatbotInteractionsAsTicketed(sessionId: string, ticketId: string): Promise<number> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(
        `UPDATE chatbot_interactions
         SET "ticketCreated" = TRUE, "ticketId" = $1
         WHERE "sessionId" = $2`,
        [ticketId, sessionId]
      );
      return Number((result as any).rowCount ?? 0);
    }

    const db = await getDatabase();
    const result = db.prepare(
      `UPDATE chatbot_interactions
       SET ticketCreated = 1, ticketId = ?
       WHERE sessionId = ?`
    ).run(ticketId, sessionId);
    return Number(result.changes ?? 0);
  },

  async getChatbotInteractions(): Promise<ChatbotInteraction[]> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM chatbot_interactions ORDER BY "createdAt" DESC`);
      return result.rows.map(mapChatbotInteractionRow);
    }

    const db = await getDatabase();
    const rows = db.prepare(`SELECT * FROM chatbot_interactions ORDER BY createdAt DESC`).all() as unknown as any[];
    return rows.map(mapChatbotInteractionRow);
  },

  async updateTicket(id: string, updates: Partial<Ticket>, operatorId = "SYSTEM", operatorName = "System"): Promise<Ticket> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const previous = await this.getTicketById(id);
      if (!previous) {
        throw new Error("Ticket not found");
      }

      const definedUpdates = Object.fromEntries(
        Object.entries(updates).filter(([, value]) => value !== undefined)
      ) as Partial<Ticket>;

      const updated: Ticket = {
        ...previous,
        ...definedUpdates,
      };

      if (updates.status === "closed" && previous.status !== "closed") {
        updated.closedAt = new Date().toISOString();
      }

      await pool.query(
        `UPDATE tickets
         SET "userId" = $1, "userName" = $2, "userEmail" = $3, "userPhone" = $4,
             category = $5, "issueCode" = $6, "issueTitle" = $7, conversation = $8,
             status = $9, "assignedStaffId" = $10, "assignedStaffName" = $11,
             "resolutionNotes" = $12, language = $13, "createdAt" = $14, "closedAt" = $15
         WHERE id = $16`,
        [
          updated.userId,
          updated.userName,
          updated.userEmail,
          updated.userPhone,
          updated.category,
          updated.issueCode,
          updated.issueTitle,
          serializeConversation(updated.conversation),
          updated.status,
          updated.assignedStaffId,
          updated.assignedStaffName,
          updated.resolutionNotes,
          updated.language,
          updated.createdAt,
          updated.closedAt,
          id,
        ]
      );

      let action = `Updated ticket ${id}`;
      if (updates.status && updates.status !== previous.status) {
        action = `Ticket ${id} status updated from '${previous.status}' to '${updates.status}'`;
      } else if (updates.assignedStaffId && updates.assignedStaffId !== previous.assignedStaffId) {
        action = `Ticket ${id} assigned to ${updates.assignedStaffName}`;
      } else if (updates.resolutionNotes) {
        action = `Ticket ${id} resolved with notes`;
      }

      await addAuditLog(action, operatorId, operatorName);
      return updated;
    }

    const db = await getDatabase();
    const previous = await this.getTicketById(id);
    if (!previous) {
      throw new Error("Ticket not found");
    }

    const definedUpdates = Object.fromEntries(
      Object.entries(updates).filter(([, value]) => value !== undefined)
    ) as Partial<Ticket>;

    const updated: Ticket = {
      ...previous,
      ...definedUpdates,
    };

    if (updates.status === "closed" && previous.status !== "closed") {
      updated.closedAt = new Date().toISOString();
    }

    db.prepare(
      `UPDATE tickets
       SET userId = ?, userName = ?, userEmail = ?, userPhone = ?, category = ?, issueCode = ?, issueTitle = ?,
           conversation = ?, status = ?, assignedStaffId = ?, assignedStaffName = ?, resolutionNotes = ?,
           language = ?, createdAt = ?, closedAt = ?
       WHERE id = ?`
    ).run(
      updated.userId,
      updated.userName,
      updated.userEmail,
      updated.userPhone,
      updated.category,
      updated.issueCode,
      updated.issueTitle,
      serializeConversation(updated.conversation),
      updated.status,
      updated.assignedStaffId,
      updated.assignedStaffName,
      updated.resolutionNotes,
      updated.language,
      updated.createdAt,
      updated.closedAt,
      id
    );

    let action = `Updated ticket ${id}`;
    if (updates.status && updates.status !== previous.status) {
      action = `Ticket ${id} status updated from '${previous.status}' to '${updates.status}'`;
    } else if (updates.assignedStaffId && updates.assignedStaffId !== previous.assignedStaffId) {
      action = `Ticket ${id} assigned to ${updates.assignedStaffName}`;
    } else if (updates.resolutionNotes) {
      action = `Ticket ${id} resolved with notes`;
    }

    await addAuditLog(action, operatorId, operatorName);
    return updated;
  },

  async getAuditLogs(): Promise<AuditLog[]> {
    if (USE_POSTGRES) {
      const pool = await getPostgresPool();
      const result = await pool.query(`SELECT * FROM audit_logs ORDER BY timestamp DESC`);
      return result.rows as AuditLog[];
    }

    const db = await getDatabase();
    return db
      .prepare(`SELECT * FROM audit_logs ORDER BY timestamp DESC`)
      .all() as unknown as AuditLog[];
  },

  async addAuditLog(action: string, userId: string, userName: string) {
    await addAuditLog(action, userId, userName);
  },
};
