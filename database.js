const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const databasePath = process.env.NODE_ENV === "test"
  ? ":memory:"
  : (process.env.DATABASE_PATH || path.join(__dirname, "data", "freshfold.sqlite"));

if (databasePath !== ":memory:") {
  fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
}

const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS account_meta (
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (account_id, key)
  );
  CREATE TABLE IF NOT EXISTS counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY,
    account_id INTEGER REFERENCES accounts(id),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY,
    account_id INTEGER REFERENCES accounts(id),
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    unit TEXT NOT NULL,
    price REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    account_id INTEGER REFERENCES accounts(id),
    order_number TEXT NOT NULL,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    laundry_type TEXT NOT NULL,
    total REAL NOT NULL,
    price REAL NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS order_items (
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    service_id INTEGER,
    service_name TEXT NOT NULL,
    unit TEXT NOT NULL,
    quantity REAL NOT NULL,
    unit_price REAL NOT NULL,
    subtotal REAL NOT NULL,
    PRIMARY KEY (order_id, position)
  );
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY,
    account_id INTEGER REFERENCES accounts(id),
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    order_number TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    amount REAL NOT NULL,
    method TEXT NOT NULL,
    date TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY,
    account_id INTEGER REFERENCES accounts(id),
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    date TEXT NOT NULL
  );
`);

for (const table of ["customers", "services", "orders", "payments", "expenses"]) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some(column => column.name === "account_id")) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN account_id INTEGER REFERENCES accounts(id)`);
  }
  database.exec(`CREATE INDEX IF NOT EXISTS ${table}_account_id_idx ON ${table}(account_id)`);
}

function findAccountByUsername(username) {
  return database.prepare(`
    SELECT id, username, password_salt AS passwordSalt, password_hash AS passwordHash
    FROM accounts WHERE username = ?
  `).get(username);
}

function findAccountById(id) {
  return database.prepare("SELECT id, username FROM accounts WHERE id = ?").get(id);
}

function createAccount(username, passwordSalt, passwordHash) {
  if (findAccountByUsername(username)) return null;
  database.exec("BEGIN");
  try {
    database.prepare(`
      INSERT INTO accounts (username, password_salt, password_hash, created_at)
      VALUES (?, ?, ?, ?)
    `).run(username, passwordSalt, passwordHash, new Date().toISOString());
    const account = findAccountByUsername(username);
    database.prepare(`
      INSERT INTO account_meta (account_id, key, value)
      VALUES (?, 'initialized', '0')
    `).run(account.id);
    database.exec("COMMIT");
    return account;
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Failed to create account and assign existing data");
    }
    throw error;
  }
}

function claimLegacyData(accountId) {
  database.exec("BEGIN");
  try {
    const alreadyClaimed = database.prepare(
      "SELECT 1 FROM app_meta WHERE key = 'legacy_data_owner_assigned'"
    ).get();
    if (alreadyClaimed) {
      database.exec("COMMIT");
      return;
    }

    for (const table of ["customers", "services", "orders", "payments", "expenses"]) {
      database.prepare(`UPDATE ${table} SET account_id = ? WHERE account_id IS NULL`).run(accountId);
    }
    const hasExistingServices = database.prepare(
      "SELECT 1 FROM services WHERE account_id = ? LIMIT 1"
    ).get(accountId);
    const initialized = Boolean(hasExistingServices) ||
      Boolean(database.prepare("SELECT 1 FROM app_meta WHERE key = 'initialized'").get());
    database.prepare(`
      INSERT INTO account_meta (account_id, key, value) VALUES (?, 'initialized', ?)
      ON CONFLICT(account_id, key) DO UPDATE SET value = excluded.value
    `).run(accountId, initialized ? "1" : "0");
    database.prepare(`
      INSERT INTO app_meta (key, value) VALUES ('legacy_data_owner_assigned', '1')
    `).run();
    database.exec("COMMIT");
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Failed to assign existing data to the first account");
    }
    throw error;
  }
}

function loadState(accountId) {
  const scoped = accountId !== undefined;
  const filter = scoped ? " WHERE account_id = ?" : "";
  const query = (sql, ...args) => database.prepare(sql).all(...args);
  const customers = query(
    `SELECT id, name, phone, address, created_at AS createdAt FROM customers${filter} ORDER BY id`,
    ...(scoped ? [accountId] : [])
  );
  const services = query(
    `SELECT id, name, description, unit, price FROM services${filter} ORDER BY id`,
    ...(scoped ? [accountId] : [])
  );
  const orders = query(`
    SELECT id, order_number AS orderNumber, customer_id AS customerId,
      customer_name AS customerName, phone, laundry_type AS laundryType,
      total, price, status, created_at AS createdAt
    FROM orders${filter} ORDER BY id
  `, ...(scoped ? [accountId] : []));
  const items = scoped
    ? query(`
      SELECT items.order_id AS orderId, items.service_id AS serviceId,
        items.service_name AS serviceName, items.unit, items.quantity,
        items.unit_price AS unitPrice, items.subtotal
      FROM order_items items
      JOIN orders ON orders.id = items.order_id
      WHERE orders.account_id = ?
      ORDER BY items.order_id, items.position
    `, accountId)
    : query(`
      SELECT order_id AS orderId, service_id AS serviceId, service_name AS serviceName,
        unit, quantity, unit_price AS unitPrice, subtotal
      FROM order_items ORDER BY order_id, position
    `);
  for (const order of orders) {
    order.items = items.filter(item => item.orderId === order.id).map(({ orderId, ...item }) => item);
  }

  const counters = Object.fromEntries(database.prepare("SELECT name, value FROM counters").all()
    .map(({ name, value }) => [name, value]));
  const payments = query(`
    SELECT id, order_id AS orderId, order_number AS orderNumber,
      customer_name AS customerName, amount, method, date
    FROM payments${filter} ORDER BY id
  `, ...(scoped ? [accountId] : []));
  const expenses = query(
    `SELECT id, category, description, amount, date FROM expenses${filter} ORDER BY id`,
    ...(scoped ? [accountId] : [])
  );
  const initialized = scoped
    ? database.prepare("SELECT value FROM account_meta WHERE account_id = ? AND key = 'initialized'").get(accountId)
    : database.prepare("SELECT value FROM app_meta WHERE key = 'initialized'").get();

  return {
    customers,
    services,
    orders,
    payments,
    expenses,
    counters,
    initialized: Boolean(initialized)
  };
}

function saveState(state, accountId) {
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    throw new TypeError("An account ID is required to save laundry data");
  }
  database.exec("BEGIN");
  try {
    database.prepare(`
      DELETE FROM order_items
      WHERE order_id IN (SELECT id FROM orders WHERE account_id = ?)
    `).run(accountId);
    for (const table of ["payments", "orders", "customers", "services", "expenses"]) {
      database.prepare(`DELETE FROM ${table} WHERE account_id = ?`).run(accountId);
    }

    const insertCustomer = database.prepare(
      "INSERT INTO customers (id, account_id, name, phone, address, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const customer of state.customers) {
      insertCustomer.run(customer.id, accountId, customer.name, customer.phone, customer.address, customer.createdAt);
    }

    const insertService = database.prepare(
      "INSERT INTO services (id, account_id, name, description, unit, price) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const service of state.services) {
      insertService.run(service.id, accountId, service.name, service.description, service.unit, service.price);
    }

    const insertOrder = database.prepare(`
      INSERT INTO orders (id, account_id, order_number, customer_id, customer_name, phone,
        laundry_type, total, price, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertItem = database.prepare(`
      INSERT INTO order_items (order_id, position, service_id, service_name,
        unit, quantity, unit_price, subtotal)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const order of state.orders) {
      insertOrder.run(
        order.id, accountId, order.orderNumber, order.customerId, order.customerName, order.phone,
        order.laundryType, order.total, order.price, order.status, order.createdAt
      );
      order.items.forEach((item, position) => {
        insertItem.run(
          order.id, position, item.serviceId, item.serviceName, item.unit,
          item.quantity, item.unitPrice, item.subtotal
        );
      });
    }

    const insertPayment = database.prepare(`
      INSERT INTO payments (id, account_id, order_id, order_number, customer_name, amount, method, date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const payment of state.payments) {
      insertPayment.run(
        payment.id, accountId, payment.orderId, payment.orderNumber, payment.customerName,
        payment.amount, payment.method, payment.date
      );
    }

    const insertExpense = database.prepare(
      "INSERT INTO expenses (id, account_id, category, description, amount, date) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const expense of state.expenses) {
      insertExpense.run(expense.id, accountId, expense.category, expense.description, expense.amount, expense.date);
    }

    database.exec("DELETE FROM counters");
    const insertCounter = database.prepare(
      "INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value"
    );
    for (const [name, value] of Object.entries(state.counters)) {
      insertCounter.run(name, value);
    }
    database.prepare(`
      INSERT INTO app_meta (key, value) VALUES ('initialized', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
    database.prepare(`
      INSERT INTO account_meta (account_id, key, value) VALUES (?, 'initialized', '1')
      ON CONFLICT(account_id, key) DO UPDATE SET value = excluded.value
    `).run(accountId);
    database.exec("COMMIT");
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Failed to save state and roll back the SQLite transaction");
    }
    throw error;
  }
}

module.exports = {
  loadState, saveState, findAccountByUsername, findAccountById, createAccount, claimLegacyData
};
