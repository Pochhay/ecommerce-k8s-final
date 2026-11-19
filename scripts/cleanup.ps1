<#
.SYNOPSIS
    Remove all E-Commerce Kubernetes resources from the active cluster.
#>
$RootDir = Split-Path -Parent $PSScriptRoot
$K8sDir  = Join-Path $RootDir "k8s"

kubectl delete -f (Join-Path $K8sDir "ingress.yaml") --ignore-not-found
kubectl delete -f (Join-Path $K8sDir "services") --ignore-not-found
kubectl delete -f (Join-Path $K8sDir "deployments") --ignore-not-found
kubectl delete -f (Join-Path $K8sDir "02-storage.yaml") --ignore-not-found
kubectl delete -f (Join-Path $K8sDir "01-configmap.yaml") --ignore-not-found
if (Test-Path (Join-Path $K8sDir "00-secret.yaml")) {
    kubectl delete -f (Join-Path $K8sDir "00-secret.yaml") --ignore-not-found
}
Write-Host "All E-Commerce Kubernetes resources deleted." -ForegroundColor Yellow
