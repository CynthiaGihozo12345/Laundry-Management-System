const express = require("express");
const path = require("path");
const client = require("prom-client");
const crypto = require("crypto");
const { promisify } = require("util");
const { loadState, saveState, findAccountByUsername, createAccount } = require("./database");

const app = express();
const PORT = process.env.PORT || 3001;
const SESSION_COOKIE = "freshfold_session";
const SESSION_DURATION_SECONDS = 8 * 60 * 60;
const PASSWORD_HASH_BYTES = 64;
const PASSWORD_SALT_BYTES = 16;
const scrypt = promisify(crypto.scrypt);

function getAuthConfig() {
  const { SESSION_SECRET } = process.env;
  if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
    return null;
  }
  return { secret: SESSION_SECRET };
}

function signSession(expiresAt, secret) {
  return crypto.createHmac("sha256", secret).update(String(expiresAt)).digest("hex");
}

function hasValidSession(req, secret) {
  const cookies = String(req.headers.cookie || "").split(";");
  const cookie = cookies.map(value => value.trim()).find(value => value.startsWith(`${SESSION_COOKIE}=`));
  if (!cookie) return false;

  const token = cookie.slice(cookie.indexOf("=") + 1);
  const [expiresAt, signature, ...extra] = token.split(".");
  if (extra.length || !/^\d+$/.test(expiresAt || "") || !/^[a-f0-9]{64}$/.test(signature || "")) return false;
  if (Number(expiresAt) <= Math.floor(Date.now() / 1000)) return false;

  const expected = Buffer.from(signSession(expiresAt, secret), "hex");
  const provided = Buffer.from(signature, "hex");
  return crypto.timingSafeEqual(expected, provided);
}

function sessionCookie(req, value, maxAge) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/auth/register", async (req, res) => {
  const config = getAuthConfig();
  if (!config) return res.status(503).json({ error: "Authentication is not configured on the server" });

  const { username, password } = req.body || {};
  if (typeof username !== "string" || username.trim().length < 3 || username.trim().length > 40) {
    return res.status(400).json({ error: "Username must be between 3 and 40 characters" });
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Password must be between 8 and 128 characters" });
  }

  const normalizedUsername = username.trim();
  if (findAccountByUsername(normalizedUsername)) {
    return res.status(409).json({ error: "That username is already registered" });
  }
  const salt = crypto.randomBytes(PASSWORD_SALT_BYTES);
  const passwordHash = await scrypt(password, salt, PASSWORD_HASH_BYTES);
  const account = createAccount(normalizedUsername, salt.toString("hex"), passwordHash.toString("hex"));
  if (!account) return res.status(409).json({ error: "That username is already registered" });
  res.status(201).json({ created: true });
});

app.post("/api/auth/login", async (req, res) => {
  const config = getAuthConfig();
  if (!config) return res.status(503).json({ error: "Authentication is not configured on the server" });

  const { username, password } = req.body || {};
  if (typeof username !== "string" || typeof password !== "string") {
    return res.status(401).json({ error: "Invalid username or password" });
  }

  const account = findAccountByUsername(username.trim());
  let validCredentials = Boolean(
    account &&
    Buffer.from(account.passwordHash, "hex").length === PASSWORD_HASH_BYTES &&
    crypto.timingSafeEqual(
      Buffer.from(account.passwordHash, "hex"),
      await scrypt(password, Buffer.from(account.passwordSalt, "hex"), PASSWORD_HASH_BYTES)
    )
  );
  if (!validCredentials) {
    validCredentials = username === process.env.LOGIN_USERNAME && password === process.env.LOGIN_PASSWORD &&
      Boolean(process.env.LOGIN_USERNAME && process.env.LOGIN_PASSWORD);
  }
  if (!validCredentials) return res.status(401).json({ error: "Invalid username or password" });

  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_DURATION_SECONDS;
  const token = `${expiresAt}.${signSession(expiresAt, config.secret)}`;
  res.set("Set-Cookie", sessionCookie(req, token, SESSION_DURATION_SECONDS));
  res.json({ authenticated: true });
});

app.get("/api/auth/session", (req, res) => {
  const config = getAuthConfig();
  if (!config) return res.status(503).json({ error: "Authentication is not configured on the server" });
  res.json({ authenticated: hasValidSession(req, config.secret) });
});

app.post("/api/auth/logout", (req, res) => {
  res.set("Set-Cookie", sessionCookie(req, "", 0));
  res.json({ authenticated: false });
});

app.use("/api", (req, res, next) => {
  const config = getAuthConfig();
  if (!config) return res.status(503).json({ error: "Authentication is not configured on the server" });
  if (!hasValidSession(req, config.secret)) {
    return res.status(401).json({ error: "Please sign in to access this resource" });
  }
  next();
});

client.collectDefaultMetrics();
const ordersCreated = new client.Counter({
  name: "laundry_orders_created_total",
  help: "Total number of laundry orders created"
});
const ordersByStatus = new client.Gauge({
  name: "laundry_orders_current",
  help: "Current number of laundry orders",
  labelNames: ["status"]
});

const statuses = ["Received", "Washing", "Drying", "Ready for Collection", "Collected", "Cancelled"];
const storedState = loadState();
const customers = storedState.customers;
const services = storedState.initialized ? storedState.services : [
  { id: 1, name: "Wash & Fold", description: "Everyday wash and fold", unit: "kg", price: 1500 },
  { id: 2, name: "Ironing", description: "Pressing and ironing", unit: "item", price: 1000 },
  { id: 3, name: "Dry Cleaning", description: "Professional dry cleaning", unit: "item", price: 5000 },
  { id: 4, name: "Blanket Cleaning", description: "Blanket and bedding cleaning", unit: "item", price: 7000 }
];
const orders = storedState.orders;
const payments = storedState.payments;
const expenses = storedState.expenses;
let nextCustomerId = storedState.counters.nextCustomerId || Math.max(0, ...customers.map(item => item.id)) + 1;
let nextServiceId = storedState.counters.nextServiceId || Math.max(0, ...services.map(item => item.id)) + 1;
let nextOrderId = storedState.counters.nextOrderId || Math.max(0, ...orders.map(item => item.id)) + 1;
let nextPaymentId = storedState.counters.nextPaymentId || Math.max(0, ...payments.map(item => item.id)) + 1;
let nextExpenseId = storedState.counters.nextExpenseId || Math.max(0, ...expenses.map(item => item.id)) + 1;

function persistState() {
  saveState({
    customers,
    services,
    orders,
    payments,
    expenses,
    counters: { nextCustomerId, nextServiceId, nextOrderId, nextPaymentId, nextExpenseId }
  });
}

if (!storedState.initialized) persistState();

function findById(collection, id) {
  return collection.find(item => item.id === Number(id));
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function parseAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function orderPaymentTotals(orderId) {
  const paid = payments
    .filter(payment => payment.orderId === orderId)
    .reduce((sum, payment) => sum + payment.amount, 0);
  const order = findById(orders, orderId);
  return { paid, balance: Math.max(0, order.total - paid) };
}

function withPaymentTotals(order) {
  const { paid, balance } = orderPaymentTotals(order.id);
  return {
    ...order,
    totalPaid: paid,
    balance,
    paymentStatus: balance === 0 ? "Paid" : paid > 0 ? "Partially Paid" : "Unpaid"
  };
}

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "laundry-service", timestamp: new Date().toISOString() });
});

app.get("/api/customers", (req, res) => {
  const query = String(req.query.search || "").trim().toLowerCase();
  res.json(customers.filter(customer =>
    !query || [customer.name, customer.phone, customer.address].some(value => value.toLowerCase().includes(query))
  ));
});

app.post("/api/customers", (req, res) => {
  const { name, phone, address = "" } = req.body;
  if (!isNonEmptyString(name) || !isNonEmptyString(phone)) {
    return res.status(400).json({ error: "Customer name and phone are required" });
  }
  const customer = {
    id: nextCustomerId++,
    name: name.trim(),
    phone: phone.trim(),
    address: String(address).trim(),
    createdAt: new Date().toISOString()
  };
  customers.push(customer);
  persistState();
  res.status(201).json(customer);
});

app.put("/api/customers/:id", (req, res) => {
  const customer = findById(customers, req.params.id);
  if (!customer) return res.status(404).json({ error: "Customer not found" });
  const { name, phone, address = "" } = req.body;
  if (!isNonEmptyString(name) || !isNonEmptyString(phone)) {
    return res.status(400).json({ error: "Customer name and phone are required" });
  }
  Object.assign(customer, { name: name.trim(), phone: phone.trim(), address: String(address).trim() });
  persistState();
  res.json(customer);
});

app.delete("/api/customers/:id", (req, res) => {
  const index = customers.findIndex(customer => customer.id === Number(req.params.id));
  if (index < 0) return res.status(404).json({ error: "Customer not found" });
  if (orders.some(order => order.customerId === Number(req.params.id))) {
    return res.status(409).json({ error: "Customers with existing orders cannot be deleted" });
  }
  const [customer] = customers.splice(index, 1);
  persistState();
  res.json({ message: "Customer deleted", customer });
});

app.get("/api/services", (req, res) => res.json(services));

app.post("/api/services", (req, res) => {
  const { name, description = "", unit = "item", price } = req.body;
  const numericPrice = parseAmount(price);
  if (!isNonEmptyString(name) || !isNonEmptyString(unit) || numericPrice === null) {
    return res.status(400).json({ error: "Service name, unit, and a non-negative price are required" });
  }
  const service = {
    id: nextServiceId++,
    name: name.trim(),
    description: String(description).trim(),
    unit: unit.trim(),
    price: numericPrice
  };
  services.push(service);
  persistState();
  res.status(201).json(service);
});

app.put("/api/services/:id", (req, res) => {
  const service = findById(services, req.params.id);
  if (!service) return res.status(404).json({ error: "Service not found" });
  const { name, description = "", unit = "item", price } = req.body;
  const numericPrice = parseAmount(price);
  if (!isNonEmptyString(name) || !isNonEmptyString(unit) || numericPrice === null) {
    return res.status(400).json({ error: "Service name, unit, and a non-negative price are required" });
  }
  Object.assign(service, {
    name: name.trim(),
    description: String(description).trim(),
    unit: unit.trim(),
    price: numericPrice
  });
  persistState();
  res.json(service);
});

app.delete("/api/services/:id", (req, res) => {
  const index = services.findIndex(service => service.id === Number(req.params.id));
  if (index < 0) return res.status(404).json({ error: "Service not found" });
  if (orders.some(order => order.items.some(item => item.serviceId === Number(req.params.id)))) {
    return res.status(409).json({ error: "Services used by existing orders cannot be deleted" });
  }
  const [service] = services.splice(index, 1);
  persistState();
  res.json({ message: "Service deleted", service });
});

app.get("/api/orders", (req, res) => {
  const query = String(req.query.search || "").trim().toLowerCase();
  const status = req.query.status;
  res.json(orders
    .filter(order => (!status || order.status === status) &&
      (!query || [order.orderNumber, order.customerName, order.phone].some(value => value.toLowerCase().includes(query))))
    .map(withPaymentTotals));
});

app.post("/api/orders", (req, res) => {
  const { customerId, customerName, phone, laundryType, price } = req.body;
  let customer = customerId ? findById(customers, customerId) : null;
  if (customerId && !customer) return res.status(404).json({ error: "Customer not found" });
  if (!customer && (!isNonEmptyString(customerName) || !isNonEmptyString(phone))) {
    return res.status(400).json({ error: "Select a customer or provide customerName and phone" });
  }

  let items;
  if (Array.isArray(req.body.items) && req.body.items.length) {
    items = [];
    for (const requestedItem of req.body.items) {
      const service = findById(services, requestedItem.serviceId);
      const quantity = Number(requestedItem.quantity);
      if (!service) return res.status(400).json({ error: "Each order item must reference an available service" });
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return res.status(400).json({ error: "Each item quantity must be greater than zero" });
      }
      items.push({
        serviceId: service.id,
        serviceName: service.name,
        unit: service.unit,
        quantity,
        unitPrice: service.price,
        subtotal: Math.round(service.price * quantity * 100) / 100
      });
    }
  } else {
    const numericPrice = parseAmount(price);
    if (!isNonEmptyString(laundryType) || numericPrice === null) {
      return res.status(400).json({ error: "Add at least one service item or provide laundryType and a non-negative price" });
    }
    items = [{
      serviceId: null,
      serviceName: laundryType.trim(),
      unit: "item",
      quantity: 1,
      unitPrice: numericPrice,
      subtotal: numericPrice
    }];
  }

  if (!customer) {
    customer = {
      id: nextCustomerId++,
      name: customerName.trim(),
      phone: phone.trim(),
      address: "",
      createdAt: new Date().toISOString()
    };
    customers.push(customer);
  }

  const total = Math.round(items.reduce((sum, item) => sum + item.subtotal, 0) * 100) / 100;
  const order = {
    id: nextOrderId++,
    orderNumber: `FF-${String(nextOrderId - 1).padStart(6, "0")}`,
    customerId: customer.id,
    customerName: customer.name,
    phone: customer.phone,
    items,
    laundryType: items.map(item => item.serviceName).join(", "),
    total,
    price: total,
    status: "Received",
    createdAt: new Date().toISOString()
  };
  orders.push(order);
  persistState();
  ordersCreated.inc();
  res.status(201).json(withPaymentTotals(order));
});

app.patch("/api/orders/:id/status", (req, res) => {
  const order = findById(orders, req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  const { status } = req.body;
  if (!statuses.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${statuses.join(", ")}` });
  }
  order.status = status;
  persistState();
  res.json(withPaymentTotals(order));
});

app.delete("/api/orders/:id", (req, res) => {
  const index = orders.findIndex(order => order.id === Number(req.params.id));
  if (index < 0) return res.status(404).json({ error: "Order not found" });
  const [deleted] = orders.splice(index, 1);
  for (let i = payments.length - 1; i >= 0; i--) {
    if (payments[i].orderId === deleted.id) payments.splice(i, 1);
  }
  persistState();
  res.json({ message: "Order deleted", order: deleted });
});

app.get("/api/payments", (req, res) => res.json(payments));

app.post("/api/orders/:id/payments", (req, res) => {
  const order = findById(orders, req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  const amount = parseAmount(req.body.amount);
  if (amount === null || amount === 0) return res.status(400).json({ error: "Payment amount must be greater than zero" });
  const { balance } = orderPaymentTotals(order.id);
  if (amount > balance) return res.status(400).json({ error: `Payment exceeds the outstanding balance of ${balance}` });
  const payment = {
    id: nextPaymentId++,
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    amount,
    method: isNonEmptyString(req.body.method) ? req.body.method.trim() : "Cash",
    date: new Date().toISOString()
  };
  payments.push(payment);
  persistState();
  res.status(201).json({ payment, order: withPaymentTotals(order) });
});

app.get("/api/expenses", (req, res) => res.json(expenses));

app.post("/api/expenses", (req, res) => {
  const { category, description = "", amount, date } = req.body;
  const numericAmount = parseAmount(amount);
  if (!isNonEmptyString(category) || numericAmount === null || numericAmount === 0) {
    return res.status(400).json({ error: "Expense category and a positive amount are required" });
  }
  const expenseDate = date ? new Date(date) : new Date();
  if (Number.isNaN(expenseDate.getTime())) return res.status(400).json({ error: "Expense date is invalid" });
  const expense = {
    id: nextExpenseId++,
    category: category.trim(),
    description: String(description).trim(),
    amount: numericAmount,
    date: expenseDate.toISOString()
  };
  expenses.push(expense);
  persistState();
  res.status(201).json(expense);
});

app.put("/api/expenses/:id", (req, res) => {
  const expense = findById(expenses, req.params.id);
  if (!expense) return res.status(404).json({ error: "Expense not found" });
  const { category, description = "", amount, date } = req.body;
  const numericAmount = parseAmount(amount);
  const expenseDate = date ? new Date(date) : new Date(expense.date);
  if (!isNonEmptyString(category) || numericAmount === null || numericAmount === 0 || Number.isNaN(expenseDate.getTime())) {
    return res.status(400).json({ error: "Expense category, positive amount, and valid date are required" });
  }
  Object.assign(expense, {
    category: category.trim(),
    description: String(description).trim(),
    amount: numericAmount,
    date: expenseDate.toISOString()
  });
  persistState();
  res.json(expense);
});

app.delete("/api/expenses/:id", (req, res) => {
  const index = expenses.findIndex(expense => expense.id === Number(req.params.id));
  if (index < 0) return res.status(404).json({ error: "Expense not found" });
  const [expense] = expenses.splice(index, 1);
  persistState();
  res.json({ message: "Expense deleted", expense });
});

app.get("/api/dashboard", (req, res) => {
  const revenue = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  res.json({
    customers: customers.length,
    totalOrders: orders.length,
    processingOrders: orders.filter(order => ["Received", "Washing", "Drying"].includes(order.status)).length,
    readyOrders: orders.filter(order => order.status === "Ready for Collection").length,
    revenue,
    expenses: expenseTotal,
    outstanding: orders.reduce((sum, order) => sum + orderPaymentTotals(order.id).balance, 0),
    orderStatuses: Object.fromEntries(statuses.map(status => [status, orders.filter(order => order.status === status).length]))
  });
});

app.get("/api/reports", (req, res) => {
  const from = req.query.from ? new Date(req.query.from) : null;
  const to = req.query.to ? new Date(req.query.to) : null;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
    return res.status(400).json({ error: "Report dates must be valid dates" });
  }
  const inRange = date => (!from || new Date(date) >= from) && (!to || new Date(date) <= new Date(to.getTime() + 86400000 - 1));
  const filteredOrders = orders.filter(order => inRange(order.createdAt));
  const filteredPayments = payments.filter(payment => inRange(payment.date));
  const filteredExpenses = expenses.filter(expense => inRange(expense.date));
  res.json({
    orderCount: filteredOrders.length,
    sales: filteredOrders.filter(order => order.status !== "Cancelled").reduce((sum, order) => sum + order.total, 0),
    revenue: filteredPayments.reduce((sum, payment) => sum + payment.amount, 0),
    expenses: filteredExpenses.reduce((sum, expense) => sum + expense.amount, 0),
    orders: filteredOrders.map(withPaymentTotals),
    payments: filteredPayments,
    expenseRecords: filteredExpenses
  });
});

app.get("/api/reports/orders.csv", (req, res) => {
  const escapeCsv = value => `"${String(value == null ? "" : value).replace(/"/g, '""')}"`;
  const rows = [
    ["Order number", "Customer", "Phone", "Items", "Total", "Paid", "Balance", "Status", "Created at"],
    ...orders.map(order => {
      const totals = orderPaymentTotals(order.id);
      return [
        order.orderNumber, order.customerName, order.phone,
        order.items.map(item => `${item.serviceName} (${item.quantity} ${item.unit})`).join("; "),
        order.total, totals.paid, totals.balance, order.status, order.createdAt
      ];
    })
  ];
  res.type("text/csv").attachment("laundry-orders.csv").send(rows.map(row => row.map(escapeCsv).join(",")).join("\r\n"));
});

app.get("/metrics", async (req, res) => {
  ordersByStatus.reset();
  for (const status of statuses) {
    ordersByStatus.set({ status }, orders.filter(order => order.status === status).length);
  }
  res.set("Content-Type", client.register.contentType);
  res.end(await client.register.metrics());
});

if (require.main === module) {
  async function startServer() {
  if (process.env.NODE_ENV === "production" && !getAuthConfig()) {
    console.error("Authentication is not configured. Set a SESSION_SECRET of at least 32 characters.");
    process.exitCode = 1;
    return;
  }

  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = crypto.randomBytes(48).toString("base64");
  }
  if (!getAuthConfig()) {
    console.error("SESSION_SECRET must be at least 32 characters.");
    process.exitCode = 1;
    return;
  }

  app.listen(PORT, () => console.log(`Laundry app running at http://localhost:${PORT}`));
  }
  startServer().catch(error => {
  console.error(`Unable to start the laundry app: ${error.message}`);
  process.exitCode = 1;
  });
}
module.exports = app;
