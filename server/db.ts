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
]

export async function migrate() {
  for (const statement of schema) await q(statement)
}
