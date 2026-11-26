<#
.SYNOPSIS
    Build all 8 E-Commerce microservice Docker images (using node:alpine latest).
.DESCRIPTION
    Default mode: Builds all 8 images locally with Docker and loads them into Minikube
    via `minikube image load` (works with both `containerd` and `docker` runtimes,
    and requires no Docker Hub push).

    Docker Hub mode (Class 07.1 workflow):
        .\scripts\build-images.ps1 -Registry <dockerhub-username> -Push
#>
param(
    [string]$Registry = "",
    [switch]$Push
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot

$Services = @(
    @{ Dir = "gateway-service";      Image = "ecommerce-gateway" },
    @{ Dir = "auth-service";         Image = "ecommerce-auth" },
    @{ Dir = "order-service";        Image = "ecommerce-order" },
    @{ Dir = "product-service";      Image = "ecommerce-product" },
    @{ Dir = "inventory-service";    Image = "ecommerce-inventory" },
    @{ Dir = "cart-service";         Image = "ecommerce-cart" },
    @{ Dir = "review-service";       Image = "ecommerce-review" },
    @{ Dir = "notification-service"; Image = "ecommerce-notification" }
)

Write-Host "==> Pulling latest node:alpine base image..." -ForegroundColor Cyan
docker pull node:alpine
if ($LASTEXITCODE -ne 0) { throw "Failed to pull node:alpine (is Docker Desktop running?)" }

foreach ($svc in $Services) {
    $tag = if ($Registry) { "$Registry/$($svc.Image):latest" } else { "$($svc.Image):latest" }
    $ctx = Join-Path $RootDir "services\$($svc.Dir)"
    Write-Host "`n==> Building $tag from $ctx ..." -ForegroundColor Green
    docker build -t $tag $ctx
    if ($LASTEXITCODE -ne 0) { throw "Docker build failed for $tag" }

    if ($Push) {
        if (-not $Registry) { throw "-Registry <dockerhub-username> is required when using -Push" }
        Write-Host "==> Pushing $tag to Docker Hub..." -ForegroundColor Yellow
        docker push $tag
        if ($LASTEXITCODE -ne 0) { throw "Docker push failed for $tag" }
    } else {
        Write-Host "==> Loading $tag into Minikube..." -ForegroundColor Cyan
        minikube -p minikube image load $tag --overwrite=true
        if ($LASTEXITCODE -ne 0) { throw "minikube image load failed for $tag" }
    }
}

Write-Host "`nAll 8 microservice images built successfully!" -ForegroundColor Cyan
if ($Push) {
    docker images | Select-String "ecommerce-"
} else {
    minikube -p minikube image ls | Select-String "ecommerce-"
}
