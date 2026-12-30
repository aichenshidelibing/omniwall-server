#!/usr/bin/env bash
set -Eeuo pipefail

# OmniWall Server 一键安装 / 更新 / 运维管理脚本
# 支持 Docker Compose（推荐）与裸 Node + systemd 两种部署方式

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ENV_FILE="$SCRIPT_DIR/.env"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.yml"
CONTAINER_NAME="omniwall"
DEFAULT_PORT=18080

# Colors
C_RESET='\033[0m'
C_CYAN='\033[1;36m'
C_GREEN='\033[1;32m'
C_YELLOW='\033[1;33m'
C_RED='\033[1;31m'
C_DIM='\033[0;90m'

say()  { printf "${C_CYAN}==> %s${C_RESET}\n" "$*"; }
ok()   { printf "${C_GREEN}✔ %s${C_RESET}\n" "$*"; }
warn() { printf "${C_YELLOW}⚠ %s${C_RESET}\n" "$*"; }
die()  { printf "${C_RED}✖ 错误：%s${C_RESET}\n" "$*" >&2; exit 1; }
info() { printf "  %s\n" "$*"; }

usage() {
  cat <<'EOF'
OmniWall Server 安装与管理脚本

用法：
  ./install.sh                进入交互式管理菜单
  ./install.sh --install      Docker 交互式安装或重新配置（推荐）
  ./install.sh --update       一键拉取代码、重建容器、健康检查并清理 <none> 镜像
  ./install.sh --update --force  自动暂存本地冲突改动并强制同步远程最新代码后重建
  ./install.sh --status       查看容器状态、健康检查与最近日志
  ./install.sh --cleanup      清理 Docker 悬空 (<none>) 镜像与可选构建缓存
  ./install.sh --node         裸 Node.js + systemd 部署（需 root 权限）
  ./install.sh --uninstall    卸载 Docker 或 systemd 部署
  ./install.sh --dry-run      仅检测运行环境，不修改任何文件
  ./install.sh -h, --help     显示本帮助信息
EOF
}

trim() {
  local s="$*"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

gen_random() {
  local len="${1:-40}"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 "$((len * 2))" | tr -dc 'A-Za-z0-9' | head -c "$len"
  else
    tr -dc 'A-Za-z0-9' < /dev/urandom | head -c "$len"
  fi
}

read_env() {
  local key="$1" file="${2:-$ENV_FILE}" line val
  [[ -f "$file" ]] || return 0
  line="$(grep -E "^${key}=" "$file" | tail -n 1 || true)"
  [[ -n "$line" ]] || return 0
  val="${line#*=}"
  if [[ "$val" == \"*\" && ${#val} -ge 2 ]]; then
    val="${val:1:${#val}-2}"
  elif [[ "$val" == \'*\' && ${#val} -ge 2 ]]; then
    val="${val:1:${#val}-2}"
  fi
  printf '%s' "$val"
}

prompt_val() {
  local label="$1" default="${2:-}" val
  if [[ -n "$default" ]]; then
    printf '%s [%s]: ' "$label" "$default" >&2
  else
    printf '%s: ' "$label" >&2
  fi
  read -r val
  val="$(trim "$val")"
  printf '%s' "${val:-$default}"
}

prompt_secret_optional() {
  local label="$1" existing="${2:-}" val
  if [[ -n "$existing" ]]; then
    printf '%s [已配置，直接回车保留，输入 - 清空]: ' "$label" >&2
  else
    printf '%s [可留空]: ' "$label" >&2
  fi
  read -r val
  val="$(trim "$val")"
  if [[ "$val" == "-" ]]; then
    printf ''
  elif [[ -z "$val" ]]; then
    printf '%s' "$existing"
  else
    printf '%s' "$val"
  fi
}

prompt_yn() {
  local label="$1" default="${2:-y}" hint ans
  [[ "$default" == "y" ]] && hint="Y/n" || hint="y/N"
  while true; do
    printf '%s [%s]: ' "$label" "$hint" >&2
    read -r ans
    ans="$(trim "${ans:-$default}")"
    case "${ans,,}" in
      y|yes|是) return 0 ;;
      n|no|否)  return 1 ;;
      *) warn "请输入 y 或 n" ;;
    esac
  done
}

valid_port_binding() {
  local v="$1" port
  if [[ "$v" =~ ^[0-9]+$ ]]; then
    port="$v"
  elif [[ "$v" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}:[0-9]+$ ]]; then
    port="${v##*:}"
  else
    return 1
  fi
  [[ "$port" =~ ^[0-9]+$ ]] && (( port >= 1024 && port <= 65535 ))
}

extract_port() {
  local v="$1"
  if [[ "$v" == *:* ]]; then
    printf '%s' "${v##*:}"
  else
    printf '%s' "$v"
  fi
}

require_docker() {
  command -v docker >/dev/null 2>&1 || die "未检测到 docker，请先安装 Docker：https://docs.docker.com/engine/install/"
  docker compose version >/dev/null 2>&1 || die "未检测到 Docker Compose v2（docker compose）。"
  docker info >/dev/null 2>&1 || die "当前用户无权访问 Docker 守护进程，请使用 sudo 或将用户加入 docker 组。"
}

backup_env() {
  if [[ -f "$ENV_FILE" ]]; then
    local bak="${ENV_FILE}.backup-$(date +%Y%m%d-%H%M%S)"
    cp "$ENV_FILE" "$bak"
    chmod 600 "$bak" || true
    info "已备份原配置：$bak"
  fi
}

ask_password() {
  local existing="${1:-}" p1 p2
  if [[ -n "$existing" ]]; then
    info "检测到已有 ADMIN_PASSWORD（建议保留，更换会导致已加密的后台配置无法解密）。"
    if ! prompt_yn "是否更换管理员密码？" "n"; then
      printf '%s' "$existing"
      return 0
    fi
  fi
  if prompt_yn "是否自动生成 40 位强随机密码？（推荐）" "y"; then
    gen_random 40
    return 0
  fi
  while true; do
    printf '请输入管理员密码（至少 32 位）: ' >&2
    read -r -s p1; printf '\n' >&2
    if (( ${#p1} < 32 )); then
      warn "密码长度不足 32 位（当前 ${#p1} 位），请重新输入。"
      continue
    fi
    printf '请再次输入确认: ' >&2
    read -r -s p2; printf '\n' >&2
    if [[ "$p1" != "$p2" ]]; then
      warn "两次输入不一致，请重试。"
      continue
    fi
    printf '%s' "$p1"
    return 0
  done
}

ask_notification_config() {
  local cur_provider="${1:-}" cur_config="${2:-}" provider cfg=""
  provider="$(prompt_val "通知渠道（none/telegram/lark/dingtalk/webhook/resend/sendgrid）" "${cur_provider:-none}")"
  provider="${provider,,}"
  case "$provider" in
    none|"")
      NOTIFY_PROVIDER=""
      NOTIFY_CONFIG=""
      return 0
      ;;
    telegram)
      local tk cid
      tk="$(prompt_val "Telegram Bot Token" "")"
      cid="$(prompt_val "Telegram Chat ID" "")"
      [[ -n "$tk" && -n "$cid" ]] || die "Telegram 需要 Bot Token 与 Chat ID。"
      cfg="{\"token\":\"${tk//\"/\\\"}\",\"chatId\":\"${cid//\"/\\\"}\"}"
      ;;
    webhook|lark)
      local url
      url="$(prompt_val "${provider} Webhook URL (https://...)" "")"
      [[ "$url" == https://* ]] || die "Webhook URL 必须以 https:// 开头。"
      cfg="{\"url\":\"${url//\"/\\\"}\"}"
      ;;
    dingtalk)
      local url sec
      url="$(prompt_val "钉钉 Webhook URL (https://...)" "")"
      sec="$(prompt_val "钉钉加签 Secret" "")"
      [[ "$url" == https://* ]] || die "Webhook URL 必须以 https:// 开头。"
      cfg="{\"url\":\"${url//\"/\\\"}\",\"secret\":\"${sec//\"/\\\"}\"}"
      ;;
    resend|sendgrid)
      local key from to
      key="$(prompt_val "${provider} API Key" "")"
      from="$(prompt_val "发件人邮箱" "")"
      to="$(prompt_val "收件人邮箱" "")"
      cfg="{\"apiKey\":\"${key//\"/\\\"}\",\"from\":\"${from//\"/\\\"}\",\"to\":\"${to//\"/\\\"}\"}"
      ;;
    *)
      warn "不支持的通知渠道 '$provider'，已自动设为 none。"
      NOTIFY_PROVIDER=""
      NOTIFY_CONFIG=""
      return 0
      ;;
  esac
  NOTIFY_PROVIDER="$provider"
  NOTIFY_CONFIG="$cfg"
}

write_env_clean() {
  local target="$1"
  local tmp="${target}.tmp"
  umask 077
  cat > "$tmp" <<EOF
# Generated by OmniWall install.sh ($(date '+%Y-%m-%d %H:%M:%S'))
NODE_ENV=production
HOST=0.0.0.0
PORT=${APP_PORT}
HTTPS=${APP_HTTPS}
TLS_KEY_FILE=${TLS_KEY_FILE}
TLS_CERT_FILE=${TLS_CERT_FILE}
DATABASE_PATH=${DATABASE_PATH}
OMNIWALL_PORT_BINDING=${OMNIWALL_PORT_BINDING}
TRUST_PROXY=${TRUST_PROXY}
PUBLIC_BASE_URL=${PUBLIC_BASE_URL}

# Admin
ADMIN_USERNAME=${ADMIN_USERNAME}
ADMIN_PASSWORD=${ADMIN_PASSWORD}
ADMIN_PATH_TOKEN=${ADMIN_PATH_TOKEN}
ADMIN_PATH_DURATION_SECONDS=${ADMIN_PATH_DURATION_SECONDS}
ADMIN_ALLOW_LEGACY_PATH=${ADMIN_ALLOW_LEGACY_PATH}

# Image Providers
PIXABAY_API_KEY=${PIXABAY_API_KEY}
UNSPLASH_ACCESS_KEY=${UNSPLASH_ACCESS_KEY}
PEXELS_API_KEY=${PEXELS_API_KEY}
BING_API_KEY=${BING_API_KEY}
IMAGE_CACHE_TTL_SECONDS=${IMAGE_CACHE_TTL_SECONDS}
IMAGE_RECENT_TTL_SECONDS=${IMAGE_RECENT_TTL_SECONDS}

# CAPTCHA
CAPTCHA_PROVIDER=${CAPTCHA_PROVIDER}
CAP_SERVER_URL=${CAP_SERVER_URL}
CAP_SITE_KEY=${CAP_SITE_KEY}
CAP_SECRET=${CAP_SECRET}
TURNSTILE_SITE_KEY=${TURNSTILE_SITE_KEY}
TURNSTILE_SECRET=${TURNSTILE_SECRET}

# Notifications
NOTIFICATION_PROVIDER=${NOTIFY_PROVIDER}
NOTIFICATION_CONFIG=${NOTIFY_CONFIG}
EOF
  mv "$tmp" "$target"
  chmod 600 "$target"
}

wait_docker_healthy() {
  local port="$1" status="" i scheme="http" curl_extra=""
  if [[ "$(read_env HTTPS)" == "true" ]]; then
    scheme="https"
    curl_extra="-k"
  fi
  say "等待容器健康检查通过..."
  for i in $(seq 1 60); do
    status="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTAINER_NAME" 2>/dev/null || true)"
    if [[ "$status" == "healthy" ]]; then
      ok "容器已启动并处于 healthy 状态"
      if command -v curl >/dev/null 2>&1 && curl ${curl_extra} -fsS "${scheme}://127.0.0.1:${port}/healthz" >/dev/null 2>&1; then
        ok "健康检查接口 ${scheme}://127.0.0.1:${port}/healthz 响应正常"
      fi
      return 0
    fi
    if [[ "$status" == "exited" || "$status" == "dead" || "$status" == "unhealthy" ]]; then
      warn "容器启动异常（状态：${status}），最近日志如下："
      docker compose -f "$COMPOSE_FILE" logs --tail=80 omniwall || true
      return 1
    fi
    sleep 1
  done
  warn "等待超时（当前状态：${status:-unknown}），请检查日志："
  docker compose -f "$COMPOSE_FILE" logs --tail=50 omniwall || true
  return 1
}

docker_build_and_start() {
  require_docker
  [[ -f "$COMPOSE_FILE" ]] || die "未找到 $COMPOSE_FILE"
  [[ -f "$ENV_FILE" ]] || die "未找到 $ENV_FILE，请先运行安装向导。"

  # Avoid container name conflict if an old/orphan container from another directory owns the name
  if docker inspect "$CONTAINER_NAME" >/dev/null 2>&1; then
    local existing_dir
    existing_dir="$(docker inspect --format='{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$CONTAINER_NAME" 2>/dev/null || true)"
    if [[ -n "$existing_dir" && "$existing_dir" != "$SCRIPT_DIR" ]]; then
      warn "检测到同名旧容器来自不同目录（$existing_dir），正在清理以避免命名冲突..."
      docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
    fi
  fi

  say "构建并启动 OmniWall Docker 容器..."
  (cd "$SCRIPT_DIR" && docker compose up -d --build --remove-orphans)

  say "自动清理更新产生的悬空 (<none>) 镜像..."
  docker image prune -f >/dev/null 2>&1 || true
  docker builder prune -f --filter "until=168h" >/dev/null 2>&1 || true
  ok "悬空镜像与过期构建缓存已清理"

  local binding port
  binding="$(read_env OMNIWALL_PORT_BINDING)"
  port="$(extract_port "${binding:-$DEFAULT_PORT}")"
  wait_docker_healthy "$port"
}

print_summary() {
  local base="$1" admin_url="$2" user="$3" pass="$4" mode="$5"
  printf '\n'
  printf '┌──────────────────────────────────────────────────────────────\n'
  printf '│  OmniWall Server 部署完成（%s）\n' "$mode"
  printf '├──────────────────────────────────────────────────────────────\n'
  printf '│  访问地址：%s\n' "$base"
  printf '│  健康检查：%s/healthz\n' "$base"
  printf '│  后台入口：%s\n' "$admin_url"
  printf '│  管理员账号：%s\n' "$user"
  printf '│  管理员密码：%s\n' "$pass"
  printf '├──────────────────────────────────────────────────────────────\n'
  printf '│  常用命令：\n'
  printf '│    一键更新：./install.sh --update\n'
  printf '│    查看状态：./install.sh --status\n'
  printf '│    清理镜像：./install.sh --cleanup\n'
  printf '└──────────────────────────────────────────────────────────────\n'
  printf '\n'
  warn "请立即保存后台入口与管理员密码！配置保存在：${ENV_FILE}"
}

do_docker_install() {
  require_docker
  say "OmniWall Docker 安装向导"

  if [[ -f "$ENV_FILE" ]]; then
    info "检测到已有配置文件：$ENV_FILE"
    if prompt_yn "是否保留现有配置并直接构建/启动容器？" "y"; then
      docker_build_and_start
      local binding port base tok user pass
      binding="$(read_env OMNIWALL_PORT_BINDING)"
      port="$(extract_port "${binding:-$DEFAULT_PORT}")"
      base="$(read_env PUBLIC_BASE_URL)"
      base="${base:-http://127.0.0.1:${port}}"
      tok="$(read_env ADMIN_PATH_TOKEN)"
      user="$(read_env ADMIN_USERNAME)"
      pass="$(read_env ADMIN_PASSWORD)"
      print_summary "$base" "${base%/}/admin/${tok:-<见数据库或重新配置>}" "${user:-admin}" "${pass:-<未设置>}" "Docker"
      return 0
    fi
    backup_env
  fi

  local cur_binding cur_proxy cur_base cur_user cur_pass cur_tok cur_dur
  cur_binding="$(read_env OMNIWALL_PORT_BINDING)"; cur_binding="${cur_binding:-$DEFAULT_PORT}"
  cur_proxy="$(read_env TRUST_PROXY)"; cur_proxy="${cur_proxy:-false}"
  cur_base="$(read_env PUBLIC_BASE_URL)"
  cur_user="$(read_env ADMIN_USERNAME)"; cur_user="${cur_user:-admin}"
  cur_pass="$(read_env ADMIN_PASSWORD)"
  cur_tok="$(read_env ADMIN_PATH_TOKEN)"
  cur_dur="$(read_env ADMIN_PATH_DURATION_SECONDS)"; cur_dur="${cur_dur:-86400}"

  info "部署模式："
  info "  1) 直接端口访问（局域网 / IP 直连，端口 18080，TRUST_PROXY=false）"
  info "  2) 反向代理模式（Nginx / Caddy / Cloudflare，仅监听 127.0.0.1:18080，TRUST_PROXY=true）"
  local mode
  mode="$(prompt_val "请选择模式 (1/2)" "1")"
  if [[ "$mode" == "2" ]]; then
    cur_binding="127.0.0.1:${DEFAULT_PORT}"
    TRUST_PROXY="true"
  else
    TRUST_PROXY="false"
  fi

  while true; do
    OMNIWALL_PORT_BINDING="$(prompt_val "宿主机端口绑定（如 18080 或 127.0.0.1:18080）" "$cur_binding")"
    valid_port_binding "$OMNIWALL_PORT_BINDING" && break
    warn "格式无效，请输入 1024-65535 的端口或 IP:端口。"
  done

  PUBLIC_BASE_URL="$(prompt_val "公网访问地址 PUBLIC_BASE_URL（可留空，如 https://wall.example.com）" "$cur_base")"
  ADMIN_USERNAME="$(prompt_val "管理员用户名" "$cur_user")"
  ADMIN_PASSWORD="$(ask_password "$cur_pass")"
  ADMIN_PATH_TOKEN="${cur_tok:-$(gen_random 48)}"
  while true; do
    ADMIN_PATH_DURATION_SECONDS="$(prompt_val "后台入口轮换有效期（秒，300-31536000）" "$cur_dur")"
    [[ "$ADMIN_PATH_DURATION_SECONDS" =~ ^[0-9]+$ && "$ADMIN_PATH_DURATION_SECONDS" -ge 300 && "$ADMIN_PATH_DURATION_SECONDS" -le 31536000 ]] && break
    warn "请输入 300 到 31536000 之间的整数。"
  done
  ADMIN_ALLOW_LEGACY_PATH="false"

  say "配置图源 API Key（全部可选，Bing 默认免 Key 可用）"
  PIXABAY_API_KEY="$(prompt_secret_optional "Pixabay API Key" "$(read_env PIXABAY_API_KEY)")"
  UNSPLASH_ACCESS_KEY="$(prompt_secret_optional "Unsplash Access Key" "$(read_env UNSPLASH_ACCESS_KEY)")"
  PEXELS_API_KEY="$(prompt_secret_optional "Pexels API Key" "$(read_env PEXELS_API_KEY)")"
  BING_API_KEY="$(prompt_secret_optional "Bing API Key" "$(read_env BING_API_KEY)")"
  IMAGE_CACHE_TTL_SECONDS="$(read_env IMAGE_CACHE_TTL_SECONDS)"; IMAGE_CACHE_TTL_SECONDS="${IMAGE_CACHE_TTL_SECONDS:-900}"
  IMAGE_RECENT_TTL_SECONDS="$(read_env IMAGE_RECENT_TTL_SECONDS)"; IMAGE_RECENT_TTL_SECONDS="${IMAGE_RECENT_TTL_SECONDS:-300}"

  say "安全验证与通知（均可直接回车跳过）"
  CAPTCHA_PROVIDER="$(prompt_val "CAPTCHA 验证（none / cap / turnstile）" "$(read_env CAPTCHA_PROVIDER || echo none)")"
  CAPTCHA_PROVIDER="${CAPTCHA_PROVIDER,,}"
  CAP_SERVER_URL=""
  CAP_SITE_KEY=""
  CAP_SECRET=""
  TURNSTILE_SITE_KEY=""
  TURNSTILE_SECRET=""
  if [[ "$CAPTCHA_PROVIDER" == "cap" ]]; then
    CAP_SERVER_URL="$(prompt_val "CAP 服务地址 URL (例如 https://cap.example.com)" "$(read_env CAP_SERVER_URL)")"
    CAP_SITE_KEY="$(prompt_val "CAP Site Key（站点密钥）" "$(read_env CAP_SITE_KEY)")"
    CAP_SECRET="$(prompt_secret_optional "CAP Secret Key（服务端密钥）" "$(read_env CAP_SECRET)")"
  elif [[ "$CAPTCHA_PROVIDER" == "turnstile" ]]; then
    TURNSTILE_SITE_KEY="$(prompt_val "Cloudflare Turnstile Site Key（站点密钥）" "$(read_env TURNSTILE_SITE_KEY)")"
    TURNSTILE_SECRET="$(prompt_secret_optional "Cloudflare Turnstile Secret Key（服务端密钥）" "$(read_env TURNSTILE_SECRET)")"
  else
    CAPTCHA_PROVIDER="none"
  fi

  ask_notification_config "$(read_env NOTIFICATION_PROVIDER)" "$(read_env NOTIFICATION_CONFIG)"

  APP_PORT="$DEFAULT_PORT"
  APP_HTTPS="false"
  TLS_KEY_FILE=""
  TLS_CERT_FILE=""
  DATABASE_PATH="/app/data/omniwall.sqlite"

  write_env_clean "$ENV_FILE"
  ok "配置已写入：$ENV_FILE"

  docker_build_and_start

  local port base
  port="$(extract_port "$OMNIWALL_PORT_BINDING")"
  base="${PUBLIC_BASE_URL:-http://127.0.0.1:${port}}"
  print_summary "$base" "${base%/}/admin/${ADMIN_PATH_TOKEN}" "$ADMIN_USERNAME" "$ADMIN_PASSWORD" "Docker"
}

do_update() {
  local skip_pull="${1:-0}"
  local force_pull="${2:-0}"
  require_docker
  if [[ "$skip_pull" != "1" ]]; then
    say "开始一键更新 OmniWall..."
    if [[ -d "$SCRIPT_DIR/.git" ]]; then
      local branch before_rev remote_rev dirty_tracked
      branch="$(git -C "$SCRIPT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)"
      before_rev="$(git -C "$SCRIPT_DIR" rev-parse HEAD 2>/dev/null || true)"

      say "检查远程仓库更新 (origin/${branch})..."
      if ! git -C "$SCRIPT_DIR" fetch origin "$branch"; then
        warn "无法连接 GitHub 远程仓库，将使用当前本地代码重建。"
      else
        remote_rev="$(git -C "$SCRIPT_DIR" rev-parse "origin/${branch}" 2>/dev/null || true)"
        if [[ -n "$before_rev" && "$before_rev" == "$remote_rev" ]]; then
          ok "代码已是最新版本 (${before_rev:0:7})"
        else
          # Ignore chmod +x (filemode) and untracked files; only check real tracked content diffs
          dirty_tracked="$(git -C "$SCRIPT_DIR" -c core.filemode=false diff --name-only HEAD 2>/dev/null || true)"
          if [[ -n "$dirty_tracked" ]]; then
            warn "检测到以下受跟踪文件有本地修改："
            printf '%s\n' "$dirty_tracked" | sed 's/^/  - /'
            if [[ "$force_pull" == "1" ]] || { [[ -t 0 ]] && prompt_yn "是否自动暂存本地修改 (git stash) 并拉取远程最新版本？" "y"; }; then
              git -C "$SCRIPT_DIR" stash push -m "auto-stash before omniwall update $(date +%Y%m%d-%H%M%S)" >/dev/null
              ok "已自动暂存本地修改（可用 git stash pop 恢复）"
            else
              die "本地修改会阻止拉取更新。请先提交/还原修改，或运行：./install.sh --update --force"
            fi
          fi

          # Reset pure filemode-only noise (e.g. manual chmod +x) so git pull --ff-only always succeeds
          if git -C "$SCRIPT_DIR" -c core.filemode=false merge --ff-only "origin/${branch}"; then
            chmod +x "$SCRIPT_DIR/install.sh" "$SCRIPT_DIR/status.sh" "$SCRIPT_DIR/deploy.sh" "$SCRIPT_DIR/docker-entrypoint.sh" "$SCRIPT_DIR/scripts/ops-helper.mjs" 2>/dev/null || true
            ok "代码已更新：${before_rev:0:7} -> ${remote_rev:0:7}"
            say "使用新版脚本继续构建与重启..."
            exec "$SCRIPT_DIR/install.sh" --update-after-pull
          else
            warn "快进合并失败（可能存在分叉提交）。"
            if [[ "$force_pull" == "1" ]] || { [[ -t 0 ]] && prompt_yn "是否强制同步到 origin/${branch}（保留 .env 和 data/）？" "y"; }; then
              git -C "$SCRIPT_DIR" reset --hard "origin/${branch}"
              chmod +x "$SCRIPT_DIR/install.sh" "$SCRIPT_DIR/status.sh" "$SCRIPT_DIR/deploy.sh" "$SCRIPT_DIR/docker-entrypoint.sh" "$SCRIPT_DIR/scripts/ops-helper.mjs" 2>/dev/null || true
              ok "已强制同步到最新提交：${remote_rev:0:7}"
              exec "$SCRIPT_DIR/install.sh" --update-after-pull
            else
              die "已取消更新。如需强制同步远程代码，请运行：./install.sh --update --force"
            fi
          fi
        fi
      fi
    fi
  fi
  docker_build_and_start
  ok "更新完成！"
}

do_status() {
  require_docker
  say "OmniWall 容器状态"
  (cd "$SCRIPT_DIR" && docker compose ps)
  printf '\n'
  say "悬空 (<none>) 镜像检查"
  docker images -f "dangling=true"
  printf '\n'
  say "最近 30 行日志"
  (cd "$SCRIPT_DIR" && docker compose logs --tail=30 omniwall || true)
}

do_cleanup() {
  require_docker
  say "清理悬空 (<none>) 镜像..."
  docker image prune -f
  if prompt_yn "是否同时清理未使用的 Docker 构建缓存以释放更多磁盘空间？" "y"; then
    docker builder prune -f
  fi
  say "当前 Docker 磁盘占用"
  docker system df
}

do_node_install() {
  [[ $EUID -eq 0 ]] || die "裸 Node + systemd 部署需要 root 权限，请使用：sudo ./install.sh --node"
  local node_bin
  node_bin="$(command -v node || true)"
  [[ -n "$node_bin" ]] || die "未检测到 Node.js，请先安装 Node.js 20+。"
  node -e 'process.exit(+process.versions.node.split(".")[0] < 20 ? 1 : 0)' || die "Node.js 版本必须为 20+。"
  command -v openssl >/dev/null || die "需要 openssl。"
  command -v systemctl >/dev/null || die "需要 systemd。"

  local app_dir service_name app_user port public_host san
  app_dir="$(prompt_val "安装目录" "/opt/omniwall-server")"
  service_name="$(prompt_val "systemd 服务名" "omniwall")"
  app_user="omniwall"
  while true; do
    port="$(prompt_val "HTTPS 端口" "$DEFAULT_PORT")"
    [[ "$port" =~ ^[0-9]+$ && "$port" -ge 1024 && "$port" -le 65535 ]] && break
    warn "请输入 1024-65535 的端口。"
  done
  public_host="$(prompt_val "服务器 IP 或域名（用于自签证书 SAN）" "127.0.0.1")"
  if [[ "$public_host" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ || "$public_host" == *:* ]]; then
    san="IP:${public_host}"
  else
    san="DNS:${public_host}"
  fi

  ADMIN_USERNAME="$(prompt_val "管理员用户名" "admin")"
  ADMIN_PASSWORD="$(ask_password "")"
  ADMIN_PATH_TOKEN="$(gen_random 48)"
  ADMIN_PATH_DURATION_SECONDS="$(prompt_val "后台入口有效期（秒）" "86400")"
  ADMIN_ALLOW_LEGACY_PATH="false"
  PIXABAY_API_KEY="$(prompt_secret_optional "Pixabay API Key" "")"
  UNSPLASH_ACCESS_KEY="$(prompt_secret_optional "Unsplash Access Key" "")"
  PEXELS_API_KEY="$(prompt_secret_optional "Pexels API Key" "")"
  BING_API_KEY="$(prompt_secret_optional "Bing API Key" "")"
  IMAGE_CACHE_TTL_SECONDS=900
  IMAGE_RECENT_TTL_SECONDS=300
  CAPTCHA_PROVIDER="none"
  CAP_SERVER_URL=""
  CAP_SITE_KEY=""
  CAP_SECRET=""
  TURNSTILE_SITE_KEY=""
  TURNSTILE_SECRET=""
  ask_notification_config "" ""

  mkdir -p "$app_dir"
  cp -a "$SCRIPT_DIR/." "$app_dir/"
  mkdir -p "$app_dir/data" "$app_dir/certs" "$app_dir/logs"
  id "$app_user" >/dev/null 2>&1 || useradd --system --home-dir "$app_dir" --shell /usr/sbin/nologin "$app_user"

  say "生成自签 TLS 证书..."
  openssl req -x509 -newkey rsa:4096 -nodes -days 825 \
    -subj "/CN=${public_host}" \
    -addext "subjectAltName=${san}" \
    -keyout "$app_dir/certs/server.key" \
    -out "$app_dir/certs/server.crt" >/dev/null 2>&1 || die "证书生成失败。"

  APP_PORT="$port"
  APP_HTTPS="true"
  TLS_KEY_FILE="$app_dir/certs/server.key"
  TLS_CERT_FILE="$app_dir/certs/server.crt"
  DATABASE_PATH="$app_dir/data/omniwall.sqlite"
  OMNIWALL_PORT_BINDING="$port"
  TRUST_PROXY="false"
  PUBLIC_BASE_URL="https://${public_host}:${port}"

  write_env_clean "$app_dir/.env"
  chown -R "$app_user:$app_user" "$app_dir"
  chmod 600 "$app_dir/.env" "$app_dir/certs/server.key"
  chmod 644 "$app_dir/certs/server.crt"

  say "安装生产依赖 (npm ci --omit=dev)..."
  (cd "$app_dir" && npm ci --omit=dev)

  cat > "/etc/systemd/system/${service_name}.service" <<EOF
[Unit]
Description=OmniWall Node.js Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${app_user}
Group=${app_user}
WorkingDirectory=${app_dir}
EnvironmentFile=${app_dir}/.env
ExecStart=${node_bin} ${app_dir}/src/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=${app_dir}/data ${app_dir}/logs

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable --now "$service_name"
  ok "systemd 服务 ${service_name} 已启动"
  print_summary "$PUBLIC_BASE_URL" "${PUBLIC_BASE_URL}/admin/${ADMIN_PATH_TOKEN}" "$ADMIN_USERNAME" "$ADMIN_PASSWORD" "Node + systemd"
}

do_uninstall() {
  say "卸载 OmniWall"
  if command -v docker >/dev/null 2>&1 && [[ -f "$COMPOSE_FILE" ]]; then
    if prompt_yn "是否停止并移除 Docker 容器与本地镜像？" "y"; then
      (cd "$SCRIPT_DIR" && docker compose down --rmi local --remove-orphans || true)
      docker image prune -f >/dev/null 2>&1 || true
      ok "Docker 容器与镜像已移除"
    fi
    if prompt_yn "是否同时删除本地数据库 data/ 和 .env？（不可恢复）" "n"; then
      rm -rf -- "$SCRIPT_DIR/data" "$ENV_FILE"
      ok "已删除 data/ 与 .env"
    fi
  fi
  if [[ -f /etc/systemd/system/omniwall.service ]]; then
    warn "检测到 systemd 服务 /etc/systemd/system/omniwall.service，如需卸载请运行：sudo ./uninstall.sh"
  fi
}

do_dry_run() {
  say "环境预检 (dry-run，不修改任何文件)"
  info "源码目录：$SCRIPT_DIR"
  [[ -f "$SCRIPT_DIR/package.json" ]] && ok "package.json 存在" || warn "缺少 package.json"
  [[ -f "$COMPOSE_FILE" ]] && ok "docker-compose.yml 存在" || warn "缺少 docker-compose.yml"
  [[ -f "$SCRIPT_DIR/Dockerfile" ]] && ok "Dockerfile 存在" || warn "缺少 Dockerfile"
  if command -v docker >/dev/null 2>&1; then
    ok "Docker: $(docker --version)"
    docker compose version >/dev/null 2>&1 && ok "Compose: $(docker compose version)" || warn "未检测到 docker compose v2"
  else
    warn "未安装 Docker"
  fi
  if command -v node >/dev/null 2>&1; then
    ok "Node.js: $(node -v)"
  else
    info "未安装宿主机 Node.js（Docker 模式不需要）"
  fi
}

interactive_menu() {
  while true; do
    printf '\n'
    printf "${C_CYAN}══════════════════════════════════════════════${C_RESET}\n"
    printf "${C_CYAN}       OmniWall Server 安装与运维管理         ${C_RESET}\n"
    printf "${C_CYAN}══════════════════════════════════════════════${C_RESET}\n"
    printf "  1) Docker 一键安装 / 重新配置（推荐）\n"
    printf "  2) 一键更新（拉取代码 + 重建 + 清理 <none> 镜像）\n"
    printf "  3) 查看运行状态与日志\n"
    printf "  4) 清理悬空 (<none>) 镜像与构建缓存\n"
    printf "  5) 裸 Node.js + systemd 部署（VPS 无 Docker）\n"
    printf "  6) 卸载服务\n"
    printf "  0) 退出\n"
    printf '\n'
    local choice
    choice="$(prompt_val "请选择操作" "1")"
    case "$choice" in
      1) do_docker_install; break ;;
      2) do_update; break ;;
      3) do_status ;;
      4) do_cleanup ;;
      5) do_node_install; break ;;
      6) do_uninstall; break ;;
      0) exit 0 ;;
      *) warn "请输入 0-6 之间的数字。" ;;
    esac
  done
}

main() {
  case "${1:-}" in
    "")          interactive_menu ;;
    --install)   do_docker_install ;;
    --update)
      if [[ "${2:-}" == "--force" || "${2:-}" == "-f" ]]; then
        do_update 0 1
      else
        do_update 0 0
      fi
      ;;
    --update-after-pull) do_update 1 0 ;;
    --status)    do_status ;;
    --cleanup)   do_cleanup ;;
    --node)      do_node_install ;;
    --uninstall) do_uninstall ;;
    --dry-run)   do_dry_run ;;
    -h|--help)   usage ;;
    *)           die "未知参数：$1（使用 --help 查看用法）" ;;
  esac
}

main "$@"
