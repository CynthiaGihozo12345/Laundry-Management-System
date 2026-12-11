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
  CREATE TABLE IF NOT EXISTS counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    unit TEXT NOT NULL,
    price REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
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
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    order_number TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    amount REAL NOT NULL,
    method TEXT NOT NULL,
    date TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    date TEXT NOT NULL
  );
`);

function findAccountByUsername(username) {
  return database.prepare(`
    SELECT id, username, password_salt AS passwordSalt, password_hash AS passwordHash
    FROM accounts WHERE username = ?
  `).get(username);
}

function createAccount(username, passwordSalt, passwordHash) {
  if (findAccountByUsername(username)) return null;
  database.prepare(`
    INSERT INTO accounts (username, password_salt, password_hash, created_at)
    VALUES (?, ?, ?, ?)
  `).run(username, passwordSalt, passwordHash, new Date().toISOString());
  return findAccountByUsername(username);
}

function loadState() {
  const customers = database.prepare(
    "SELECT id, name, phone, address, created_at AS createdAt FROM customers ORDER BY id"
  ).all();
  const services = database.prepare(
    "SELECT id, name, description, unit, price FROM services ORDER BY id"
  ).all();
  const orders = database.prepare(`
    SELECT id, order_number AS orderNumber, customer_id AS customerId,
      customer_name AS customerName, phone, laundry_type AS laundryType,
      total, price, status, created_at AS createdAt
    FROM orders ORDER BY id
  `).all();
  const items = database.prepare(`
    SELECT order_id AS orderId, service_id AS serviceId, service_name AS serviceName,
      unit, quantity, unit_price AS unitPrice, subtotal
    FROM order_items ORDER BY order_id, position
  `).all();
  for (const order of orders) {
    order.items = items.filter(item => item.orderId === order.id).map(({ orderId, ...item }) => item);
  }

  const counters = Object.fromEntries(database.prepare("SELECT name, value FROM counters").all()
    .map(({ name, value }) => [name, value]));
  const payments = database.prepare(`
    SELECT id, order_id AS orderId, order_number AS orderNumber,
      customer_name AS customerName, amount, method, date
    FROM payments ORDER BY id
  `).all();
  const expenses = database.prepare(`
    SELECT id, category, description, amount, date FROM expenses ORDER BY id
  `).all();
  const initialized = database.prepare(
    "SELECT value FROM app_meta WHERE key = 'initialized'"
  ).get();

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

function saveState(state) {
  database.exec("BEGIN");
  try {
    database.exec(`
      DELETE FROM order_items;
      DELETE FROM payments;
      DELETE FROM orders;
      DELETE FROM customers;
      DELETE FROM services;
      DELETE FROM expenses;
      DELETE FROM counters;
    `);

    const insertCustomer = database.prepare(
      "INSERT INTO customers (id, name, phone, address, created_at) VALUES (?, ?, ?, ?, ?)"
    );
    for (const customer of state.customers) {
      insertCustomer.run(customer.id, customer.name, customer.phone, customer.address, customer.createdAt);
    }

    const insertService = database.prepare(
      "INSERT INTO services (id, name, description, unit, price) VALUES (?, ?, ?, ?, ?)"
    );
    for (const service of state.services) {
      insertService.run(service.id, service.name, service.description, service.unit, service.price);
    }

    const insertOrder = database.prepare(`
      INSERT INTO orders (id, order_number, customer_id, customer_name, phone,
        laundry_type, total, price, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertItem = database.prepare(`
      INSERT INTO order_items (order_id, position, service_id, service_name,
        unit, quantity, unit_price, subtotal)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const order of state.orders) {
      insertOrder.run(
        order.id, order.orderNumber, order.customerId, order.customerName, order.phone,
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
      INSERT INTO payments (id, order_id, order_number, customer_name, amount, method, date)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const payment of state.payments) {
      insertPayment.run(
        payment.id, payment.orderId, payment.orderNumber, payment.customerName,
        payment.amount, payment.method, payment.date
      );
    }

    const insertExpense = database.prepare(
      "INSERT INTO expenses (id, category, description, amount, date) VALUES (?, ?, ?, ?, ?)"
    );
    for (const expense of state.expenses) {
      insertExpense.run(expense.id, expense.category, expense.description, expense.amount, expense.date);
    }

    const insertCounter = database.prepare("INSERT INTO counters (name, value) VALUES (?, ?)");
    for (const [name, value] of Object.entries(state.counters)) {
      insertCounter.run(name, value);
    }
    database.prepare(`
      INSERT INTO app_meta (key, value) VALUES ('initialized', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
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

module.exports = { loadState, saveState, findAccountByUsername, createAccount };
