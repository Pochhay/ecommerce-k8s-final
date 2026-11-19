<#
.SYNOPSIS
    Deploy all E-Commerce Kubernetes YAML manifests to the active cluster.
#>
$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$K8sDir  = Join-Path $RootDir "k8s"
$SecretFile = Join-Path $K8sDir "00-secret.yaml"

if (-not (Test-Path $SecretFile)) {
    Write-Host "ERROR: $SecretFile not found!" -ForegroundColor Red
    Write-Host "Copy k8s\00-secret.yaml.example to k8s\00-secret.yaml and insert your MongoDB Atlas URI first." -ForegroundColor Yellow
    exit 1
}

Write-Host "==> Applying Secret, ConfigMap, and Shared Storage (PV/PVC)..." -ForegroundColor Cyan
kubectl apply -f (Join-Path $K8sDir "00-secret.yaml")
kubectl apply -f (Join-Path $K8sDir "01-configmap.yaml")
kubectl apply -f (Join-Path $K8sDir "02-storage.yaml")

Write-Host "`n==> Applying Deployments (8 Microservices, 10 Pods, 12 Containers)..." -ForegroundColor Cyan
kubectl apply -f (Join-Path $K8sDir "deployments")

Write-Host "`n==> Applying Services (Gateway NodePort + Internal ClusterIPs)..." -ForegroundColor Cyan
kubectl apply -f (Join-Path $K8sDir "services")

Write-Host "`n==> Applying NGINX Simple Fanout Ingress (host: aupp.com)..." -ForegroundColor Cyan
kubectl apply -f (Join-Path $K8sDir "ingress.yaml")

Write-Host "`n==> Waiting for all Deployments to become Ready..." -ForegroundColor Yellow
$deployments = @(
    "gateway-deployment", "auth-deployment", "order-deployment",
    "product-deployment", "inventory-deployment", "cart-deployment",
    "review-deployment", "notification-deployment"
)
foreach ($d in $deployments) {
    kubectl rollout status deployment/$d --timeout=120s
}

Write-Host "`n==> Cluster Resource Summary:" -ForegroundColor Green
kubectl get pv,pvc,deployments,pods,svc,ing
Write-Host "`nNext: Run 'minikube tunnel' in an Admin terminal and verify http://aupp.com/health" -ForegroundColor Cyan
