# American University of Phnom Penh

## Cloud-Native E-Commerce Microservices Platform on Kubernetes

**Course:** CLD 376 – Cloud Native Development  
**Instructor:** Prof. Chandan Mukherjee  
**Term:** Fall 2026  
**Team Members:** `[Add Member Names Here]`

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Objective](#2-objective)
3. [Architecture Diagram](#3-architecture-diagram)
4. [Technologies / Tools](#4-technologies--tools)
5. [Microservice Details](#5-microservice-details)
6. [POD and Container Details](#6-pod-and-container-details)
7. [Kubernetes YAML Files (Deployments & Services)](#7-kubernetes-yaml-files)
8. [Fanout Mechanism](#8-fanout-mechanism)
9. [Volume Implementation](#9-volume-implementation)
10. [Postman API Calls & Verification Results](#10-postman-api-calls--verification-results)
11. [GitHub Link](#11-github-link)
12. [Individual Contribution & Conclusions](#12-individual-contribution-challenges--conclusions)

---

## 1. Introduction

This project deploys a production-style, cloud-native **E-Commerce Microservices Platform** onto a **Kubernetes (Minikube)** cluster exclusively via declarative YAML manifests. The platform consists of **8 containerized Node.js microservices** (`gateway-service`, `auth-service`, `order-service`, `product-service`, `inventory-service`, `cart-service`, `review-service`, and `notification-service`) backed by **MongoDB Atlas** (cloud database — zero database containers inside Kubernetes).

External HTTP requests enter through an **NGINX Ingress Controller** configured for **Simple Fanout DNS** on `aupp.com`, forwarding all API traffic exclusively to the **API Gateway** while fanning out observability log routes (`/logs`, `/pod-logs`) to a sidecar **Nginx Log Viewer** container reading shared **Kubernetes Volumes** (`emptyDir` + `PersistentVolumeClaim`).

---

## 2. Objective

- Deploy all 8 e-commerce microservices to Kubernetes using **declarative YAML configuration files only**.
- Enforce strict **API Gateway isolation**: every client API request must pass through `gateway-service` for centralized JWT authentication and RBAC; all 7 backend microservices are internal-only `ClusterIP` Services.
- Use a **cloud-hosted database (MongoDB Atlas)** configured via Kubernetes `Secret` without running any database container.
- Implement **Simple Fanout DNS** (`host: aupp.com`) with `ingressClassName: nginx` routing multiple URL prefixes to multiple Kubernetes Services.
- Implement **Kubernetes Shared Volumes** demonstrating both:
  - **Same-Pod Multi-Container communication** using `emptyDir: {}` (`gateway-container` ↔ `nginx-log-viewer`), and
  - **Cross-Pod shared log storage** using `PersistentVolume` + `PersistentVolumeClaim` (`ReadWriteMany`).
- Containerize all workloads on the **latest Alpine base images** (`node:alpine`, `nginx:alpine`) and latest npm libraries.

---

## 3. Architecture Diagram

```mermaid
flowchart TB
    Client["Client / Browser / Postman\nhttp://aupp.com"] --> Ingress["NGINX Ingress Controller\n(ecommerce-ingress | host: aupp.com)"]

    Ingress -- "/, /health, /api/*" --> GwSvc["Service: gateway-service\nNodePort 8000:30080"]
    Ingress -- "/logs, /pod-logs" --> LogSvc["Service: log-viewer-service\nClusterIP :80"]

    subgraph GwPod["Deployment: gateway-deployment (replicas: 2)"]
        direction LR
        GwC["Container 1: gateway-container\n(node:alpine :8000)\nJWT Auth + RBAC + Proxy"]
        ED[("Volume: shared-dir\n(emptyDir)")]
        NgC["Container 2: nginx-log-viewer\n(nginx:alpine :80)\nServes /pod-logs & /logs"]
        GwC -- "writes pod.log & index.html" --> ED
        ED -- "read-only mount" --> NgC
    end

    GwSvc --> GwC
    LogSvc --> NgC

    PVC[("PersistentVolumeClaim\necommerce-logs-pvc (1Gi RWX)\nMounted at /var/log/cluster")]
    GwC -- "writes access.log" --> PVC
    PVC -- "read-only at /usr/share/nginx/html/logs" --> NgC

    subgraph InternalCluster["Internal ClusterIP Microservices (No Direct External Access)"]
        Auth["auth-service :8001\n(1 Pod)"]
        Order["order-service :8002\n(1 Pod)"]
        Prod["product-service :8003\n(2 Pods — K8s LB)"]
        Inv["inventory-service :8004\n(1 Pod)"]
        Cart["cart-service :8005\n(1 Pod)"]
        Rev["review-service :8007\n(1 Pod)"]
        Notif["notification-service :8008\n(1 Pod)"]
    end

    GwC --> Auth & Order & Prod & Inv & Cart & Rev & Notif
    Auth & Order & Prod & Inv & Cart & Rev & Notif -- "writes services.log" --> PVC
    Auth & Order & Prod & Inv & Cart & Rev & Notif --> Atlas[("Cloud Database\nMongoDB Atlas\n7 Logical Databases")]
```

---

## 4. Technologies / Tools

| Category | Technology / Version | Purpose |
|----------|---------------------|---------|
| Container Orchestration | Kubernetes (Minikube v1.39+, `kubectl` v1.36+) | Pod scheduling, Deployments, Services, Ingress, Volumes |
| Ingress Controller | NGINX Ingress Controller (`minikube addons enable ingress`) | Simple Fanout DNS routing for `aupp.com` |
| Containerization | Docker Engine + `node:alpine` (latest) + `nginx:alpine` (latest) | Minimal, secure latest-version microservice & sidecar images |
| Backend Framework | Node.js + Express `^5.3.0` + `http-proxy-middleware ^4.2.2` | RESTful microservices & API Gateway reverse proxy |
| Authentication & Security | `jsonwebtoken ^9.0.3` + `bcryptjs ^3.0.3` | Centralized JWT verification, RBAC, password hashing |
| Cloud Database & ODM | MongoDB Atlas + Mongoose `^9.12.2` | Managed cloud NoSQL database (7 isolated databases) |
| Configuration & Secrets | Kubernetes `ConfigMap` & `Secret` (`dotenv ^18.0.10`) | Externalized internal DNS URLs & Atlas credentials |
| API Testing & Observability | Postman v2.1 + Minikube Dashboard + Shared Log Portal | Automated end-to-end validation & cluster inspection |

---

## 5. Microservice Details

### 5.1 Name, Running Port, and Service Isolation

| Microservice | Container Port | Replicas | K8s Service Name | Service Type | MongoDB Atlas DB |
|-------------|----------------|----------|------------------|--------------|------------------|
| API Gateway + Log Viewer | `8000` / `80` | 2 | `gateway-service` / `log-viewer-service` | `NodePort` (30080) / `ClusterIP` | N/A |
| Auth Service | `8001` | 1 | `auth-service` | `ClusterIP` (Internal Only) | `userdb` |
| Order Service | `8002` | 1 | `order-service` | `ClusterIP` (Internal Only) | `orderdb` |
| Product Service | `8003` | 2 | `product-service` | `ClusterIP` (Internal Only) | `productdb` |
| Inventory Service | `8004` | 1 | `inventory-service` | `ClusterIP` (Internal Only) | `inventorydb` |
| Cart Service | `8005` | 1 | `cart-service` | `ClusterIP` (Internal Only) | `cartdb` |
| Review Service | `8007` | 1 | `review-service` | `ClusterIP` (Internal Only) | `reviewdb` |
| Notification Service | `8008` | 1 | `notification-service` | `ClusterIP` (Internal Only) | `notificationdb` |

### 5.2 API Details for Each Microservice (All Routed via `http://aupp.com`)

| Service | Method | Endpoint (via API Gateway) | Auth / Role | Description |
|---------|--------|---------------------------|-------------|-------------|
| **Gateway / Fanout** | `GET` | `/` | Public | Gateway discovery metadata & pod identity |
| **Gateway / Fanout** | `GET` | `/health` | Public | Gateway health & internal ClusterIP routing table |
| **Log Viewer (Fanout)** | `GET` | `/logs/`, `/logs/access.log`, `/logs/services.log` | Public | Shared PVC cluster logs served by `nginx-log-viewer` |
| **Log Viewer (Fanout)** | `GET` | `/pod-logs/`, `/pod-logs/pod.log` | Public | Same-pod `emptyDir` shared logs served by `nginx-log-viewer` |
| **Auth Service** | `POST` | `/api/auth/register` | Public | Register `Admin` or `Customer` with bcrypt hashing |
| **Auth Service** | `POST` | `/api/auth/login` | Public | Authenticate user & issue signed JWT |
| **Product Service** | `GET` | `/api/products`, `/api/products/health` | Public | List products / verify 2-Pod load balancing (`X-Served-By`) |
| **Product Service** | `POST` | `/api/products` | JWT (`Admin`) | Create new catalog product |
| **Inventory Service** | `POST` | `/api/inventory` | JWT (`Admin`) | Initialize stock record for a product |
| **Inventory Service** | `GET` | `/api/inventory/:productId` | Public | Check current stock & low-stock alert status |
| **Inventory Service** | `POST` | `/api/inventory/:productId/deduct` | JWT | Deduct stock quantity on checkout |
| **Cart Service** | `GET` / `POST` / `PUT` / `DELETE` | `/api/cart`, `/api/cart/items`, `/api/cart/items/:productId` | JWT | View cart, add/update/remove items, clear cart |
| **Order Service** | `POST` / `GET` | `/api/orders` | JWT | Place new order / view customer orders |
| **Review Service** | `POST` / `GET` / `PUT` / `DELETE` | `/api/reviews`, `/api/reviews/product/:productId`, `/api/reviews/:id` | Public (GET) / JWT | Create/manage product reviews & average ratings |
| **Notification Service** | `POST` / `GET` / `PUT` / `DELETE` | `/api/notifications`, `/api/notifications/:id/read` | JWT | Dispatch order confirmation email logs & mark read |

---

## 6. POD and Container Details

The cluster runs **10 Pods** and **12 Containers** across **8 Deployments**:

| Deployment | Pod Count | Containers per Pod | Base Image | Mounted Volumes | Probes |
|-----------|-----------|-------------------|------------|-----------------|--------|
| `gateway-deployment` | 2 | 2 (`gateway-container`, `nginx-log-viewer`) | `node:alpine`, `nginx:alpine` | `shared-dir` (`emptyDir`), `cluster-logs` (PVC) | HTTP `/health` (8000), TCP (80) |
| `product-deployment` | 2 | 1 (`product-container`) | `node:alpine` | `cluster-logs` (PVC) | HTTP `/health` (8003) |
| `auth-deployment` | 1 | 1 (`auth-container`) | `node:alpine` | `cluster-logs` (PVC) | HTTP `/health` (8001) |
| `order-deployment` | 1 | 1 (`order-container`) | `node:alpine` | `cluster-logs` (PVC) | HTTP `/health` (8002) |
| `inventory-deployment` | 1 | 1 (`inventory-container`) | `node:alpine` | `cluster-logs` (PVC) | HTTP `/health` (8004) |
| `cart-deployment` | 1 | 1 (`cart-container`) | `node:alpine` | `cluster-logs` (PVC) | HTTP `/health` (8005) |
| `review-deployment` | 1 | 1 (`review-container`) | `node:alpine` | `cluster-logs` (PVC) | HTTP `/health` (8007) |
| `notification-deployment` | 1 | 1 (`notification-container`) | `node:alpine` | `cluster-logs` (PVC) | HTTP `/health` (8008) |

---

## 7. Kubernetes YAML Files

### 7.1 Deployment YAML File

All 8 Deployment manifests live in `k8s/deployments/`. Representative multi-container Gateway Deployment (`k8s/deployments/gateway-deployment.yaml`):
- Runs `replicas: 2` with Pod-name injection via Kubernetes Downward API (`metadata.name` → `INSTANCE_ID`).
- Co-locates `gateway-container` (`ecommerce-gateway:latest`) and `nginx-log-viewer` (`nginx:alpine`) sharing both `shared-dir` (`emptyDir`) and `cluster-logs` (`ecommerce-logs-pvc`).
- Representative backend Deployment (`k8s/deployments/product-deployment.yaml`) runs `replicas: 2` with MongoDB Atlas credentials injected from `ecommerce-secrets` and `DB_NAME=productdb`.

*(Paste screenshots/snippets of `k8s/deployments/gateway-deployment.yaml` and `k8s/deployments/product-deployment.yaml` into the final Word submission.)*

### 7.2 Service YAML File

All 9 Service manifests live in `k8s/services/`:
- `gateway-service.yaml`: `type: NodePort` (`port: 8000`, `targetPort: 8000`, `nodePort: 30080`) — sole API entry backing Ingress and `minikube service`.
- `log-viewer-service.yaml`: `type: ClusterIP` (`port: 80`, `targetPort: 80`) — exposes `nginx-log-viewer` sidecar to Ingress Fanout.
- `auth-service.yaml`, `order-service.yaml`, `product-service.yaml`, `inventory-service.yaml`, `cart-service.yaml`, `review-service.yaml`, `notification-service.yaml`: **`type: ClusterIP` only** — guaranteeing zero direct external access to individual microservices.

---

## 8. Fanout Mechanism

Implemented in `k8s/ingress.yaml` using `apiVersion: networking.k8s.io/v1`, `kind: Ingress`, `ingressClassName: nginx`, and `host: aupp.com` (mapped in the OS `hosts` file as `127.0.0.1 aupp.com` with `minikube tunnel` active):

| URL on `aupp.com` | `pathType` | Target K8s Service | Port | Purpose |
|-------------------|------------|--------------------|------|---------|
| `http://aupp.com/api/*` | `Prefix` | `gateway-service` | `8000` | Centralized API Gateway routing to all 7 internal microservices |
| `http://aupp.com/health` | `Prefix` | `gateway-service` | `8000` | API Gateway health & routing table inspection |
| `http://aupp.com/logs/*` | `Prefix` | `log-viewer-service` | `80` | Live cluster-wide shared PVC logs (`access.log`, `services.log`) |
| `http://aupp.com/pod-logs/*` | `Prefix` | `log-viewer-service` | `80` | Live same-Pod `emptyDir` shared logs (`pod.log`, `index.html`) |
| `http://aupp.com/` | `Prefix` | `gateway-service` | `8000` | Gateway root discovery JSON |

---

## 9. Volume Implementation

Two complementary Kubernetes Volume mechanisms are implemented and verifiable both over HTTP (`http://aupp.com/pod-logs/` & `http://aupp.com/logs/`) and via `kubectl exec`:

1. **Same-Pod Multi-Container Shared Volume (`emptyDir: {}` — Class Lab 12.1 Pattern):**
   - Defined in `k8s/deployments/gateway-deployment.yaml` as volume `shared-dir`.
   - `gateway-container` mounts `shared-dir` at `/shared-dir` (read-write) and appends every handled API request to `/shared-dir/pod.log` and `/shared-dir/index.html`.
   - `nginx-log-viewer` mounts the exact same `shared-dir` at `/usr/share/nginx/html/pod-logs` (`readOnly: true`) and serves it via Nginx.
   - Verified via:
     ```bash
     kubectl exec <gateway-pod> -c gateway-container -- cat /shared-dir/pod.log
     kubectl exec <gateway-pod> -c nginx-log-viewer -- cat /usr/share/nginx/html/pod-logs/pod.log
     ```

2. **Cross-Pod Persistent Shared Volume (`PersistentVolume` + `PersistentVolumeClaim`):**
   - Defined in `k8s/02-storage.yaml` (`ecommerce-logs-pv` + `ecommerce-logs-pvc`, `1Gi`, `ReadWriteMany`).
   - Mounted at `/var/log/cluster` across **all 8 microservice Deployments** so every microservice writes startup and HTTP logs into `/var/log/cluster/services.log`, and the Gateway writes `/var/log/cluster/access.log` and `index.html`.
   - Mounted read-only at `/usr/share/nginx/html/logs` in `nginx-log-viewer` so all logs persist across Pod restarts and are viewable live at `http://aupp.com/logs/`.

---

## 10. Postman API Calls & Verification Results

Import `ecommerce_k8s_postman_collection.json` and `ecommerce_k8s_postman_environment.json` into Postman and run the Collection Runner against `http://aupp.com`.

### Required Screenshots Checklist for Final Submission
- [ ] `kubectl get deployments,pods,svc,ing,pv,pvc` terminal output showing `10/10` Running Pods & Bound PVC
- [ ] Minikube Dashboard (`Workloads`, `Services`, `Ingresses`)
- [ ] `GET http://aupp.com/` and `GET http://aupp.com/health`
- [ ] `GET http://aupp.com/api/products/health` showing `X-Served-By` across 2 Product Pods
- [ ] `GET http://aupp.com/logs/` and `GET http://aupp.com/pod-logs/` showing live Nginx shared-volume logs
- [ ] `kubectl exec` proof comparing `gateway-container` and `nginx-log-viewer` reading the same shared file
- [ ] Auth (`POST /api/auth/register`, `POST /api/auth/login`), Product (`POST`, `GET`), Inventory (`POST`, `GET`, `POST /deduct`), Cart (`POST`, `GET`, `PUT`), Order (`POST`, `GET`), Review (`POST`, `GET`), Notification (`POST`, `GET`, `PUT /read`)
- [ ] Security/RBAC tests: `401 Unauthorized` (no token), `403 Forbidden` (customer creating product), `400 Bad Request` (invalid JWT)

---

## 11. GitHub Link

`https://github.com/<your-username>/<your-k8s-final-repo>` *(Update after pushing `ecommerce-k8s-final/` to its dedicated GitHub repository.)*

---

## 12. Individual Contribution, Challenges & Conclusions

### Individual Contribution
| Team Member | Responsibilities |
|-------------|-----------------|
| `[Member 1]` | Kubernetes YAML architecture (Deployments, Services, ConfigMap, Secret), API Gateway & Auth integration |
| `[Member 2]` | NGINX Simple Fanout Ingress (`aupp.com`), Shared Volumes (`emptyDir` + PV/PVC), Log Viewer sidecar |
| `[Member 3]` | Microservices containerization (`node:alpine`), MongoDB Atlas connectivity, Postman E2E suite & Documentation |

### Challenges & Resolutions
1. **Enforcing API Gateway Isolation Alongside Simple Fanout Ingress:** Routing `/api/auth`, `/api/products`, etc. directly from Ingress to individual microservices would bypass centralized JWT authentication. We solved this by routing all `/api`, `/health`, and `/` paths strictly to `gateway-service` while keeping all 7 backend Services `ClusterIP`-only, and fanning out `/logs` and `/pod-logs` to `log-viewer-service`.
2. **MongoDB Atlas Query-String Handling:** Atlas URIs often include `?retryWrites=true&w=majority`, which breaks naive string concatenation (`${BASE}/userdb`). We implemented `buildMongoUri()` in `k8sHelper.js` to inject each microservice's database name cleanly before the query string.
3. **Minikube Windows Docker Driver Networking:** Ingress requires `minikube tunnel` running with Administrator privileges on Windows alongside the `127.0.0.1 aupp.com` hosts entry so port 80 forwards into the NGINX Ingress Controller.

### Conclusion
The E-Commerce Microservices platform successfully achieves cloud-native deployment on Kubernetes using declarative YAML manifests only, strict API Gateway security, Cloud MongoDB Atlas persistence, NGINX Simple Fanout DNS (`aupp.com`), and dual multi-container/cross-pod shared Kubernetes Volumes.
