#!/usr/bin/env bash
set -euo pipefail

# Usage:
#   Local Minikube build:  ./scripts/build-images.sh
#   Docker Hub push:       ./scripts/build-images.sh <dockerhub-username> --push

REGISTRY="${1:-}"
PUSH="${2:-}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Pulling latest node:alpine base image..."
docker pull node:alpine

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
  docker build -t "${tag}" "${ROOT_DIR}/services/${dir}"
  if [[ "$PUSH" == "--push" ]]; then
    echo "==> Pushing ${tag}..."
    docker push "${tag}"
  else
    echo "==> Loading ${tag} into Minikube..."
    minikube -p minikube image load "${tag}" --overwrite=true
  fi
done

echo "All 8 microservice images built successfully!"
if [[ "$PUSH" != "--push" ]]; then
  minikube -p minikube image ls | grep ecommerce- || true
fi
