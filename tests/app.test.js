const request = require("supertest");
process.env.LOGIN_USERNAME = "test-user";
process.env.LOGIN_PASSWORD = "test-password";
process.env.SESSION_SECRET = "test-session-secret-with-at-least-32-chars";
const app = require("../server");
const { loadState, findAccountByUsername } = require("../database");
let agent;

describe("Laundry Service API", () => {
  beforeEach(async () => {
    agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "test-user", password: "test-password" });
    // Keep each test independent by deleting all orders created in previous tests.
    const response = await agent.get("/api/orders");
    for (const order of response.body) {
      await agent.delete(`/api/orders/${order.id}`);
    }
  });

  test("requires authentication for dashboard data", async () => {
    const response = await request(app).get("/api/dashboard");
    expect(response.statusCode).toBe(401);
  });

  test("rejects invalid login credentials", async () => {
    const response = await request(app).post("/api/auth/login").send({
      username: "test-user", password: "incorrect"
    });
    expect(response.statusCode).toBe(401);
  });

  test("creates accounts in SQLite and signs in with the stored password hash", async () => {
    const registration = await request(app).post("/api/auth/register").send({
      username: "new-laundry-user", password: "a-secure-password"
    });
    expect(registration.statusCode).toBe(201);
    expect(registration.body).toEqual({ created: true });
    const storedAccount = findAccountByUsername("new-laundry-user");
    expect(storedAccount.passwordHash).not.toBe("a-secure-password");
    expect(storedAccount.passwordSalt).toHaveLength(32);

    const duplicate = await request(app).post("/api/auth/register").send({
      username: "NEW-LAUNDRY-USER", password: "another-secure-password"
    });
    expect(duplicate.statusCode).toBe(409);

    const invalidLogin = await request(app).post("/api/auth/login").send({
      username: "new-laundry-user", password: "incorrect-password"
    });
    expect(invalidLogin.statusCode).toBe(401);

    const login = await request.agent(app).post("/api/auth/login").send({
      username: "new-laundry-user", password: "a-secure-password"
    });
    expect(login.statusCode).toBe(200);
    expect(login.headers["set-cookie"]).toBeDefined();
  });

  test("requires a sufficiently long password when registering", async () => {
    const response = await request(app).post("/api/auth/register").send({
      username: "short-password-user", password: "short"
    });
    expect(response.statusCode).toBe(400);
  });

  test("ends the session on logout", async () => {
    expect((await agent.get("/api/dashboard")).statusCode).toBe(200);
    await agent.post("/api/auth/logout");
    expect((await agent.get("/api/dashboard")).statusCode).toBe(401);
  });

  test("health endpoint returns service status", async () => {
    const response = await agent.get("/health");
    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe("ok");
  });

  test("persists business records in SQLite", async () => {
    const response = await agent.post("/api/expenses").send({
      category: "Water", amount: 1200, description: "Database persistence check"
    });

    expect(response.statusCode).toBe(201);
    expect(loadState().expenses).toContainEqual(expect.objectContaining({
      id: response.body.id,
      description: "Database persistence check"
    }));

    await agent.delete(`/api/expenses/${response.body.id}`);
  });

  test("keeps laundry records private to the account that created them", async () => {
    const firstCustomer = await agent.post("/api/customers").send({
      name: "First account customer", phone: "0780000002", address: "First account"
    });
    const firstService = await agent.post("/api/services").send({
      name: "First account service", unit: "kg", price: 1800
    });
    const firstOrder = await agent.post("/api/orders").send({
      customerId: firstCustomer.body.id,
      items: [{ serviceId: firstService.body.id, quantity: 2 }]
    });
    const firstPayment = await agent.post(`/api/orders/${firstOrder.body.id}/payments`).send({
      amount: 1000, method: "Cash"
    });
    const firstExpense = await agent.post("/api/expenses").send({
      category: "First account expense", amount: 500, description: "Private expense"
    });
    expect(firstPayment.statusCode).toBe(201);
    expect(firstExpense.statusCode).toBe(201);

    const registration = await request(app).post("/api/auth/register").send({
      username: "isolated-user", password: "another-secure-password"
    });
    expect(registration.statusCode).toBe(201);
    const secondAgent = request.agent(app);
    const login = await secondAgent.post("/api/auth/login").send({
      username: "isolated-user", password: "another-secure-password"
    });
    expect(login.statusCode).toBe(200);

    expect((await secondAgent.get("/api/customers")).body).toEqual([]);
    expect((await secondAgent.get("/api/services")).body).not.toContainEqual(
      expect.objectContaining({ name: "First account service" })
    );
    expect((await secondAgent.get("/api/orders")).body).toEqual([]);
    expect((await secondAgent.get("/api/payments")).body).toEqual([]);
    expect((await secondAgent.get("/api/expenses")).body).toEqual([]);
    expect((await secondAgent.get("/api/reports")).body.orderCount).toBe(0);

    const secondCustomer = await secondAgent.post("/api/customers").send({
      name: "Second account customer", phone: "0780000003"
    });
    const secondService = await secondAgent.post("/api/services").send({
      name: "Second account service", unit: "item", price: 2500
    });
    const secondOrder = await secondAgent.post("/api/orders").send({
      customerId: secondCustomer.body.id,
      items: [{ serviceId: secondService.body.id, quantity: 1 }]
    });
    const secondExpense = await secondAgent.post("/api/expenses").send({
      category: "Second account expense", amount: 300, description: "Other private expense"
    });

    expect((await agent.get("/api/customers")).body).toContainEqual(
      expect.objectContaining({ id: firstCustomer.body.id })
    );
    expect((await agent.get("/api/customers")).body).not.toContainEqual(
      expect.objectContaining({ id: secondCustomer.body.id })
    );
    expect((await agent.get("/api/services")).body).not.toContainEqual(
      expect.objectContaining({ name: "Second account service" })
    );
    expect((await agent.get("/api/orders")).body.map(order => order.id)).toEqual([firstOrder.body.id]);
    expect((await agent.get("/api/payments")).body.map(payment => payment.id)).toEqual([firstPayment.body.payment.id]);
    expect((await agent.get("/api/expenses")).body).toContainEqual(
      expect.objectContaining({ id: firstExpense.body.id })
    );
    expect((await agent.get("/api/expenses")).body).not.toContainEqual(
      expect.objectContaining({ id: secondExpense.body.id })
    );
    expect((await agent.patch(`/api/orders/${secondOrder.body.id}/status`).send({ status: "Washing" })).statusCode)
      .toBe(404);
    expect((await agent.get("/api/reports")).body.orderCount).toBe(1);
    expect((await agent.get("/api/reports/orders.csv")).text).not.toContain("Second account customer");
    expect((await secondAgent.get("/api/reports/orders.csv")).text).not.toContain("First account customer");
  });

  test("creates a laundry order", async () => {
    const response = await agent.post("/api/orders").send({
      customerName: "Alice Uwase", phone: "0780000000",
      laundryType: "Regular clothes", price: 5000
    });
    expect(response.statusCode).toBe(201);
    expect(response.body.customerName).toBe("Alice Uwase");
    expect(response.body.status).toBe("Received");
  });

  test("rejects an order with missing fields", async () => {
    const response = await agent.post("/api/orders").send({ customerName: "Alice" });
    expect(response.statusCode).toBe(400);
  });

  test("rejects a negative price", async () => {
    const response = await agent.post("/api/orders").send({
      customerName: "Alice", phone: "0780000000", laundryType: "Bedding", price: -10
    });
    expect(response.statusCode).toBe(400);
  });

  test("updates an order status", async () => {
    const created = await agent.post("/api/orders").send({
      customerName: "John", phone: "0781111111", laundryType: "Blankets", price: 8000
    });
    const response = await agent.patch(`/api/orders/${created.body.id}/status`).send({ status: "Washing" });
    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe("Washing");
  });

  test("creates customers and services, calculates order totals, and records partial payments", async () => {
    const customerResponse = await agent.post("/api/customers").send({
      name: "Sam Customer", phone: "0782222222", address: "Main Street"
    });
    expect(customerResponse.statusCode).toBe(201);
    const serviceResponse = await agent.post("/api/services").send({
      name: "Test wash", unit: "kg", price: 1250
    });
    expect(serviceResponse.statusCode).toBe(201);

    const orderResponse = await agent.post("/api/orders").send({
      customerId: customerResponse.body.id,
      items: [{ serviceId: serviceResponse.body.id, quantity: 2 }]
    });
    expect(orderResponse.statusCode).toBe(201);
    expect(orderResponse.body.orderNumber).toMatch(/^FF-\d{6}$/);
    expect(orderResponse.body.total).toBe(2500);
    expect(orderResponse.body.balance).toBe(2500);

    const paymentResponse = await agent.post(`/api/orders/${orderResponse.body.id}/payments`).send({
      amount: 1000, method: "Mobile Money"
    });
    expect(paymentResponse.statusCode).toBe(201);
    expect(paymentResponse.body.order.totalPaid).toBe(1000);
    expect(paymentResponse.body.order.balance).toBe(1500);
    expect(paymentResponse.body.order.paymentStatus).toBe("Partially Paid");

    const overpayment = await agent.post(`/api/orders/${orderResponse.body.id}/payments`).send({ amount: 1501 });
    expect(overpayment.statusCode).toBe(400);

    await agent.delete(`/api/orders/${orderResponse.body.id}`);
    await agent.delete(`/api/customers/${customerResponse.body.id}`);
    await agent.delete(`/api/services/${serviceResponse.body.id}`);
  });

  test("records expenses and returns dashboard, report, and CSV data", async () => {
    const expense = await agent.post("/api/expenses").send({
      category: "Water", amount: 12000, date: "2025-01-15", description: "Monthly bill"
    });
    expect(expense.statusCode).toBe(201);
    const updated = await agent.put(`/api/expenses/${expense.body.id}`).send({
      category: "Water", amount: 13000, date: "2025-01-15", description: "Updated bill"
    });
    expect(updated.body.amount).toBe(13000);

    const cancelledOrder = await agent.post("/api/orders").send({
      customerName: "Cancelled Order", phone: "0780000001", laundryType: "Wash", price: 5000
    });
    await agent.patch(`/api/orders/${cancelledOrder.body.id}/status`).send({ status: "Cancelled" });

    const dashboard = await agent.get("/api/dashboard");
    expect(dashboard.statusCode).toBe(200);
    expect(dashboard.body).toHaveProperty("processingOrders");
    expect(dashboard.body).toHaveProperty("revenue");

    const allTimeReport = await agent.get("/api/reports");
    expect(allTimeReport.body.orderCount).toBe(1);
    expect(allTimeReport.body.sales).toBe(0);

    const report = await agent.get("/api/reports?from=2025-01-01&to=2025-01-31");
    expect(report.statusCode).toBe(200);
    expect(report.body.expenses).toBe(13000);

    const csv = await agent.get("/api/reports/orders.csv");
    expect(csv.statusCode).toBe(200);
    expect(csv.text).toContain('"Order number","Customer","Phone"');
    await agent.delete(`/api/expenses/${expense.body.id}`);
  });

  test("returns metrics in Prometheus format", async () => {
    const response = await agent.get("/metrics");
    expect(response.statusCode).toBe(200);
    expect(response.text).toContain("laundry_orders_created_total");
  });
});
