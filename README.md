# Cloud-Native E-Commerce Microservices on Kubernetes

**Course:** CLD 376 – Cloud Native Development (Fall 2026)  
**Instructor:** Prof. Chandan Mukherjee  
**Stack:** Kubernetes (Minikube), NGINX Ingress Controller (Simple Fanout DNS `aupp.com`), Docker (`node:alpine` latest, `nginx:alpine` latest), Node.js / Express 5, Mongoose 9, MongoDB Atlas (Cloud DB)

---

## Architecture Overview

- **100% YAML-Only Kubernetes Deployment:** All Deployments, Services, ConfigMap, Secret, PersistentVolume, PersistentVolumeClaim, and Ingress are defined strictly in `k8s/`.
- **Strict API Gateway Pattern:** All 7 backend microservices run behind internal-only `ClusterIP` Services (`auth-service`, `order-service`, `product-service`, `inventory-service`, `cart-service`, `review-service`, `notification-service`). External clients cannot bypass `gateway-service`.
- **Simple Fanout DNS (`aupp.com`):** NGINX Ingress Controller routes a single domain (`http://aupp.com`) across multiple Kubernetes Services:
  - `http://aupp.com/` & `/health` & `/api/*` → `gateway-service:8000` (2 replicas)
  - `http://aupp.com/logs/` & `/pod-logs/` → `log-viewer-service:80` (Nginx sidecar serving shared Kubernetes Volumes)
- **Dual Kubernetes Shared Volumes:**
  1. **Same-Pod Multi-Container `emptyDir` (`shared-dir`)** inside `gateway-deployment`: `gateway-container` writes Pod-local logs to `/shared-dir`; `nginx-log-viewer` sidecar mounts the same volume at `/usr/share/nginx/html/pod-logs` (directly implementing Class Lab 12.1).
  2. **Cross-Pod `PersistentVolume` + `PersistentVolumeClaim` (`ecommerce-logs-pvc`)**: All 8 microservices write unified logs to `/var/log/cluster`; `nginx-log-viewer` serves them live at `http://aupp.com/logs/`, `/logs/access.log`, and `/logs/services.log`.
- **Cloud Database Only (No Container DB):** Every backend microservice connects to **MongoDB Atlas** via `ecommerce-secrets` (`MONGODB_URI_BASE` + per-service `DB_NAME`).

```mermaid
flowchart LR
    Client["Client / Postman / Browser\n(http://aupp.com)"] --> Ingress["NGINX Ingress Controller\nSimple Fanout (host: aupp.com)"]

    Ingress -- "/api, /health, /" --> GwSvc["gateway-service\n(NodePort :8000 / 30080)"]
    Ingress -- "/logs, /pod-logs" --> LogSvc["log-viewer-service\n(ClusterIP :80)"]

    subgraph GwPod["Gateway Pod (replicas: 2 — Multi-Container)"]
        GwCont["gateway-container\n(node:alpine :8000)"]
        NginxSidecar["nginx-log-viewer\n(nginx:alpine :80)"]
        EmptyDir[("emptyDir\nshared-dir")]
        GwCont -- "write" --> EmptyDir
        EmptyDir -- "read-only" --> NginxSidecar
    end

    GwSvc --> GwCont
    LogSvc --> NginxSidecar

    PVC[("PVC: ecommerce-logs-pvc\n(ReadWriteMany)")]
    GwCont -- "write access.log" --> PVC
    PVC -- "read-only" --> NginxSidecar

    GwCont --> AuthSvc["auth-service (ClusterIP :8001)"]
    GwCont --> OrderSvc["order-service (ClusterIP :8002)"]
    GwCont --> ProdSvc["product-service (ClusterIP :8003, 2 Pods)"]
    GwCont --> InvSvc["inventory-service (ClusterIP :8004)"]
    GwCont --> CartSvc["cart-service (ClusterIP :8005)"]
    GwCont --> RevSvc["review-service (ClusterIP :8007)"]
    GwCont --> NotifSvc["notification-service (ClusterIP :8008)"]

    AuthSvc & OrderSvc & ProdSvc & InvSvc & CartSvc & RevSvc & NotifSvc -- "write services.log" --> PVC
    AuthSvc & OrderSvc & ProdSvc & InvSvc & CartSvc & RevSvc & NotifSvc --> Atlas[("MongoDB Atlas\n(Cloud Database)")]
```

---

## Microservice Directory & Ports

| # | Microservice | Port | Replicas | K8s Service Type | Gateway Route | Cloud DB |
|---|-------------|------|----------|------------------|---------------|----------|
| 1 | `gateway-service` + `nginx-log-viewer` | 8000 / 80 | 2 | `NodePort` (30080) + `ClusterIP` (80) | `/`, `/health`, `/logs/`, `/pod-logs/` | — |
| 2 | `auth-service` | 8001 | 1 | `ClusterIP` (Internal) | `/api/auth/*` | `userdb` |
| 3 | `order-service` | 8002 | 1 | `ClusterIP` (Internal) | `/api/orders/*` | `orderdb` |
| 4 | `product-service` | 8003 | 2 | `ClusterIP` (Internal) | `/api/products/*` | `productdb` |
| 5 | `inventory-service` | 8004 | 1 | `ClusterIP` (Internal) | `/api/inventory/*` | `inventorydb` |
| 6 | `cart-service` | 8005 | 1 | `ClusterIP` (Internal) | `/api/cart/*` | `cartdb` |
| 7 | `review-service` | 8007 | 1 | `ClusterIP` (Internal) | `/api/reviews/*` | `reviewdb` |
| 8 | `notification-service` | 8008 | 1 | `ClusterIP` (Internal) | `/api/notifications/*` | `notificationdb` |

---

## Step-by-Step Deployment Guide (Minikube)

### Prerequisites
- Docker Desktop running
- `minikube` and `kubectl` installed
- MongoDB Atlas cluster with Network Access allowing your IP (or `0.0.0.0/0` for demo)

### Step 1: Start Minikube & Enable NGINX Ingress Controller
```powershell
minikube start
minikube addons enable ingress
kubectl get pods -n ingress-nginx
```
Wait until `ingress-nginx-controller-*` shows `1/1 Running`.

### Step 2: Configure Local Fanout DNS (`aupp.com`)
- **Windows:** Open Notepad **as Administrator** → open `C:\Windows\System32\drivers\etc\hosts`
- **macOS / Linux:** `sudo nano /etc/hosts`

Add this line and save:
```text
127.0.0.1 aupp.com
```

### Step 3: Build Latest Docker Images (`node:alpine`)
**Option A — Build locally & load into Minikube (Fastest, works with containerd & docker runtimes, no Docker Hub push needed):**
```powershell
.\scripts\build-images.ps1
```

**Option B — Push to Docker Hub (Class 07.1 workflow):**
```powershell
docker login
.\scripts\build-images.ps1 -Registry <your-dockerhub-username> -Push
```
*(If using Docker Hub, update the `image:` field in `k8s/deployments/*.yaml` to `<your-dockerhub-username>/ecommerce-*:latest`.)*

### Step 4: Configure Cloud MongoDB Atlas Secret
```powershell
Copy-Item k8s\00-secret.yaml.example k8s\00-secret.yaml
```
Edit `k8s/00-secret.yaml` and paste your MongoDB Atlas URI in `MONGODB_URI_BASE`.  
*(Note: `k8s/00-secret.yaml` is gitignored and never pushed to GitHub.)*

### Step 5: Deploy All Kubernetes Resources (YAML Only)
```powershell
.\scripts\deploy.ps1
```
Or run `kubectl apply` manually:
```powershell
kubectl apply -f k8s/00-secret.yaml
kubectl apply -f k8s/01-configmap.yaml
kubectl apply -f k8s/02-storage.yaml
kubectl apply -f k8s/deployments/
kubectl apply -f k8s/services/
kubectl apply -f k8s/ingress.yaml
```

### Step 6: Start Minikube Tunnel & Dashboard
Open a **separate Administrator terminal** and keep it running (required on Windows for Ingress port 80):
```powershell
minikube tunnel
```
Optional — open Kubernetes Dashboard in another terminal:
```powershell
minikube dashboard
```

---

## Verification Commands (For Live Demo & Screenshots)

### 1. Inspect All Cluster Objects
```powershell
kubectl get deployments
kubectl get pods -o wide
kubectl get svc
kubectl get ing
kubectl get pv,pvc
```

### 2. Test Fanout DNS (`aupp.com`)
```powershell
curl.exe http://aupp.com/
curl.exe http://aupp.com/health
curl.exe http://aupp.com/api/products/health
curl.exe http://aupp.com/logs/
curl.exe http://aupp.com/logs/access.log
curl.exe http://aupp.com/logs/services.log
curl.exe http://aupp.com/pod-logs/
```

### 3. Verify Multi-Container Shared Volume (`emptyDir`, Class 12.1 Proof)
```powershell
$GW_POD = (kubectl get pods -l app=gateway-service -o jsonpath="{.items[0].metadata.name}")

# Read from Container 1 (gateway-container)
kubectl exec $GW_POD -c gateway-container -- cat /shared-dir/pod.log

# Read the EXACT same file from Container 2 (nginx-log-viewer)
kubectl exec $GW_POD -c nginx-log-viewer -- cat /usr/share/nginx/html/pod-logs/pod.log
```

### 4. Verify Cross-Pod Shared Volume (PVC)
```powershell
$AUTH_POD = (kubectl get pods -l app=auth-service -o jsonpath="{.items[0].metadata.name}")
kubectl exec $AUTH_POD -- cat /var/log/cluster/services.log
kubectl exec $GW_POD -c nginx-log-viewer -- cat /usr/share/nginx/html/logs/services.log
```

### 5. Run Full Postman Suite
Import both files into Postman:
- `ecommerce_k8s_postman_collection.json`
- `ecommerce_k8s_postman_environment.json`

Select environment **E-Commerce Kubernetes (Minikube Fanout DNS - aupp.com)** and run Folders `0` through `8`.

---

## Cleanup
```powershell
.\scripts\cleanup.ps1
```
