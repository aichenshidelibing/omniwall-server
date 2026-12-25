#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [[ ! -f .env ]]; then
  echo "错误：未找到 .env，请先复制 .env.example 为 .env 并填写配置。" >&2
  exit 1
fi

echo "==> 构建并启动 OmniWall 容器..."
docker compose up -d --build --remove-orphans

echo "==> 清理更新产生的悬空 (<none>) 镜像..."
docker image prune -f

echo "==> 等待服务就绪..."
for i in $(seq 1 60); do
  status="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' omniwall 2>/dev/null || true)"
  if [[ "$status" == "healthy" ]]; then
    echo "==> OmniWall 容器已就绪 (healthy)"
    exit 0
  fi
  if [[ "$status" == "exited" || "$status" == "dead" ]]; then
    echo "错误：容器启动失败，最近日志如下：" >&2
    docker compose logs --tail=80 omniwall >&2
    exit 1
  fi
  sleep 1
done

echo "警告：等待健康检查超时，当前状态：${status:-unknown}"
docker compose ps
docker compose logs --tail=50 omniwall
