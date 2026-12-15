# FreshFold Laundry Management System

**Individual DevOps Project / 30 marks**

**Submission deadline:** 15 December 2026 at 23:59

FreshFold is a live laundry-service management application that demonstrates an automated software delivery lifecycle. The project combines application development, Git source control, automated testing, Docker packaging, Jenkins CI/CD, Render deployment, Kubernetes manifests, health checks, and Prometheus monitoring.

> **Student submission:** Add the GitHub repository URL, live Render URL, Jenkins URL, and screenshots before final submission.

## 1. Project brief

As a DevOps engineer, I planned and implemented a CI/CD pipeline that automatically takes source-code changes from GitHub through dependency installation and testing, builds a Docker image, and deploys the application to a live environment.

The implementation provides:

- A real-world laundry-management application.
- A single-source repository containing application, tests, and infrastructure configuration.
- Automated build and test stages in Jenkins.
- Containerized deployment with Docker.
- A live deployment triggered through a Render Deploy Hook.
- Optional Kubernetes deployment manifests.
- Health checks and Prometheus-compatible metrics.
- Markdown documentation suitable for teacher demonstration and assessment.

## 2. Application features

FreshFold allows an authenticated user to:

- Register and sign in.
- Register, search, edit, and delete customers.
- Create, search, edit, and delete laundry services.
- Create itemized orders and calculate totals automatically.
- Move orders through `Received`, `Washing`, `Drying`, `Ready for Collection`, `Collected`, and `Cancelled`.
- Record full or partial payments.
- View customer balances and payment history.
- Record, edit, and delete business expenses.
- View dashboard totals and date-filtered reports.
- Export order records as CSV.

## 3. Technology stack

| Area | Technology |
|---|---|
| Application | Node.js 22, Express |
| Database | SQLite |
| Front end | HTML, CSS, JavaScript |
| Authentication | Salted password hashing and signed browser sessions |
| Automated tests | Jest and Supertest |
| Containerization | Docker and Docker Compose |
| CI/CD | Jenkins Declarative Pipeline |
| Deployment | Render Deploy Hook |
| Container orchestration | Kubernetes / Minikube manifests |
| Monitoring | Prometheus-compatible metrics |
| Source control | Git and GitHub |

## 4. Assignment requirement coverage

| Required DevOps task | Implementation |
|---|---|
| Choose a real-world application scenario | Laundry customer, order, payment, expense, and report management |
| Plan the application and pipeline | GitHub source repository; Jenkins stages from checkout to deployment |
| Source code management | GitHub repository with the complete application and infrastructure files |
| Build the application | Jenkins runs `npm ci` and Docker builds the production image |
| Automated testing | Jest and Supertest run in Jenkins before deployment |
| Containerization | Node 22 Alpine Docker image with persistent `/app/data` storage |
| Continuous integration | Jenkins checks out code, installs dependencies, tests, and builds an image |
| Continuous delivery/deployment | Jenkins calls a secured Render Deploy Hook after a successful build |
| Live running environment | Render hosts the deployed Docker application |
| Continuous monitoring | `/health` provides service health; `/metrics` exposes Prometheus metrics |
| Working evidence | Pipeline logs, test results, Docker image, live URL, screenshots, and repository |

## 5. System architecture

```text
Developer
   |
   | push source changes
   v
GitHub Repository
   |
   | Jenkins SCM checkout / webhook
   v
Jenkins Pipeline
   |
   +--> npm ci
   +--> npm test
   +--> docker build
   |
   | successful build
   v
Render Deploy Hook
   |
   v
Live FreshFold Docker Container
   |
   +--> Node.js / Express application
   +--> SQLite persistent storage
   +--> /health health endpoint
   +--> /metrics Prometheus endpoint
```

The application is a single deployable service. The Docker container runs the Node.js server on port `3000`, exposes the web interface and REST API, and stores SQLite data in the `/app/data` volume.

## 6. Repository structure

| Path | Purpose |
|---|---|
| `server.js` | Express application, REST API, authentication, health, and metrics |
| `database.js` | SQLite initialization and data persistence |
| `public/` | Browser interface, JavaScript, and styles |
| `tests/app.test.js` | Jest and Supertest API tests |
| `Dockerfile` | Production container image definition |
| `docker-compose.yml` | Local container deployment |
| `Jenkinsfile` | Jenkins checkout, install, test, build, and deployment pipeline |
| `k8s/deployment.yaml` | Kubernetes Deployment with health probes and persistent storage |
| `k8s/service.yaml` | Kubernetes NodePort service |
| `k8s/persistent-volume-claim.yaml` | Persistent storage for the SQLite database |
| `monitoring/prometheus.yml` | Prometheus scrape configuration |

## 7. Local setup

### Prerequisites

- Windows 10 or 11
- Node.js 22.5 or newer
- npm
- Git
- Docker Desktop for container verification
- Jenkins for CI/CD demonstration
- Optional: kubectl and Minikube

### Run from source

```powershell
git clone https://github.com/CynthiaGihozo12345/Laundry-Management-System.git
cd Laundry-Management-System
npm ci
npm test
$env:SESSION_SECRET="replace-with-a-random-secret-at-least-32-characters"
npm start
```

Open `http://localhost:3000`.

SQLite data is stored at `data/freshfold.sqlite` by default. Set `DATABASE_PATH` to use another location. Tests use an in-memory database where appropriate.

### Create the first account

1. Open the application.
2. Enter a username of 3–40 characters.
3. Enter a password of at least 8 characters.
4. Confirm the password.
5. Sign in and use the dashboard.

Passwords are salted and hashed. The `SESSION_SECRET` must contain at least 32 characters. Do not commit secrets or production environment variables to Git.

Each account has its own customers, services, orders, payments, expenses, dashboard, and reports. When upgrading a database with existing shared records, those records are assigned to the first account that successfully signs in after the upgrade.

## 8. Automated tests

Run the complete test suite:

```powershell
npm test
```

The test suite verifies authentication, login rejection, password requirements, session logout, customer and service operations, itemized orders, payment calculations, order status updates, expense persistence, dashboard and reports, CSV export, health checks, and Prometheus metrics.

Example result:

```text
PASS tests/app.test.js
Test Suites: 1 passed
Tests: passed
```

Jenkins stops the pipeline when `npm test` returns a failure.

## 9. Docker setup

Build and run the image:

```powershell
docker build -t laundry-service:1 .
docker run -d --name laundry-app `
  -p 3000:3000 `
  -v laundry-data:/app/data `
  -e SESSION_SECRET="replace-with-a-random-secret-at-least-32-characters" `
  laundry-service:1
```

Verify the container:

```powershell
docker ps
docker logs laundry-app
curl http://localhost:3000/health
```

Open `http://localhost:3000/metrics` to inspect application metrics.

Stop and remove the local container:

```powershell
docker stop laundry-app
docker rm laundry-app
```

### Docker Compose

Set the session secret and start the application:

```powershell
$env:SESSION_SECRET="replace-with-a-random-secret-at-least-32-characters"
docker compose up --build -d
docker compose ps
```

Stop the application:

```powershell
docker compose down
```

The named `laundry-data` volume keeps SQLite data when containers are recreated. `docker compose down -v` deletes the volume and all stored business records.

## 10. Jenkins CI/CD pipeline

The pipeline in `Jenkinsfile` contains these stages:

1. **Checkout** — Jenkins gets the latest source with `checkout scm`.
2. **Install Dependencies** — Jenkins runs `npm ci`.
3. **Automated Tests** — Jenkins runs `npm test`.
4. **Build Docker Image** — Jenkins builds `laundry-service:<BUILD_NUMBER>`.
5. **Deploy to Render** — Jenkins reads the Render Deploy Hook from Jenkins credentials and calls it with `curl`.
6. **Post stages** — Jenkins prints success or failure information.

### Jenkins setup

1. Install Jenkins and Git.
2. Ensure Jenkins can run `node`, `npm`, `docker`, and `curl`.
3. Create a Jenkins Pipeline job.
4. Configure the job to use the GitHub repository.
5. Set the Script Path to `Jenkinsfile`.
6. Configure a webhook or polling trigger for source changes.
7. In Jenkins, create a **Secret text** credential with ID `render-deploy-hook`.
8. Paste the Render Deploy Hook URL as the secret value.
9. Run **Build Now**.

The deployment credential is not stored in the source code or Jenkinsfile.

### Verify continuous deployment

1. Make a small application change.
2. Commit it.
3. Push it to the configured GitHub branch.
4. Jenkins begins a new build.
5. Confirm that dependency installation succeeds.
6. Confirm that all tests pass.
7. Confirm that the Docker image build succeeds.
8. Confirm that Jenkins calls the Render Deploy Hook.
9. Open the live Render URL and confirm the change.

## 11. Render live deployment

The deployed application should be documented with:

- Live URL:
- Render service name:
- Runtime: Docker
- Region:
- Deployment trigger: Render Deploy Hook
- Required environment variable: `SESSION_SECRET`
- Persistent storage approach:

For this project, `SESSION_SECRET` is stored as a Render environment variable. The SQLite database should be stored on a Render persistent disk mounted at `/app/data` for production-style persistence.

Render is also the final deployment target used by Jenkins. The hook starts a Render deployment after Jenkins tests and the Docker build complete successfully.

## 12. Kubernetes / Minikube deployment

The repository also contains Kubernetes configuration:

- `k8s/deployment.yaml`
- `k8s/service.yaml`
- `k8s/persistent-volume-claim.yaml`

Create a local Kubernetes deployment:

```powershell
minikube start
minikube image build -t laundry-service:1 .
kubectl create secret generic laundry-app-auth `
  --from-literal=SESSION_SECRET="replace-with-a-random-secret-at-least-32-characters"
kubectl apply -f k8s/
kubectl get pods
kubectl get services
minikube service laundry-service
```

The manifests include:

- A persistent volume claim.
- A read-only external traffic service using NodePort.
- A liveness probe at `/health`.
- A readiness probe at `/health`.
- CPU and memory limits.
- A Kubernetes Secret for `SESSION_SECRET`.

The Deployment uses one replica because local SQLite is not suitable for concurrent access across multiple independent replicas.

## 13. Monitoring

The application exposes:

| Endpoint | Purpose |
|---|---|
| `GET /health` | Checks whether the application process is available |
| `GET /metrics` | Exposes Prometheus-format application and Node.js metrics |

The metrics endpoint includes application metrics such as:

- `laundry_orders_created_total`
- `laundry_orders_current`
- Default Prometheus Node.js process metrics

Use `monitoring/prometheus.yml` to configure a Prometheus server to scrape the FreshFold container. In Docker Compose-style networking, the target is `laundry-app:3000`. If Prometheus runs directly on the host, use a reachable host address instead.

Continuous monitoring is demonstrated through:

- Jenkins build and deployment logs.
- Kubernetes liveness and readiness probes.
- Render service logs and health/status information.
- The `/health` endpoint.
- Prometheus metrics.

## 14. API summary

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Register an account |
| POST | `/api/auth/login` | Sign in |
| GET | `/api/auth/session` | Check authentication |
| POST | `/api/auth/logout` | End the session |
| GET / POST | `/api/customers` | List or register customers |
| PUT / DELETE | `/api/customers/:id` | Update or delete a customer |
| GET / POST | `/api/services` | List or create services |
| PUT / DELETE | `/api/services/:id` | Update or delete a service |
| GET / POST | `/api/orders` | List or create orders |
| PATCH | `/api/orders/:id/status` | Update order status |
| DELETE | `/api/orders/:id` | Delete an order |
| POST | `/api/orders/:id/payments` | Record a payment |
| GET | `/api/payments` | View payments |
| GET / POST | `/api/expenses` | List or record expenses |
| PUT / DELETE | `/api/expenses/:id` | Update or delete an expense |
| GET | `/api/dashboard` | Dashboard summary |
| GET | `/api/reports` | Date-filtered report |
| GET | `/api/reports/orders.csv` | Export orders |
| GET | `/health` | Health check |
| GET | `/metrics` | Prometheus metrics |

The `/health` and `/metrics` endpoints are public for monitoring. Protected API endpoints require an authenticated session cookie.

## 15. Teacher demonstration guide

Use this sequence during presentation:

1. Open GitHub and show the application source, Dockerfile, Jenkinsfile, tests, Kubernetes files, and monitoring configuration.
2. Open Jenkins and show at least one successful pipeline build.
3. Open the pipeline and explain the stages: checkout, dependency installation, testing, Docker build, and deployment.
4. Open Jenkins **Console Output** and identify the test and Docker build evidence.
5. Open the live Render application and demonstrate account registration and login.
6. Register a customer.
7. Add a laundry service.
8. Create an itemized order and show that the total is calculated.
9. Change the order status.
10. Record a partial or full payment.
11. Record an expense and show dashboard/report changes.
12. Open `/health` and show `status: "ok"`.
13. Open `/metrics` and show application metric names.
14. Demonstrate a source-code change and a new Jenkins build.
15. Refresh the live deployment and show that the change is visible.
16. If Kubernetes is available, run `kubectl get pods` and `kubectl get services`.

### Demonstration data

Use consistent sample data:

- Customer: `Alice Uwase`
- Phone: `0780000000`
- Service: `Wash and Fold`
- Unit: `kg`
- Price: `1200 RWF`
- Quantity: `3`
- Payment: `1800 RWF`

## 16. Evidence checklist for final submission

Include the following in the submitted repository or report:

- [ ] GitHub repository link
- [ ] Application source-code screenshots
- [ ] Live Render deployment link
- [ ] Successful Jenkins pipeline screenshot
- [ ] Jenkins console log showing test and Docker stages
- [ ] `npm test` result
- [ ] Docker build success
- [ ] `docker ps` or Docker Desktop container screenshot
- [ ] Live application login screen
- [ ] Customer, service, order, payment, and expense screenshots
- [ ] `/health` response screenshot
- [ ] `/metrics` response screenshot
- [ ] Prometheus target screenshot, if available
- [ ] Kubernetes pod and service screenshots, if available
- [ ] Screenshot showing a code change deployed through Jenkins
- [ ] This README

## 17. Security and operational notes

- Keep `SESSION_SECRET`, Render credentials, and Jenkins credentials outside Git.
- Use the Jenkins credential ID `render-deploy-hook`; never paste the hook URL into commits or screenshots.
- Use HTTPS on the live deployment.
- Protect Docker, Jenkins, Kubernetes, Render, and GitHub accounts with strong passwords and, where possible, multi-factor authentication.
- SQLite is suitable for this individual project and a single application replica.
- For a production multi-instance deployment, replace SQLite with a shared database and add external persistent storage.
- The application should not be exposed to public production use until additional hardening, backup, logging, and monitoring requirements are implemented.

## 18. Troubleshooting

| Problem | Check |
|---|---|
| `npm ci` fails | Confirm Node.js 22 and the committed `package-lock.json` |
| Authentication returns `503` | Set `SESSION_SECRET` to at least 32 characters |
| Docker container exits | Read logs with `docker logs laundry-app` |
| Render database data disappears | Mount persistent storage at `/app/data` |
| Jenkins cannot use Docker | Verify Docker access and permissions for the Jenkins agent |
| Jenkins cannot deploy | Confirm the `render-deploy-hook` credential and hook URL |
| Kubernetes pod remains unhealthy | Run `kubectl logs <pod>` and `kubectl describe pod <pod>` |
| `/health` is unreachable | Confirm the service port and container port are `3000` |

## 19. Project status

This is a complete educational DevOps implementation for the FreshFold application. It demonstrates planning, Git source control, automated tests, Docker builds, Jenkins automation, live deployment, health monitoring, metrics, and optional Kubernetes deployment.
