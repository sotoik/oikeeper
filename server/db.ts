import mariadb from 'mariadb'

const env = process.env

export const pool = mariadb.createPool({
  ...(env.DB_SOCKET
    ? { socketPath: env.DB_SOCKET }
    : { host: env.DB_HOST ?? '127.0.0.1', port: Number(env.DB_PORT ?? 3306) }),
  user: env.DB_USER,
  password: env.DB_PASSWORD || undefined,
  database: env.DB_NAME ?? 'expense_tracker',
  connectionLimit: 5,
  dateStrings: true,
  decimalAsNumber: true,
  bigIntAsNumber: true,
  insertIdAsNumber: true,
})

export function q<T = any>(sql: string, params: unknown[] = []): Promise<T> {
  return pool.query(sql, params) as Promise<T>
}

const schema = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'GBP',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    expires_at DATETIME NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    name VARCHAR(60) NOT NULL,
    kind ENUM('income','expense') NOT NULL,
    monthly_budget DECIMAL(12,2) NULL,
    UNIQUE KEY uniq_category (user_id, kind, name),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS recurring (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    category_id INT UNSIGNED NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    note VARCHAR(255) NOT NULL DEFAULT '',
    day_of_month TINYINT UNSIGNED NOT NULL,
    start_month CHAR(7) NOT NULL,
    last_generated_month CHAR(7) NULL,
    active TINYINT(1) NOT NULL DEFAULT 1,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id)
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    category_id INT UNSIGNED NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    occurred_on DATE NOT NULL,
    note VARCHAR(255) NOT NULL DEFAULT '',
    recurring_id INT UNSIGNED NULL,
    recurring_month CHAR(7) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_user_date (user_id, occurred_on),
    UNIQUE KEY uniq_recurring_month (recurring_id, recurring_month),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id),
    FOREIGN KEY (recurring_id) REFERENCES recurring(id) ON DELETE SET NULL
  )`,
  // ---------- Bank connection (Enable Banking) ----------
  `CREATE TABLE IF NOT EXISTS bank_auth_states (
    state CHAR(48) PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    bank_name VARCHAR(120) NOT NULL,
    bank_country CHAR(2) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS bank_connections (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    session_id VARCHAR(64) NOT NULL,
    bank_name VARCHAR(120) NOT NULL,
    bank_country CHAR(2) NOT NULL,
    valid_until DATETIME NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS bank_accounts (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    connection_id INT UNSIGNED NULL,
    user_id INT UNSIGNED NOT NULL,
    uid VARCHAR(64) NOT NULL,
    identity VARCHAR(80) NOT NULL,
    name VARCHAR(120) NOT NULL DEFAULT '',
    tail VARCHAR(8) NOT NULL DEFAULT '',
    currency CHAR(3) NOT NULL DEFAULT '',
    last_synced_at DATETIME NULL,
    UNIQUE KEY uniq_bank_account (user_id, identity),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (connection_id) REFERENCES bank_connections(id) ON DELETE SET NULL
  )`,
  // One row per bank transaction ever seen, so nothing is imported twice.
  // status: new = waiting for a category, imported = became an entry, matched = same as a recurring entry, ignored.
  `CREATE TABLE IF NOT EXISTS bank_transactions (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    account_id INT UNSIGNED NOT NULL,
    external_key CHAR(64) NOT NULL,
    kind ENUM('income','expense') NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT '',
    booked_on DATE NOT NULL,
    label VARCHAR(255) NOT NULL DEFAULT '',
    status ENUM('new','imported','matched','ignored') NOT NULL DEFAULT 'new',
    transaction_id INT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_bank_tx (account_id, external_key),
    KEY idx_bank_review (user_id, status, booked_on),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (account_id) REFERENCES bank_accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
  )`,
  // "Entries from this payee go in this category."
  `CREATE TABLE IF NOT EXISTS bank_rules (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    kind ENUM('income','expense') NOT NULL,
    label VARCHAR(255) NOT NULL,
    category_id INT UNSIGNED NOT NULL,
    UNIQUE KEY uniq_bank_rule (user_id, kind, label),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
  )`,
  // How this account's bank writes its descriptions. Kept as data because it differs from bank to bank.
  // letter_swaps: look-alike letters to undo, as "Ж=x Я=r". one_off_prefixes: payees that start with one of
  // these (person-to-person transfers, payment services) are not remembered by default.
  `CREATE TABLE IF NOT EXISTS bank_settings (
    user_id INT UNSIGNED PRIMARY KEY,
    letter_swaps VARCHAR(500) NOT NULL DEFAULT '',
    one_off_prefixes VARCHAR(500) NOT NULL DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
]

// Columns added after the tables first shipped.
const upgrades = [
  `ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS enabled TINYINT(1) NOT NULL DEFAULT 1`,
  `ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS account_type VARCHAR(8) NOT NULL DEFAULT ''`,
  `ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS payee VARCHAR(255) NOT NULL DEFAULT ''`,
  // A rule can point at a recurring item: the bank payment then replaces that month's recurring entry.
  `ALTER TABLE bank_rules ADD COLUMN IF NOT EXISTS recurring_id INT UNSIGNED NULL`,
]

export async function migrate() {
  for (const statement of [...schema, ...upgrades]) await q(statement)
}
