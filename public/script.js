const statuses = ["Received", "Washing", "Drying", "Ready for Collection", "Collected", "Cancelled"];
const currency = value => `${Number(value || 0).toLocaleString()} RWF`;
const escapeHtml = value => String(value == null ? "" : value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
})[char]);
const formObject = form => Object.fromEntries(new FormData(form).entries());

document.getElementById("today").textContent = new Date().toLocaleDateString(undefined, {
  weekday: "short", day: "numeric", month: "short", year: "numeric"
});
document.getElementById("expenseDate").value = new Date().toISOString().slice(0, 10);

async function api(url, options) {
  const response = await fetch(url, options);
  const result = response.status === 204 ? null : await response.json();
  if (response.status === 401 && !url.startsWith("/api/auth/")) {
    showLogin("Your session has expired. Please sign in again.");
  }
  if (!response.ok) throw new Error(result && result.error ? result.error : "The request could not be completed.");
  return result;
}

function showLogin(message) {
  document.getElementById("appShell").hidden = true;
  document.getElementById("loginScreen").hidden = false;
  document.getElementById("loginCard").hidden = false;
  document.getElementById("registerCard").hidden = true;
  const loginMessage = document.getElementById("loginMessage");
  loginMessage.textContent = message || "";
  loginMessage.hidden = !message;
  document.getElementById("loginPassword").value = "";
}

function showMessage(id, text, isError) {
  const element = document.getElementById(id);
  element.textContent = text;
  element.classList.toggle("error", Boolean(isError));
}

function showAppError(error) {
  const banner = document.getElementById("appMessage");
  banner.textContent = error ? `Some data could not be loaded: ${error.message}` : "";
  banner.hidden = !error;
}

function requestOptions(method, data) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}

function emptyRow(columns, text) {
  return `<tr><td colspan="${columns}" class="empty">${escapeHtml(text)}</td></tr>`;
}

document.querySelectorAll(".tab").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach(tab => tab.classList.toggle("active", tab === button));
  document.querySelectorAll(".view").forEach(view => view.classList.toggle("active", view.id === `${button.dataset.view}View`));
}));
document.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => {
  document.querySelector(`.tab[data-view="${button.dataset.go}"]`).click();
}));

async function loadDashboard() {
  const dashboard = await api("/api/dashboard");
  document.getElementById("customerCount").textContent = dashboard.customers;
  document.getElementById("totalOrders").textContent = dashboard.totalOrders;
  document.getElementById("processingOrders").textContent = dashboard.processingOrders;
  document.getElementById("readyOrders").textContent = dashboard.readyOrders;
  document.getElementById("revenue").textContent = Number(dashboard.revenue).toLocaleString();
  document.getElementById("expenseTotal").textContent = Number(dashboard.expenses).toLocaleString();
  document.getElementById("statusSummary").innerHTML = statuses.map(status => `
    <div class="status-count"><span class="status ${statusClass(status)}">${escapeHtml(status)}</span>
      <strong>${dashboard.orderStatuses[status] || 0}</strong></div>`).join("");
}

function statusClass(status) {
  return status.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
}

async function loadCustomers() {
  const query = encodeURIComponent(document.getElementById("customerSearch").value.trim());
  const customers = await api(`/api/customers?search=${query}`);
  const select = document.getElementById("orderCustomer");
  const selected = select.value;
  select.innerHTML = '<option value="">Select a customer</option>' + customers.map(customer =>
    `<option value="${customer.id}">${escapeHtml(customer.name)} · ${escapeHtml(customer.phone)}</option>`
  ).join("");
  if (customers.some(customer => String(customer.id) === selected)) select.value = selected;
  const body = document.getElementById("customersBody");
  body.innerHTML = customers.length ? customers.map(customer => `
    <tr><td>${escapeHtml(customer.name)}</td><td>${escapeHtml(customer.phone)}</td><td>${escapeHtml(customer.address || "—")}</td>
      <td><button class="action-btn" onclick="editCustomer(${customer.id})">Edit</button><button class="delete-btn" onclick="deleteCustomer(${customer.id})">Delete</button></td></tr>`
  ).join("") : emptyRow(4, "No customers found. Register the first customer to get started.");
}

async function loadServices() {
  const services = await api("/api/services");
  const body = document.getElementById("servicesBody");
  body.innerHTML = services.length ? services.map(service => `
    <tr><td><strong>${escapeHtml(service.name)}</strong><small class="subline">${escapeHtml(service.description || "")}</small></td>
      <td>Per ${escapeHtml(service.unit)}</td><td>${currency(service.price)}</td>
      <td><button class="action-btn" onclick="editService(${service.id})">Edit</button><button class="delete-btn" onclick="deleteService(${service.id})">Delete</button></td></tr>`
  ).join("") : emptyRow(4, "No services yet. Add a service to create orders.");
  document.querySelectorAll(".order-item-service").forEach(select => {
    const selected = select.value;
    select.innerHTML = '<option value="">Select service</option>' + services.map(service =>
      `<option value="${service.id}" data-price="${service.price}" data-unit="${escapeHtml(service.unit)}">${escapeHtml(service.name)} · ${currency(service.price)}/${escapeHtml(service.unit)}</option>`
    ).join("");
    select.value = selected;
  });
  if (!document.querySelector(".order-item-row")) addOrderItem();
  updateOrderEstimate();
}

function addOrderItem() {
  const row = document.createElement("div");
  row.className = "order-item-row";
  row.innerHTML = `<select class="order-item-service" aria-label="Order service" required><option value="">Select service</option></select>
    <div class="quantity-input"><input class="order-item-quantity" type="number" min="0.01" step="0.01" value="1" aria-label="Quantity" required><button type="button" class="remove-item" aria-label="Remove item">×</button></div>`;
  document.getElementById("orderItems").appendChild(row);
  row.querySelector(".order-item-service").addEventListener("change", updateOrderEstimate);
  row.querySelector(".order-item-quantity").addEventListener("input", updateOrderEstimate);
  row.querySelector(".remove-item").addEventListener("click", () => {
    if (document.querySelectorAll(".order-item-row").length > 1) row.remove();
    updateOrderEstimate();
  });
  loadServices().catch(error => showMessage("orderMessage", error.message, true));
}

function updateOrderEstimate() {
  let total = 0;
  document.querySelectorAll(".order-item-row").forEach(row => {
    const option = row.querySelector(".order-item-service").selectedOptions[0];
    total += Number(option && option.dataset.price || 0) * Number(row.querySelector(".order-item-quantity").value || 0);
  });
  const estimate = document.getElementById("orderEstimate");
  if (estimate) estimate.textContent = currency(total);
}

async function loadOrders() {
  const query = encodeURIComponent(document.getElementById("orderSearch").value.trim());
  const orders = await api(`/api/orders?search=${query}`);
  const body = document.getElementById("ordersBody");
  body.innerHTML = orders.length ? orders.map(order => `
    <tr>
      <td><strong>${escapeHtml(order.orderNumber)}</strong><span class="subline">${escapeHtml(order.customerName)} · ${escapeHtml(order.phone)}</span></td>
      <td>${order.items.map(item => `${escapeHtml(item.serviceName)} · ${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}`).join("<br>")}</td>
      <td><strong>${currency(order.total)}</strong><span class="subline">${escapeHtml(order.paymentStatus)} · ${currency(order.balance)} due</span></td>
      <td><span class="status ${statusClass(order.status)}">${escapeHtml(order.status)}</span>
        <select class="status-select" aria-label="Update status for ${escapeHtml(order.orderNumber)}" onchange="updateStatus(${order.id}, this.value)">
          ${statuses.map(status => `<option value="${escapeHtml(status)}" ${status === order.status ? "selected" : ""}>${escapeHtml(status)}</option>`).join("")}
        </select></td>
      <td>${order.balance > 0 ? `<button class="action-btn" onclick="recordPayment(${order.id}, ${order.balance})">Payment</button>` : ""}
        <button class="delete-btn" onclick="deleteOrder(${order.id})">Delete</button></td>
    </tr>`).join("") : emptyRow(5, "No orders found. Create a customer and add a new order.");
}

async function loadPayments() {
  const payments = (await api("/api/payments")).slice().reverse().slice(0, 12);
  document.getElementById("paymentsBody").innerHTML = payments.length ? payments.map(payment => `
    <tr><td>${new Date(payment.date).toLocaleDateString()}</td><td>${escapeHtml(payment.orderNumber)}</td>
      <td>${escapeHtml(payment.customerName)}</td><td>${escapeHtml(payment.method)}</td><td>${currency(payment.amount)}</td></tr>`
  ).join("") : emptyRow(5, "Payments will appear here when recorded.");
}

async function loadExpenses() {
  const expenses = (await api("/api/expenses")).slice().reverse();
  document.getElementById("expensesBody").innerHTML = expenses.length ? expenses.map(expense => `
    <tr><td>${new Date(expense.date).toLocaleDateString()}</td><td><strong>${escapeHtml(expense.category)}</strong><span class="subline">${escapeHtml(expense.description || "")}</span></td>
      <td>${currency(expense.amount)}</td><td><button class="action-btn" onclick="editExpense(${expense.id})">Edit</button><button class="delete-btn" onclick="deleteExpense(${expense.id})">Delete</button></td></tr>`
  ).join("") : emptyRow(4, "No expenses recorded yet.");
}

async function runReport() {
  const params = new URLSearchParams();
  if (document.getElementById("reportFrom").value) params.set("from", document.getElementById("reportFrom").value);
  if (document.getElementById("reportTo").value) params.set("to", document.getElementById("reportTo").value);
  const report = await api(`/api/reports?${params.toString()}`);
  document.getElementById("reportOrders").textContent = report.orderCount;
  document.getElementById("reportSales").textContent = Number(report.sales).toLocaleString();
  document.getElementById("reportRevenue").textContent = Number(report.revenue).toLocaleString();
  document.getElementById("reportExpenses").textContent = Number(report.expenses).toLocaleString();
  document.getElementById("reportBody").innerHTML = report.orders.length ? report.orders.map(order => `
    <tr><td>${escapeHtml(order.orderNumber)}</td><td>${escapeHtml(order.customerName)}</td>
      <td>${new Date(order.createdAt).toLocaleDateString()}</td><td>${currency(order.total)}</td><td>${currency(order.totalPaid)}</td>
      <td><span class="status ${statusClass(order.status)}">${escapeHtml(order.status)}</span></td></tr>`
  ).join("") : emptyRow(6, "No orders in this period.");
}

async function refreshAll() {
  const tasks = [loadDashboard, loadCustomers, loadServices, loadOrders, loadPayments, loadExpenses, runReport];
  const results = await Promise.allSettled(tasks.map(task => task()));
  const failed = results.find(result => result.status === "rejected");
  if (failed) showAppError(failed.reason);
  else showAppError(null);
}

document.getElementById("orderForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const customerId = Number(document.getElementById("orderCustomer").value);
  const items = Array.from(document.querySelectorAll(".order-item-row"), row => ({
    serviceId: Number(row.querySelector(".order-item-service").value),
    quantity: Number(row.querySelector(".order-item-quantity").value)
  }));
  try {
    await api("/api/orders", requestOptions("POST", { customerId, items }));
    form.reset();
    document.getElementById("orderItems").innerHTML = "";
    addOrderItem();
    showMessage("orderMessage", "Order created successfully.");
    await Promise.all([loadOrders(), loadPayments(), loadDashboard(), runReport()]);
  } catch (error) {
    showMessage("orderMessage", error.message, true);
  }
});

document.getElementById("customerForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api("/api/customers", requestOptions("POST", formObject(form)));
    form.reset();
    showMessage("customerMessage", "Customer saved successfully.");
    await Promise.all([loadCustomers(), loadDashboard()]);
  } catch (error) {
    showMessage("customerMessage", error.message, true);
  }
});

document.getElementById("serviceForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formObject(form);
  data.price = Number(data.price);
  try {
    await api("/api/services", requestOptions("POST", data));
    form.reset();
    showMessage("serviceMessage", "Service added successfully.");
    await loadServices();
  } catch (error) {
    showMessage("serviceMessage", error.message, true);
  }
});

document.getElementById("expenseForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formObject(form);
  data.amount = Number(data.amount);
  try {
    await api("/api/expenses", requestOptions("POST", data));
    form.reset();
    document.getElementById("expenseDate").value = new Date().toISOString().slice(0, 10);
    showMessage("expenseMessage", "Expense recorded successfully.");
    await Promise.all([loadExpenses(), loadDashboard(), runReport()]);
  } catch (error) {
    showMessage("expenseMessage", error.message, true);
  }
});

async function updateStatus(id, status) {
  try {
    await api(`/api/orders/${id}/status`, requestOptions("PATCH", { status }));
    await Promise.all([loadOrders(), loadDashboard(), runReport()]);
  } catch (error) {
    alert(error.message);
    await loadOrders();
  }
}

async function recordPayment(id, balance) {
  const amount = Number(prompt(`Outstanding balance: ${currency(balance)}. Enter payment amount:`));
  if (!Number.isFinite(amount) || amount <= 0) return;
  const method = prompt("Payment method (Cash, Mobile Money, Card):", "Cash");
  if (method === null) return;
  try {
    await api(`/api/orders/${id}/payments`, requestOptions("POST", { amount, method }));
    await Promise.all([loadOrders(), loadPayments(), loadDashboard(), runReport()]);
  } catch (error) {
    alert(error.message);
  }
}

async function deleteOrder(id) {
  if (!confirm("Delete this order and its payment records?")) return;
  try {
    await api(`/api/orders/${id}`, { method: "DELETE" });
    await Promise.all([loadOrders(), loadPayments(), loadDashboard(), runReport()]);
  } catch (error) { alert(error.message); }
}

async function editCustomer(id) {
  const customers = await api("/api/customers");
  const customer = customers.find(item => item.id === id);
  if (!customer) return;
  const name = prompt("Customer name:", customer.name);
  if (name === null) return;
  const phone = prompt("Phone number:", customer.phone);
  if (phone === null) return;
  const address = prompt("Address:", customer.address);
  if (address === null) return;
  try {
    await api(`/api/customers/${id}`, requestOptions("PUT", { name, phone, address }));
    await loadCustomers();
  } catch (error) { alert(error.message); }
}

async function deleteCustomer(id) {
  if (!confirm("Delete this customer? Customers with existing orders cannot be deleted.")) return;
  try {
    await api(`/api/customers/${id}`, { method: "DELETE" });
    await Promise.all([loadCustomers(), loadDashboard()]);
  } catch (error) { alert(error.message); }
}

async function editService(id) {
  const services = await api("/api/services");
  const service = services.find(item => item.id === id);
  if (!service) return;
  const name = prompt("Service name:", service.name);
  if (name === null) return;
  const price = Number(prompt("Price (RWF):", service.price));
  if (!Number.isFinite(price) || price < 0) return alert("Enter a valid non-negative price.");
  try {
    await api(`/api/services/${id}`, requestOptions("PUT", { ...service, name, price }));
    await loadServices();
  } catch (error) { alert(error.message); }
}

async function deleteService(id) {
  if (!confirm("Delete this service? Services used by existing orders cannot be deleted.")) return;
  try { await api(`/api/services/${id}`, { method: "DELETE" }); await loadServices(); }
  catch (error) { alert(error.message); }
}

async function editExpense(id) {
  const expenses = await api("/api/expenses");
  const expense = expenses.find(item => item.id === id);
  if (!expense) return;
  const category = prompt("Expense category:", expense.category);
  if (category === null) return;
  const amount = Number(prompt("Amount (RWF):", expense.amount));
  if (!Number.isFinite(amount) || amount <= 0) return alert("Enter a valid positive amount.");
  try {
    await api(`/api/expenses/${id}`, requestOptions("PUT", { ...expense, category, amount }));
    await Promise.all([loadExpenses(), loadDashboard(), runReport()]);
  } catch (error) { alert(error.message); }
}

async function deleteExpense(id) {
  if (!confirm("Delete this expense record?")) return;
  try {
    await api(`/api/expenses/${id}`, { method: "DELETE" });
    await Promise.all([loadExpenses(), loadDashboard(), runReport()]);
  } catch (error) { alert(error.message); }
}

document.getElementById("addItemBtn").addEventListener("click", addOrderItem);
document.getElementById("refreshOrders").addEventListener("click", () => loadOrders().catch(showAppError));
document.getElementById("orderSearch").addEventListener("input", () => loadOrders().catch(showAppError));
document.getElementById("customerSearch").addEventListener("input", () => loadCustomers().catch(showAppError));
document.getElementById("runReport").addEventListener("click", () => runReport().catch(error => alert(error.message)));

let appInitialized = false;

async function openDashboard() {
  document.getElementById("loginScreen").hidden = true;
  document.getElementById("appShell").hidden = false;
  if (!appInitialized) {
    addOrderItem();
    appInitialized = true;
  }
  await refreshAll();
}

document.getElementById("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/auth/login", requestOptions("POST", formObject(form)));
    form.reset();
    document.getElementById("loginMessage").hidden = true;
    await openDashboard();
  } catch (error) {
    showLogin(error.message);
  } finally {
    button.disabled = false;
  }
});

document.getElementById("registerForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formObject(form);
  if (data.password !== data.confirmPassword) {
    const message = document.getElementById("registerMessage");
    message.textContent = "Passwords do not match";
    message.hidden = false;
    return;
  }
  delete data.confirmPassword;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/auth/register", requestOptions("POST", data));
    document.getElementById("loginUsername").value = data.username;
    form.reset();
    showLogin("Account created. Please sign in.");
  } catch (error) {
    const message = document.getElementById("registerMessage");
    message.textContent = error.message;
    message.hidden = false;
  } finally {
    button.disabled = false;
  }
});

document.getElementById("showLoginBtn").addEventListener("click", () => showLogin(""));
document.getElementById("showRegisterBtn").addEventListener("click", () => {
  document.getElementById("loginCard").hidden = true;
  document.getElementById("registerCard").hidden = false;
  document.getElementById("loginMessage").hidden = true;
  document.getElementById("registerMessage").hidden = true;
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { method: "POST" });
    showLogin("");
  } catch (error) {
    showAppError(error);
  }
});

async function restoreSession() {
  try {
    const session = await api("/api/auth/session");
    if (session.authenticated) await openDashboard();
  } catch (error) {
    showLogin(error.message);
  }
}

restoreSession();
