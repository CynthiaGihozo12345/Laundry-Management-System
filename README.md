# FreshFold — Laundry Service Management System

An individual DevOps learning project: a small web application for registering laundry orders, tracking order status, running automated tests, packaging with Docker, deploying to Kubernetes, and exposing Prometheus metrics.

## Features
- Register, search, update, and delete customers.
- Add and update laundry services and service prices.
- Create itemized orders with calculated totals and unique order numbers.
- Track orders through Received, Washing, Drying, Ready for Collection, Collected, and Cancelled.
- Record full or partial payments, view balances and payment history, and track expenses.
- Dashboard business metrics and date-filtered sales, revenue, and expense reports.
- Login-protected dashboard and API access.
- Export order records as CSV.
- REST API and health endpoint.
- Prometheus metrics at `/metrics`.
- Jest + Supertest automated tests.
- Dockerfile, Docker Compose, Jenkins pipeline, and Kubernetes manifests.

## Requirements
- Node.js 22.5 or newer (required for the built-in SQLite module)
- npm
- Visual Studio Code
- Optional for DevOps stages: Git, Docker Desktop, Jenkins, kubectl, Minikube, Prometheus, Grafana

## Run locally in VS Code
1. Extract the project ZIP.
2. Open VS Code.
3. Select **File → Open Folder** and choose `Laundry-DevOps-Project`.
4. Open **Terminal → New Terminal**.
5. Check Node and npm:
   ```powershell
   node --version
   npm --version
   ```
6. Install dependencies:
   ```powershell
   npm install
   ```
7. Run automated tests:
   ```powershell
   npm test
   ```
8. Start the application:
   ```powershell
   npm start
   ```
   If `LOGIN_USERNAME` and `LOGIN_PASSWORD` are not set, the app asks you to create them in the terminal. For a persistent or production setup, set `LOGIN_USERNAME`, `LOGIN_PASSWORD`, and a random `SESSION_SECRET` of at least 32 characters in the environment before starting.
9. Open `http://localhost:3000` in your browser.

The username and password are configured with `LOGIN_USERNAME` and `LOGIN_PASSWORD`. A local development run generates a session secret if one is not supplied; sessions will be invalidated when the server restarts. In production, all three values are required. Keep them private and set them in your deployment environment, not in source control.

Business records are stored in SQLite at `data/freshfold.sqlite` by default. Set `DATABASE_PATH` to use a different file location. The application creates and initializes the database automatically on startup. Tests use an in-memory SQLite database.

## API endpoints
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/api/auth/login` | Sign in with the configured username and password |
| GET | `/api/auth/session` | Check whether the current browser session is signed in |
| POST | `/api/auth/logout` | Sign out |
| GET / POST | `/api/customers` | List/search and register customers |
| PUT / DELETE | `/api/customers/:id` | Update or delete a customer |
| GET / POST | `/api/services` | List and add laundry services |
| PUT / DELETE | `/api/services/:id` | Update or delete a service |
| GET | `/api/orders` | List/search orders |
| POST | `/api/orders` | Create an itemized order |
| PATCH | `/api/orders/:id/status` | Update order status |
| DELETE | `/api/orders/:id` | Delete an order |
| GET | `/api/payments` | View payment records |
| POST | `/api/orders/:id/payments` | Record a full or partial payment |
| GET / POST | `/api/expenses` | List and record expenses |
| PUT / DELETE | `/api/expenses/:id` | Update or delete an expense |
| GET | `/api/dashboard` | Business dashboard summary |
| GET | `/api/reports` | Date-filtered sales and expense report |
| GET | `/api/reports/orders.csv` | Download order records as CSV |
| GET | `/metrics` | Prometheus metrics |

Create a customer, then submit an order with service items:
```json
{
  "customerId": 1,
  "items": [
    { "serviceId": 1, "quantity": 2.5 },
    { "serviceId": 2, "quantity": 3 }
  ]
}
```
Each item uses the current service price, and the server calculates the order total. The earlier `customerName`, `phone`, `laundryType`, and `price` order body remains supported for compatibility.

All `/api` endpoints other than the authentication endpoints require the session cookie returned by a successful login. `/health` and `/metrics` remain available to deployment health checks and monitoring.

## Run with Docker
```powershell
docker build -t laundry-service:1 .
docker run -d --name laundry-app -p 3000:3000 `
  -v laundry-data:/app/data `
  -e LOGIN_USERNAME=$env:LOGIN_USERNAME `
  -e LOGIN_PASSWORD=$env:LOGIN_PASSWORD `
  -e SESSION_SECRET=$env:SESSION_SECRET `
  laundry-service:1
```
Open `http://localhost:3000`. To stop and remove:
```powershell
docker stop laundry-app
docker rm laundry-app
```

Alternatively:
```powershell
# Set LOGIN_USERNAME, LOGIN_PASSWORD, and SESSION_SECRET in this shell first.
docker compose up --build -d
docker compose down
```
The named `laundry-data` volume preserves the SQLite database when the container is recreated. `docker compose down -v` also removes that volume and its data.

## Kubernetes / Minikube starter instructions
The manifests are a starting point. For a local Minikube deployment, build the image inside Minikube's Docker environment so Kubernetes can find it:
```powershell
minikube start
minikube image build -t laundry-service:1 .
kubectl create secret generic laundry-app-auth `
  --from-literal=LOGIN_USERNAME=$env:LOGIN_USERNAME `
  --from-literal=LOGIN_PASSWORD=$env:LOGIN_PASSWORD `
  --from-literal=SESSION_SECRET=$env:SESSION_SECRET
kubectl apply -f k8s/
kubectl get pods
kubectl get services
minikube service laundry-service
```
The Kubernetes manifests create and mount a persistent volume claim for SQLite. The deployment uses one replica because this local SQLite file is not suitable for concurrent multi-pod access.
To publish a new version manually:
```powershell
minikube image build -t laundry-service:2 .
kubectl set image deployment/laundry-app laundry-app=laundry-service:2
kubectl rollout status deployment/laundry-app
```

## Jenkins pipeline note
`Jenkinsfile` demonstrates checkout, dependency installation, automated tests, Docker image build, and Kubernetes deployment. It assumes the Jenkins agent has Node.js/npm, Docker access, `kubectl`, and credentials/context for the target cluster. A Jenkins container does not automatically have access to the host Docker daemon or Minikube cluster; configure those integrations before enabling the deployment stage. For Minikube, ensure the image built by Jenkins is available to the Minikube node.

## Monitoring
The application exposes Prometheus-compatible metrics at:
- `http://localhost:3000/metrics`

The supplied `monitoring/prometheus.yml` assumes Prometheus can resolve the target `laundry-app` on a shared Docker network. If Prometheus runs directly on the host, configure a reachable target such as `host.docker.internal:3000` where appropriate.

## Important project notes
- This is a starter application, not a production system.
- SQLite persistence is configured for a single application instance; use a server database for multi-replica production deployments.
- Add input validation, secrets management, and HTTPS before production use.
- Update the project name, repository URL, screenshots, and report with your own implementation evidence.
