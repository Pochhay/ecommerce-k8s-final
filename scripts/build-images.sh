#!/usr/bin/env bash
set -euo pipefail

# Usage:
#   Local Minikube build:  ./scripts/build-images.sh
#   Docker Hub push:       ./scripts/build-images.sh <dockerhub-username> --push

REGISTRY="${1:-}"
PUSH="${2:-}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "$PUSH" != "--push" ]]; then
  echo "==> Pointing Docker CLI to Minikube's internal Docker daemon..."
  eval "$(minikube -p minikube docker-env)"
fi

declare -A SERVICES=(
  ["gateway-service"]="ecommerce-gateway"
  ["auth-service"]="ecommerce-auth"
  ["order-service"]="ecommerce-order"
  ["product-service"]="ecommerce-product"
  ["inventory-service"]="ecommerce-inventory"
  ["cart-service"]="ecommerce-cart"
  ["review-service"]="ecommerce-review"
  ["notification-service"]="ecommerce-notification"
)

for dir in "${!SERVICES[@]}"; do
  img="${SERVICES[$dir]}"
  tag="${img}:latest"
  if [[ -n "$REGISTRY" ]]; then
    tag="${REGISTRY}/${img}:latest"
  fi
  echo "==> Building ${tag}..."
  docker build --pull -t "${tag}" "${ROOT_DIR}/services/${dir}"
  if [[ "$PUSH" == "--push" ]]; then
    echo "==> Pushing ${tag}..."
    docker push "${tag}"
  fi
done

echo "All 8 microservice images built successfully!"
