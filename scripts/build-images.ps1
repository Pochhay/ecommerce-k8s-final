<#
.SYNOPSIS
    Build all 8 E-Commerce microservice Docker images (using node:alpine latest).
.DESCRIPTION
    Default mode: Builds directly inside Minikube's Docker daemon so Kubernetes
    uses the images immediately with imagePullPolicy: IfNotPresent (no Docker Hub required).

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

if (-not $Push) {
    Write-Host "==> Pointing Docker CLI to Minikube's internal Docker daemon..." -ForegroundColor Cyan
    & minikube -p minikube docker-env --shell powershell | Invoke-Expression
}

foreach ($svc in $Services) {
    $tag = if ($Registry) { "$Registry/$($svc.Image):latest" } else { "$($svc.Image):latest" }
    $ctx = Join-Path $RootDir "services\$($svc.Dir)"
    Write-Host "`n==> Building $tag from $ctx ..." -ForegroundColor Green
    docker build --pull -t $tag $ctx
    if ($LASTEXITCODE -ne 0) { throw "Docker build failed for $tag" }

    if ($Push) {
        if (-not $Registry) { throw "-Registry <dockerhub-username> is required when using -Push" }
        Write-Host "==> Pushing $tag to Docker Hub..." -ForegroundColor Yellow
        docker push $tag
        if ($LASTEXITCODE -ne 0) { throw "Docker push failed for $tag" }
    }
}

Write-Host "`nAll 8 microservice images built successfully!" -ForegroundColor Cyan
docker images | Select-String "ecommerce-"
