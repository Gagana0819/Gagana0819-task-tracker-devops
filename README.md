# Task Tracker API

A Task Tracker built with Java and Spring Boot: a REST API plus a simple web page to create, manage, update, and delete tasks.

[![CI](https://github.com/Gagana0819/Gagana0819-task-tracker-devops/actions/workflows/ci.yml/badge.svg)](https://github.com/Gagana0819/Gagana0819-task-tracker-devops/actions/workflows/ci.yml)

**Live:** https://devops-test-task.duckdns.org/ (web page) · https://devops-test-task.duckdns.org/api/tasks (API)

## Features

- Add tasks with a **priority** (Low / Medium / High), an optional **due date** and optional **notes**
- Tasks past their due date are marked **overdue**; tasks due today are marked **today**
- **Filter** (All / Active / Done), **search** titles and notes, **sort** by newest, oldest, due date, priority or title
- **Edit** a task in place (Edit button or double-click the title), tick it done, delete it
- **Clear completed** removes all finished tasks at once
- Plain HTML, CSS and JavaScript served by Spring Boot (`src/main/resources/static`), no build step

## Architecture

```mermaid
flowchart LR
  dev["Laptop (WSL, Git)"] -->|"pull request"| gh["GitHub repo"]
  gh --> ci["GitHub Actions: Build & test, Docker image"]
  ci -->|"push image"| ghcr[("GHCR image registry")]
  ci -->|"Deploy job (SSH)"| app
  visitor["Visitor"] -->|"HTTPS"| nginx
  subgraph aws["AWS EC2 server (Terraform + Ansible)"]
    nginx["Nginx + Let's Encrypt"] --> app["Spring Boot app"]
    app --> db[("PostgreSQL 17")]
    prom["Prometheus + alerts"] -->|"reads metrics"| app
    graf["Grafana"] --> prom
  end
  ghcr -->|"docker compose pull"| app
  ghcr -.->|"same image"| kind["kind cluster on the laptop (Kubernetes practice)"]
```

How a change goes live:

1. Work on a feature branch and open a pull request.
2. GitHub Actions builds the app, runs the tests, builds the Docker image and smoke-tests it.
3. After the merge to `main`, the image is pushed to GHCR (tags `sha-<commit>` and `latest`).
4. The Deploy job logs in to the server over SSH and runs `deploy`: pull the new image, restart the app, wait until it is healthy.
5. A last check calls the live site over HTTPS. Prometheus and Grafana keep watching it after that.

## Tech Stack

- **Java:** 21
- **Framework:** Spring Boot 4.1
- **Build Tool:** Maven
- **Database:** PostgreSQL 17 (Docker Compose); H2 in-memory for tests
- **Hosting:** AWS EC2 (Ubuntu 24.04), Nginx, Let's Encrypt HTTPS
- **Infrastructure as Code:** Terraform (server, firewall, IP), Ansible (server setup)
- **Monitoring:** Prometheus, Grafana (on the server, private)
- **Kubernetes:** kind (local practice cluster), cloud-provider-kind (Ingress)

## Run Locally

Clone the repository and navigate to the project directory.

Run tests:

```bash
./mvnw test
```

Build the project:

```bash
./mvnw package
```

Run the application:

```bash
java -jar target/task-tracker-0.0.1-SNAPSHOT.jar
```

The application will run on the default port `8080`. Open http://localhost:8080 for the web page.

## API Endpoints

| Method | Path | Success Code |
|---|---|---|
| POST | `/api/tasks` | 201 Created |
| GET | `/api/tasks` | 200 OK |
| GET | `/api/tasks/{id}` | 200 OK |
| PUT | `/api/tasks/{id}` | 200 OK |
| DELETE | `/api/tasks/{id}` | 204 No Content |
| DELETE | `/api/tasks/completed` | 204 No Content (deletes all done tasks) |

A task in JSON:

```json
{
  "id": 7,
  "title": "Renew the HTTPS certificate",
  "done": false,
  "notes": "certbot renew --dry-run first",
  "priority": "HIGH",
  "dueDate": "2026-12-24",
  "createdAt": "2026-12-01T05:30:00Z"
}
```

Only `title` is required when you create or update a task (max 200 characters). `notes` can be up to 2000 characters, `priority` is `LOW`, `MEDIUM` (default) or `HIGH`, and `dueDate` is `YYYY-MM-DD`. `PUT` replaces the whole task, so send every field you want to keep.

## Configuration

The application supports environment-based configuration.

**Change server port** (the variable must be on the same line as the command, or `export`ed first):

```bash
SERVER_PORT=9090 java -jar target/task-tracker-0.0.1-SNAPSHOT.jar
```

**Configure database connection:**

```bash
SPRING_DATASOURCE_URL=jdbc:h2:mem:tasktracker
```

These environment variables can be configured before starting the application.

## Run as a Linux service (systemd)

```bash
# One-time: a dedicated user, and the jar installed in /opt
sudo useradd --system --no-create-home --shell /usr/sbin/nologin tasktracker
./mvnw -q package -DskipTests
sudo mkdir -p /opt/task-tracker
sudo cp target/task-tracker-0.0.1-SNAPSHOT.jar /opt/task-tracker/app.jar
sudo chown -R tasktracker:tasktracker /opt/task-tracker

# Install and start the service
sudo cp deploy/task-tracker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now task-tracker

# Check it
systemctl status task-tracker
journalctl -u task-tracker -f
./scripts/smoke-test.sh
```

## Run with Docker Compose

1. Create your environment file (then set your own password in `.env`):

   ```bash
   cp .env.example .env
   ```

2. Build and start the app and PostgreSQL:

   ```bash
   docker compose up -d --build
   docker compose ps   # wait until both show "healthy"
   ```

3. Test it:

   ```bash
   ./scripts/smoke-test.sh
   ```

4. Stop it (your data stays in the `pgdata` volume):

   ```bash
   docker compose down
   ```

## CI/CD

- Every PR builds, tests and smoke-tests the Docker image.
- Every merge to `main` publishes `ghcr.io/gagana0819/gagana0819-task-tracker-devops` with the tags `latest` and `sha-<commit>`.
- After publishing, the **Deploy** job updates the AWS server and smoke-tests the live site over HTTPS.

```bash
docker pull ghcr.io/gagana0819/gagana0819-task-tracker-devops:latest
```

## Deployment (AWS)

How a change reaches the live server:

1. A PR is merged to `main`.
2. CI tests the code, builds the image and pushes it to GHCR.
3. The **Deploy** job logs in over SSH with a deploy key that can only run `deploy.sh`.
4. `deploy.sh` pulls the new image, restarts the app and waits until it is healthy.
5. CI checks `/actuator/health` over HTTPS.

Files on the server (Ansible creates them; copies are kept in this repo):

| What | On the server | In this repo |
|---|---|---|
| App + PostgreSQL | `/opt/task-tracker/compose.yaml` | `deploy/aws/compose.yaml` |
| Deploy script | `/opt/task-tracker/deploy.sh` | `deploy/aws/deploy.sh` |
| Nginx + HTTPS | `/etc/nginx/sites-available/task-tracker` | `deploy/aws/nginx-task-tracker.conf` |
| Prometheus + alert rules | `/opt/task-tracker/prometheus/` | `deploy/aws/prometheus/` |
| Grafana + dashboard | `/opt/task-tracker/grafana/` | `deploy/aws/grafana/` |
| Secrets | `/opt/task-tracker/.env` (mode 600) | not committed (see `.env.example`) |

Security: SSH keys only (no passwords), fail2ban, ufw (ports 22/80/443), app bound to `127.0.0.1:8080` behind Nginx, Let's Encrypt certificate renewed automatically.

GitHub secrets used by the Deploy job: `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`.

Redeploy by hand: **Actions → CI → Run workflow** on `main`.

## Infrastructure as Code

The AWS server is built and set up by code, not by hand:

| Folder | Tool | What it does |
|---|---|---|
| `infra/terraform` | Terraform | Creates the server (EC2 t3.small, Ubuntu 24.04, encrypted disk), its firewall, its SSH key and the permanent IP |
| `infra/ansible` | Ansible | Sets the server up: updates, swap, ufw, fail2ban, Docker, Nginx, the app files and the deploy key |

Rebuild the server from scratch:

```bash
# 1. Build the server (needs AWS access: aws login)
cd infra/terraform
terraform init
terraform apply

# 2. Set it up (inventory.ini points at the permanent IP)
cd ../ansible
ansible-playbook playbook.yml

# 3. One manual step: the HTTPS certificate
ssh -t ubuntu@54.79.45.185 sudo certbot --nginx --redirect -d devops-test-task.duckdns.org
```

Notes:

- The permanent IP (`54.79.45.185`) was made by hand in Step 6. Terraform adopted it with an `import` block, and `prevent_destroy` stops it from ever being deleted.
- Terraform's state file (`terraform.tfstate`) stays on the machine that ran Terraform and is never committed. Without it, Terraform forgets what it built.
- The database password is generated on the server by Ansible and never leaves it.
- Ansible is safe to run again and again: a second run reports `changed=0`.

Back up and restore the database:

```bash
# Backup (saved on your computer)
ssh ubuntu@54.79.45.185 'cd /opt/task-tracker && docker compose exec -T db pg_dump -U tasks -d tasks --data-only' > tasks-backup.sql

# Restore (on a fresh server, after the app has started once and created the table)
ssh ubuntu@54.79.45.185 'cd /opt/task-tracker && docker compose exec -T db psql -U tasks -d tasks -v ON_ERROR_STOP=1' < tasks-backup.sql
```

## Monitoring

Prometheus and Grafana run on the server next to the app (same `compose.yaml`). They listen on `127.0.0.1` only, so they are **not** on the internet. Open them through an SSH tunnel:

```bash
ssh -N -L 9090:localhost:9090 -L 3000:localhost:3000 ubuntu@54.79.45.185
```

Then open http://localhost:9090 (Prometheus) and http://localhost:3000 (Grafana).

| Part | What it does |
|---|---|
| App metrics | `/actuator/prometheus` (Micrometer). Nginx blocks it from the internet; only `/actuator/health` is public |
| Prometheus | Reads the metrics every 15 s, keeps them for 15 days and checks the alert rules |
| Grafana | **Task Tracker** dashboard: app up, visits per second, 5xx errors, response time, Java memory |
| Alerts | `TaskTrackerDown` (app unreachable for 1 min) and `TaskTrackerServerErrors` (5xx errors for 5 min), shown on the Prometheus **Alerts** page |

Grafana's data source and dashboard are loaded from files in `deploy/aws/grafana`, so a rebuilt server gets the same dashboard. The Grafana admin password is set at the first login and kept in the `grafanadata` volume.

Read the logs on the server:

```bash
cd /opt/task-tracker
docker compose logs --tail 50 app           # the app's last 50 lines
docker compose logs -f app                  # follow live (Ctrl+C to stop)
sudo tail -n 20 /var/log/nginx/access.log   # every visit to the site
sudo tail -n 20 /var/log/nginx/error.log    # Nginx problems
journalctl -u ssh --since today             # SSH logins
```

## Kubernetes (local, with kind)

The `k8s/` folder runs the same app and database in a local Kubernetes cluster made with [kind](https://kind.sigs.k8s.io/) (Kubernetes inside Docker). This is for practice on a laptop; the live site still runs on the AWS server.

| File | What it creates |
|---|---|
| `k8s/namespace.yaml` | The `task-tracker` namespace (a "room" for everything below) |
| `k8s/postgres.yaml` | PostgreSQL: a 1 GiB disk (PVC), a Deployment and the `db` Service |
| `k8s/config.yaml` | ConfigMap `app-config` with the app's normal settings (the database address) |
| `k8s/app.yaml` | The app: 2 replicas of the GHCR image, health probes, CPU/memory settings, safe rolling updates, and the `app` Service |
| `k8s/ingress.yaml` | Ingress: sends web visitors to the `app` Service |

The database password is **not** in Git. It lives in a Secret made with `kubectl`.

```bash
# 1. Create the cluster (Docker Desktop must be running)
kind create cluster --name task-tracker

# 2. The namespace and the password Secret
kubectl apply -f k8s/namespace.yaml
kubectl create secret generic postgres-credentials -n task-tracker \
  --from-literal=POSTGRES_DB=tasks --from-literal=POSTGRES_USER=tasks \
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 16)"

# 3. Everything else
kubectl apply -f k8s/
kubectl get pods -n task-tracker

# 4. Open it: a quick tunnel...
kubectl port-forward -n task-tracker svc/app 8081:8080   # then http://localhost:8081/api/tasks

# ...or through the Ingress (run the helper in a second terminal first)
sudo cloud-provider-kind
curl http://$(kubectl get ingress app -n task-tracker -o jsonpath='{.status.loadBalancer.ingress[0].ip}')/api/tasks
```

Useful commands:

```bash
kubectl rollout restart deployment/app -n task-tracker   # rolling update, no downtime
kubectl rollout history deployment/app -n task-tracker   # list versions
kubectl rollout undo deployment/app -n task-tracker      # go back one version
kubectl logs -n task-tracker deploy/app --tail=20        # the app's logs
kind delete cluster --name task-tracker                  # remove the whole cluster
```

## Shut down and rebuild (cost control)

The server costs money while it runs (EC2 t3.small, 20 GB disk and a public IP). A monthly AWS budget alert warns by email before the bill grows. To stop all costs:

```bash
# 1. Back up the database (see "Back up and restore the database" above)
ssh ubuntu@54.79.45.185 'cd /opt/task-tracker && docker compose exec -T db pg_dump -U tasks -d tasks --data-only' > tasks-backup.sql

# 2. Allow the permanent IP to be deleted: in infra/terraform/main.tf set
#    prevent_destroy = false   (an unused IP still costs money)

# 3. Delete everything Terraform built (type "yes" when asked)
cd infra/terraform
terraform destroy
```

After that:

- In the AWS console (Sydney region), check that there are no instances, volumes or Elastic IPs left.
- The live site is offline, and the Deploy job on `main` fails until a server exists again.

To rebuild later: remove the old `import` block from `main.tf` (that IP is gone), run `terraform apply` and use the new IP from `terraform output` in `infra/ansible/inventory.ini`, the Deploy job in `.github/workflows/ci.yml`, the DuckDNS record and the `DEPLOY_KNOWN_HOSTS` secret. Then follow "Infrastructure as Code" above and restore the backup.

## Roadmap

- [x] Step 0 – Workstation setup (WSL, Java, Docker, SSH)
- [x] Step 1 – Build the app
- [x] Step 2 – Git & GitHub workflow
- [x] Step 3 – Linux & shell basics
- [x] Step 4 – Docker & Docker Compose
- [x] Step 5 – CI with GitHub Actions
- [x] Step 6 – Cloud server & CD
- [x] Step 7 – Infrastructure as Code (Terraform, Ansible)
- [x] Step 8 – Monitoring & logging (Prometheus, Grafana)
- [x] Step 9 – Kubernetes basics
- [x] Step 10 – Wrap-up

---

**Project:** Task Tracker API · **Status:** In Development
