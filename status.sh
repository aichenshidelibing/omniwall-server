#!/usr/bin/env bash
set -Eeuo pipefail

# OmniWall Status & Ops Console v1.0
# 功能：宿主机系统状态监控、OmniWall 实时运行状态、一键重启/关闭/启动/重置、
#       通知渠道体检与实测、快速提取/轮换管理后台最新后缀、安全急救箱。

VERSION="1.0"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ENV_FILE="$SCRIPT_DIR/.env"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.yml"
HELPER_FILE="$SCRIPT_DIR/scripts/ops-helper.mjs"
CONTAINER_NAME="omniwall"

C_RESET='\033[0m'
C_BOLD='\033[1m'
C_CYAN='\033[1;36m'
C_GREEN='\033[1;32m'
C_YELLOW='\033[1;33m'
C_RED='\033[1;31m'
C_DIM='\033[0;90m'

say()  { printf "${C_CYAN}==> %s${C_RESET}\n" "$*"; }
ok()   { printf "${C_GREEN}✔ %s${C_RESET}\n" "$*"; }
warn() { printf "${C_YELLOW}⚠ %s${C_RESET}\n" "$*"; }
err()  { printf "${C_RED}✖ %s${C_RESET}\n" "$*" >&2; }

usage() {
  cat <<EOF
OmniWall 状态与运维控制台 v${VERSION}

用法：
  ./status.sh                进入交互式状态监控与数字操作菜单
  ./status.sh --summary      非交互输出系统与 OmniWall 完整状态报告
  ./status.sh --entrypoint   快速查看管理后台最新入口后缀与完整链接
  ./status.sh --rotate       强制轮换管理后台入口并推送通知
  ./status.sh --notify-test  检查所有通知渠道并发送测试通知
  ./status.sh -h, --help     显示本帮助
EOF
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

extract_port() {
  local v="$1"
  [[ "$v" == *:* ]] && printf '%s' "${v##*:}" || printf '%s' "$v"
}

detect_mode() {
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER_NAME"; then
      printf 'docker'
      return 0
    fi
  fi
  if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files omniwall.service 2>/dev/null | grep -q omniwall.service; then
    printf 'systemd'
    return 0
  fi
  if [[ -f "$COMPOSE_FILE" ]] && command -v docker >/dev/null 2>&1; then
    printf 'docker'
    return 0
  fi
  printf 'local'
}

has_running_container() {
  command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER_NAME"
}

run_helper() {
  local mode
  mode="$(detect_mode)"
  if [[ "$mode" == "docker" ]] && has_running_container; then
    if docker exec "$CONTAINER_NAME" test -f /app/scripts/ops-helper.mjs 2>/dev/null; then
      docker exec "$CONTAINER_NAME" node /app/scripts/ops-helper.mjs "$@" 2>/dev/null && return 0
    fi
  fi
  if command -v node >/dev/null 2>&1 && [[ -f "$HELPER_FILE" ]]; then
    (cd "$SCRIPT_DIR" && node "$HELPER_FILE" "$@") 2>/dev/null && return 0
  fi
  printf '{"ok":false,"error":"helper_unavailable"}\n'
}

json_eval() {
  local json="$1" expr="$2"
  if command -v node >/dev/null 2>&1; then
    JSON_INPUT="$json" node -e "const d = JSON.parse(process.env.JSON_INPUT || '{}'); const r = (${expr}); if (r !== undefined && r !== null) process.stdout.write(String(r));" 2>/dev/null || true
  elif has_running_container; then
    docker exec -e JSON_INPUT="$json" "$CONTAINER_NAME" node -e "const d = JSON.parse(process.env.JSON_INPUT || '{}'); const r = (${expr}); if (r !== undefined && r !== null) process.stdout.write(String(r));" 2>/dev/null || true
  fi
}

fmt_seconds() {
  local s="${1:-0}"
  if ! [[ "$s" =~ ^[0-9]+$ ]]; then printf '0s'; return; fi
  local d=$((s / 86400)) h=$(((s % 86400) / 3600)) m=$(((s % 3600) / 60)) rem=$((s % 60))
  if (( d > 0 )); then printf '%dd %dh %dm' "$d" "$h" "$m"
  elif (( h > 0 )); then printf '%dh %dm' "$h" "$m"
  elif (( m > 0 )); then printf '%dm %ds' "$m" "$rem"
  else printf '%ds' "$rem"
  fi
}

fmt_bytes() {
  local b="${1:-0}"
  if ! [[ "$b" =~ ^[0-9]+$ ]]; then printf '0 B'; return; fi
  if (( b >= 1048576 )); then awk "BEGIN { printf \"%.2f MB\", $b / 1048576 }"
  elif (( b >= 1024 )); then awk "BEGIN { printf \"%.1f KB\", $b / 1024 }"
  else printf '%d B' "$b"
  fi
}

health_probe() {
  local bind port scheme url start_ms end_ms code
  bind="$(read_env OMNIWALL_PORT_BINDING)"
  port="$(extract_port "${bind:-$(read_env PORT)}")"
  port="${port:-18080}"
  [[ "$(read_env HTTPS)" == "true" ]] && scheme="https" || scheme="http"
  url="${scheme}://127.0.0.1:${port}/healthz"
  if command -v curl >/dev/null 2>&1; then
    start_ms="$(date +%s%3N 2>/dev/null || printf '0')"
    code="$(curl -kfsS -o /dev/null -w '%{http_code}' --max-time 3 "$url" 2>/dev/null || printf '000')"
    end_ms="$(date +%s%3N 2>/dev/null || printf '0')"
    if [[ "$code" == "200" ]]; then
      local ms=$(( end_ms > start_ms ? end_ms - start_ms : 1 ))
      printf "OK|%s|%s|%dms" "$port" "$url" "$ms"
      return 0
    fi
  fi
  printf "FAIL|%s|%s|-" "$port" "$url"
  return 0
}

wait_healthy() {
  local i probe status
  say "等待 OmniWall 健康检查通过..."
  for i in $(seq 1 30); do
    probe="$(health_probe)"
    status="${probe%%|*}"
    if [[ "$status" == "OK" ]]; then
      ok "健康检查已通过 (${probe})"
      return 0
    fi
    sleep 1
  done
  warn "30 秒内健康检查仍未通过，建议按 [8] 查看服务日志。"
  return 1
}

render_dashboard() {
  local mode host os_name kernel uptime_str cpus load_str mem_str disk_str docker_str
  mode="$(detect_mode)"
  host="$(hostname 2>/dev/null || printf 'unknown')"
  os_name="$(grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d '"' || uname -s)"
  kernel="$(uname -r 2>/dev/null || printf '-')"
  uptime_str="$(uptime -p 2>/dev/null || uptime 2>/dev/null | sed 's/.*up //' | cut -d, -f1 || printf '-')"
  cpus="$(nproc 2>/dev/null || printf '?')"
  load_str="$(awk '{printf "%s / %s / %s", $1, $2, $3}' /proc/loadavg 2>/dev/null || printf '-')"
  mem_str="$(awk '/^MemTotal:/ {t=$2} /^MemAvailable:/ {a=$2} END {if (t>0) {u=t-a; printf "%d MB / %d MB (%.1f%%)", u/1024, t/1024, u*100/t} else print "-"}' /proc/meminfo 2>/dev/null || LC_ALL=C free -m 2>/dev/null | awk '/Mem:/ {printf "%d MB / %d MB (%.1f%%)", $3, $2, ($2>0 ? $3*100/$2 : 0)}' || printf '-')"
  disk_str="$(df -h "$SCRIPT_DIR" 2>/dev/null | awk 'NR==2 {printf "%s / %s (%s)", $3, $2, $5}' || printf '-')"
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    local dangling
    dangling="$(docker images -f dangling=true -q 2>/dev/null | wc -l | tr -d ' ')"
    docker_str="运行中 (悬空镜像: ${dangling})"
  else
    docker_str="未安装或未运行"
  fi

  local svc_state="未知" svc_uptime="-" git_ver="-" probe probe_st probe_port probe_url probe_ms
  if [[ "$mode" == "docker" ]]; then
    svc_state="$(docker inspect -f '{{.State.Status}} / {{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$CONTAINER_NAME" 2>/dev/null || printf '未创建')"
    svc_uptime="$(docker ps -a --filter "name=^/${CONTAINER_NAME}$" --format '{{.Status}}' 2>/dev/null || printf '-')"
  elif [[ "$mode" == "systemd" ]]; then
    svc_state="$(systemctl is-active omniwall.service 2>/dev/null || printf 'inactive')"
    svc_uptime="$(systemctl show -p ActiveEnterTimestamp --value omniwall.service 2>/dev/null || printf '-')"
  else
    svc_state="本地模式"
  fi
  if [[ -d "$SCRIPT_DIR/.git" ]] && command -v git >/dev/null 2>&1; then
    git_ver="$(git -C "$SCRIPT_DIR" log -1 --format='%h (%cd)' --date=short 2>/dev/null || printf '-')"
  fi

  probe="$(health_probe)"
  IFS='|' read -r probe_st probe_port probe_url probe_ms <<< "$probe"

  local sum_json sum_ok
  sum_json="$(run_helper summary)"
  sum_ok="$(json_eval "$sum_json" "d.ok ? '1' : '0'")"

  printf "\n${C_CYAN}╔══════════════════════════════════════════════════════════════════════╗${C_RESET}\n"
  printf "${C_CYAN}║${C_RESET}  ${C_BOLD}OmniWall 状态与运维控制台 v%s${C_RESET}  ${C_DIM}%s${C_RESET}\n" "$VERSION" "$(date '+%Y-%m-%d %H:%M:%S')"
  printf "${C_CYAN}╠══════════════════════════════════════════════════════════════════════╣${C_RESET}\n"
  printf "${C_CYAN}║${C_RESET} ${C_BOLD}[宿主机系统运行状态]${C_RESET}\n"
  printf "${C_CYAN}║${C_RESET}   主机 / 系统 : %s · %s (Linux %s)\n" "$host" "$os_name" "$kernel"
  printf "${C_CYAN}║${C_RESET}   运行时间    : %s\n" "$uptime_str"
  printf "${C_CYAN}║${C_RESET}   CPU / 负载  : %s 核 · 负载 %s\n" "$cpus" "$load_str"
  printf "${C_CYAN}║${C_RESET}   内存占用    : %s\n" "$mem_str"
  printf "${C_CYAN}║${C_RESET}   磁盘占用    : %s (%s)\n" "$disk_str" "$SCRIPT_DIR"
  printf "${C_CYAN}║${C_RESET}   Docker 状态 : %s\n" "$docker_str"
  printf "${C_CYAN}╠══════════════════════════════════════════════════════════════════════╣${C_RESET}\n"
  printf "${C_CYAN}║${C_RESET} ${C_BOLD}[OmniWall 服务运行状态]${C_RESET}\n"
  printf "${C_CYAN}║${C_RESET}   部署模式    : %s · Git 版本: %s\n" "$mode" "$git_ver"
  if [[ "$svc_state" == *"running"* || "$svc_state" == "active" ]]; then
    printf "${C_CYAN}║${C_RESET}   服务状态    : ${C_GREEN}%s${C_RESET} (%s)\n" "$svc_state" "$svc_uptime"
  else
    printf "${C_CYAN}║${C_RESET}   服务状态    : ${C_RED}%s${C_RESET} (%s)\n" "$svc_state" "$svc_uptime"
  fi
  if [[ "$probe_st" == "OK" ]]; then
    printf "${C_CYAN}║${C_RESET}   健康检查    : ${C_GREEN}正常 200 OK${C_RESET} · %s (%s)\n" "$probe_url" "$probe_ms"
  else
    printf "${C_CYAN}║${C_RESET}   健康检查    : ${C_RED}无响应${C_RESET} · %s\n" "$probe_url"
  fi

  if [[ "$sum_ok" == "1" ]]; then
    local site_name pub_url db_sz ep_av ep_exp ep_rem src_line cache_line key_line notify_line last_deliv sec_line
    site_name="$(json_eval "$sum_json" "d.siteName")"
    pub_url="$(json_eval "$sum_json" "d.publicUrl")"
    db_sz="$(fmt_bytes "$(json_eval "$sum_json" "d.dbSizeBytes")")"
    ep_av="$(json_eval "$sum_json" "d.entrypoint.available ? '1' : '0'")"
    ep_exp="$(json_eval "$sum_json" "d.entrypoint.expired ? '1' : '0'")"
    ep_rem="$(fmt_seconds "$(json_eval "$sum_json" "d.entrypoint.remainingSeconds")")"
    src_line="$(json_eval "$sum_json" "d.monitor.sources.filter(s=>s.configured).map(s=>s.source+':'+(s.reachable===true?'OK':s.reachable===false?'FAIL':'WAIT')).join('  ') || '未配置'")"
    cache_line="$(json_eval "$sum_json" "'候选池 ' + d.cache.poolCount + ' · 每日 ' + d.cache.dailyCount + ' · 排重 ' + d.cache.recentCount + ' (TTL ' + d.cache.ttlSeconds + 's)'")"
    key_line="$(json_eval "$sum_json" "'密钥 ' + d.apiKeys.active + '/' + d.apiKeys.total + ' (调用 ' + d.apiKeys.totalCalls + ') · 待审申请 ' + d.apiKeys.pendingApps + ' · 待处理反馈 ' + d.feedback.pending")"
    notify_line="$(json_eval "$sum_json" "d.notifications.channels.filter(c=>c.enabled).map(c=>c.provider).join(', ') || '未启用任何渠道'")"
    last_deliv="$(json_eval "$sum_json" "d.notifications.recentDeliveries[0] ? (d.notifications.recentDeliveries[0].eventType + ' -> ' + d.notifications.recentDeliveries[0].sent + '/' + d.notifications.recentDeliveries[0].total + ' (' + d.notifications.recentDeliveries[0].createdAt + ')') : '暂无推送记录'")"
    sec_line="$(json_eval "$sum_json" "'2FA: ' + (d.security.totpEnabled ? '已开启' : '未开启') + ' · 人机验证: ' + d.security.captchaProvider + ' · 活跃会话: ' + d.security.activeSessions")"

    printf "${C_CYAN}║${C_RESET}   站点 / 地址 : %s · %s\n" "$site_name" "$pub_url"
    printf "${C_CYAN}║${C_RESET}   数据库体积  : %s\n" "$db_sz"
    printf "${C_CYAN}║${C_RESET}   图源状态    : %s\n" "$src_line"
    printf "${C_CYAN}║${C_RESET}   缓存状态    : %s\n" "$cache_line"
    printf "${C_CYAN}║${C_RESET}   业务统计    : %s\n" "$key_line"
    if [[ "$ep_exp" == "1" ]]; then
      printf "${C_CYAN}║${C_RESET}   后台入口    : ${C_RED}已过期${C_RESET}（按 [6] 或 [7] 立即轮换获取最新链接）\n"
    elif [[ "$ep_av" == "1" ]]; then
      printf "${C_CYAN}║${C_RESET}   后台入口    : ${C_GREEN}有效${C_RESET} · 剩余 %s（按 [6] 查看完整后缀）\n" "$ep_rem"
    else
      printf "${C_CYAN}║${C_RESET}   后台入口    : ${C_YELLOW}旧版无加密存档${C_RESET} · 剩余 %s（按 [7] 轮换后即可随时查看）\n" "$ep_rem"
    fi
    printf "${C_CYAN}║${C_RESET}   通知渠道    : %s\n" "$notify_line"
    printf "${C_CYAN}║${C_RESET}   最近推送    : %s\n" "$last_deliv"
    printf "${C_CYAN}║${C_RESET}   安全状态    : %s\n" "$sec_line"
  else
    printf "${C_CYAN}║${C_RESET}   ${C_YELLOW}提示：暂未读取到数据库内部状态（服务可能尚未启动或数据库尚未初始化）。${C_RESET}\n"
  fi
  printf "${C_CYAN}╚══════════════════════════════════════════════════════════════════════╝${C_RESET}\n"
}

action_restart() {
  local mode
  mode="$(detect_mode)"
  say "正在重启 OmniWall (${mode})..."
  if [[ "$mode" == "docker" ]]; then
    (cd "$SCRIPT_DIR" && docker compose restart)
  elif [[ "$mode" == "systemd" ]]; then
    sudo systemctl restart omniwall.service
  else
    err "未检测到 Docker 或 systemd 服务，无法自动重启。"
    return 1
  fi
  wait_healthy
}

action_stop() {
  local mode
  mode="$(detect_mode)"
  say "正在关闭 OmniWall (${mode})..."
  if [[ "$mode" == "docker" ]]; then
    (cd "$SCRIPT_DIR" && docker compose stop)
  elif [[ "$mode" == "systemd" ]]; then
    sudo systemctl stop omniwall.service
  else
    err "未检测到 Docker 或 systemd 服务。"
    return 1
  fi
  ok "OmniWall 服务已停止。"
}

action_start() {
  local mode
  mode="$(detect_mode)"
  say "正在启动 OmniWall (${mode})..."
  if [[ "$mode" == "docker" ]]; then
    (cd "$SCRIPT_DIR" && docker compose up -d)
  elif [[ "$mode" == "systemd" ]]; then
    sudo systemctl start omniwall.service
  else
    err "未检测到 Docker 或 systemd 服务。"
    return 1
  fi
  wait_healthy
}

action_reset() {
  printf "\n${C_YELLOW}请选择重置级别：${C_RESET}\n"
  printf "  [a] 轻量重置：清空图片缓存 + 清空所有 IP 限流/登录防爆破锁定（保留所有配置与数据）\n"
  printf "  [b] 容器重建：强制重建并重启 Docker 容器（保留 .env 与数据库）\n"
  printf "  [c] 彻底重置：备份并清空 SQLite 数据库后重启（恢复初始状态，危险！）\n"
  printf "  [0] 取消返回\n"
  printf "请输入选项 [a/b/c/0]: "
  local sub
  read -r sub || return 0
  case "${sub,,}" in
    a)
      local r1 r2
      r1="$(run_helper clear-cache)"
      r2="$(run_helper unlock-security --clear-ratelimits)"
      ok "缓存已清理 ($(json_eval "$r1" "d.cleared || 0") 条)，限流/封禁记录已重置 ($(json_eval "$r2" "d.actions?.join(', ') || 'ok'"))。"
      ;;
    b)
      if [[ "$(detect_mode)" != "docker" ]]; then
        err "当前非 Docker 部署模式。"
        return 1
      fi
      say "正在强制重建 OmniWall 容器..."
      (cd "$SCRIPT_DIR" && docker compose up -d --build --force-recreate)
      docker image prune -f >/dev/null 2>&1 || true
      wait_healthy
      ;;
    c)
      warn "此操作将备份当前 SQLite 数据库并初始化一个全新空库！"
      printf "如确定继续，请输入大写 RESET 确认: "
      local confirm
      read -r confirm || return 0
      if [[ "$confirm" != "RESET" ]]; then
        warn "已取消彻底重置。"
        return 0
      fi
      action_stop || true
      local db_file="$SCRIPT_DIR/data/omniwall.sqlite"
      if [[ -f "$db_file" ]]; then
        local bak="${db_file}.bak-$(date +%Y%m%d-%H%M%S)"
        mv "$db_file" "$bak"
        rm -f "${db_file}-wal" "${db_file}-shm"
        ok "原数据库已备份至：$bak"
      fi
      action_start
      ok "服务已完成彻底重置，请按 [6] 获取新的后台入口链接。"
      ;;
    *)
      say "已取消。"
      ;;
  esac
}

action_notify_check() {
  local auto_send="${1:-ask}" res
  say "正在检查消息通知渠道配置与历史投递记录..."
  if [[ "$auto_send" == "yes" ]]; then
    res="$(run_helper notify-check --send-test)"
  else
    res="$(run_helper notify-check)"
  fi
  if [[ "$(json_eval "$res" "d.ok ? '1' : '0'")" != "1" ]]; then
    err "无法读取通知配置：$(json_eval "$res" "d.error || 'helper_unavailable'")"
    return 1
  fi
  printf "\n${C_BOLD}已配置的通知渠道：${C_RESET}\n"
  json_eval "$res" "d.channels.length ? d.channels.map(c => '  - ' + c.provider + ' [' + (c.enabled ? '已启用' : '已停用') + '] (来源: ' + c.source + ')').join('\n') : '  (尚未配置任何通知渠道，请登录后台「通知渠道」添加)'"
  printf "\n\n${C_BOLD}事件订阅开关：${C_RESET}\n"
  json_eval "$res" "Object.entries(d.events || {}).map(([k,v]) => '  - ' + k + ': ' + (v ? '开启' : '关闭')).join('\n')"
  printf "\n\n${C_BOLD}最近 5 次推送记录：${C_RESET}\n"
  json_eval "$res" "d.recentDeliveries.length ? d.recentDeliveries.map(r => '  - [' + r.createdAt + '] ' + r.eventType + ' -> 成功 ' + r.sent + '/' + r.total + ((r.details||[]).filter(x=>!x.ok).map(x=>' [失败:' + x.provider + ' ' + x.error + ']').join(''))).join('\n') : '  (暂无记录)'"
  printf "\n"

  if [[ "$auto_send" == "ask" ]]; then
    local enabled_cnt
    enabled_cnt="$(json_eval "$res" "d.channels.filter(c=>c.enabled).length")"
    if [[ "$enabled_cnt" =~ ^[1-9] ]]; then
      printf "\n是否立即向所有已启用渠道 (%s 个) 发送实时测试通知？[Y/n]: " "$enabled_cnt"
      local yn
      read -r yn || return 0
      if [[ -z "$yn" || "${yn,,}" == "y" || "${yn,,}" == "yes" ]]; then
        say "正在发送测试通知..."
        res="$(run_helper notify-check --send-test)"
      else
        return 0
      fi
    else
      return 0
    fi
  fi

  printf "\n${C_BOLD}测试推送结果：${C_RESET}\n"
  local test_out
  test_out="$(json_eval "$res" "(d.testResults||[]).length ? d.testResults.map(r => '  ' + (r.ok ? '✔ ' : '✖ ') + r.provider + ': ' + (r.ok ? '发送成功' : ('失败 -> ' + r.error))).join('\n') : '  (无可测试的已启用渠道)'")"
  printf "%s\n" "$test_out"
}

action_show_entrypoint() {
  local mode_prompt="${1:-interactive}" res av exp full path exp_at rem
  say "正在读取管理后台最新动态入口..."
  res="$(run_helper entrypoint)"
  if [[ "$(json_eval "$res" "d.ok ? '1' : '0'")" != "1" ]]; then
    err "无法读取后台入口：$(json_eval "$res" "d.error || 'helper_unavailable'")"
    return 1
  fi
  av="$(json_eval "$res" "d.entrypoint.available ? '1' : '0'")"
  exp="$(json_eval "$res" "d.entrypoint.expired ? '1' : '0'")"
  full="$(json_eval "$res" "d.entrypoint.fullUrl || ''")"
  path="$(json_eval "$res" "d.entrypoint.path || ''")"
  exp_at="$(json_eval "$res" "d.entrypoint.expiresAt || '-'")"
  rem="$(fmt_seconds "$(json_eval "$res" "d.entrypoint.remainingSeconds || 0")")"

  if [[ "$av" == "1" ]]; then
    ok "当前管理页面入口有效！"
    printf "  最新后缀 : ${C_GREEN}%s${C_RESET}\n" "$path"
    printf "  完整地址 : ${C_GREEN}%s${C_RESET}\n" "$full"
    printf "  过期时间 : %s (剩余 %s)\n" "$exp_at" "$rem"
  else
    if [[ "$exp" == "1" ]]; then
      warn "当前管理页面入口已过期！（执行 ./status.sh --rotate 或按 [7] 立即生成新入口）"
    else
      warn "当前入口是旧版本生成的（当时未保存加密副本），请执行 ./status.sh --rotate 或按 [7] 生成新链接。"
    fi
    if [[ "$mode_prompt" == "interactive" && -t 0 ]]; then
      printf "是否立即轮换生成新入口并推送通知？[Y/n]: "
      local yn
      read -r yn || return 0
      if [[ -z "$yn" || "${yn,,}" == "y" || "${yn,,}" == "yes" ]]; then
        action_rotate_entrypoint
      fi
    fi
  fi
}

action_rotate_entrypoint() {
  local res
  say "正在强制轮换管理页面入口并推送通知..."
  res="$(run_helper rotate-entrypoint --notify)"
  if [[ "$(json_eval "$res" "d.ok ? '1' : '0'")" != "1" ]]; then
    err "轮换失败：$(json_eval "$res" "d.error || 'helper_unavailable'")"
    return 1
  fi
  ok "管理页面入口已更新（旧链接已立即失效）！"
  printf "  最新后缀 : ${C_GREEN}%s${C_RESET}\n" "$(json_eval "$res" "d.entrypoint.path")"
  printf "  完整地址 : ${C_GREEN}%s${C_RESET}\n" "$(json_eval "$res" "d.entrypoint.fullUrl")"
  printf "  过期时间 : %s\n" "$(json_eval "$res" "d.entrypoint.expiresAt")"
  printf "\n${C_BOLD}通知推送结果：${C_RESET}\n"
  printf "%s\n" "$(json_eval "$res" "(d.notifyResults||[]).length ? d.notifyResults.map(r => '  ' + (r.ok ? '✔ ' : '✖ ') + r.provider + ': ' + (r.ok ? '推送成功' : ('失败 -> ' + r.error))).join('\n') : '  (未启用任何通知渠道)'")"
}

action_logs() {
  local mode
  mode="$(detect_mode)"
  say "最近 60 行 OmniWall 服务日志："
  if [[ "$mode" == "docker" ]]; then
    docker logs --tail 60 "$CONTAINER_NAME" 2>&1 || true
  elif [[ "$mode" == "systemd" ]]; then
    journalctl -u omniwall.service -n 60 --no-pager 2>&1 || true
  else
    warn "当前非容器/systemd 模式，无集中日志。"
  fi
}

action_rescue() {
  printf "\n${C_YELLOW}[急救工具箱 — 后台进不去时一键救援]${C_RESET}\n"
  printf "  [1] 清空所有 IP 限流与登录防爆破封禁（解决 429 无法登录）\n"
  printf "  [2] 临时关闭人机验证（解决 Turnstile / CAP 配置错误导致卡死）\n"
  printf "  [3] 重置 / 关闭管理员 2FA 双因素认证（解决验证器丢失）\n"
  printf "  [4] 全部执行（解封 IP + 关闭人机验证 + 关闭 2FA）\n"
  printf "  [0] 取消返回\n"
  printf "请选择 [1-4/0]: "
  local opt res
  read -r opt || return 0
  case "$opt" in
    1) res="$(run_helper unlock-security --clear-ratelimits)" ;;
    2) res="$(run_helper unlock-security --disable-captcha)"; action_restart ;;
    3) res="$(run_helper unlock-security --disable-2fa)" ;;
    4) res="$(run_helper unlock-security --clear-ratelimits --disable-captcha --disable-2fa)"; action_restart ;;
    *) say "已取消。"; return 0 ;;
  esac
  ok "急救操作完成：$(json_eval "$res" "(d.actions||[]).join(', ') || 'done'")"
}

action_update() {
  if [[ -x "$SCRIPT_DIR/install.sh" ]]; then
    "$SCRIPT_DIR/install.sh" --update
  else
    err "未找到可执行文件 $SCRIPT_DIR/install.sh"
  fi
}

action_cleanup_images() {
  if ! command -v docker >/dev/null 2>&1; then
    err "未安装 Docker。"
    return 1
  fi
  say "正在清理悬空 (<none>) Docker 镜像..."
  docker image prune -f
  ok "悬空镜像清理完成。"
}

interactive_loop() {
  while true; do
    render_dashboard
    printf "\n${C_BOLD}操作菜单（输入对应数字回车执行）：${C_RESET}\n"
    printf "  ${C_CYAN}[1]${C_RESET} 重启 OmniWall 服务          ${C_CYAN}[6]${C_RESET} 快速获取管理页面最新后缀\n"
    printf "  ${C_CYAN}[2]${C_RESET} 关闭 OmniWall 服务          ${C_CYAN}[7]${C_RESET} 立即轮换管理入口并推送通知\n"
    printf "  ${C_CYAN}[3]${C_RESET} 启动 OmniWall 服务          ${C_CYAN}[8]${C_RESET} 查看最近 60 行服务日志\n"
    printf "  ${C_CYAN}[4]${C_RESET} 重置服务（缓存/重建/清库）  ${C_CYAN}[9]${C_RESET} 安全急救箱（解封IP/关人机/关2FA）\n"
    printf "  ${C_CYAN}[5]${C_RESET} 快捷检查并测试消息通知渠道  ${C_CYAN}[10]${C_RESET} 一键更新 OmniWall\n"
    printf "  ${C_CYAN}[11]${C_RESET} 清理 Docker <none> 镜像    ${C_CYAN}[r]${C_RESET} 刷新状态面板    ${C_CYAN}[0]${C_RESET} 退出\n"
    printf "\n请输入指令: "
    local choice=""
    read -r choice || break
    printf "\n"
    case "${choice,,}" in
      1) action_restart ;;
      2) action_stop ;;
      3) action_start ;;
      4) action_reset ;;
      5) action_notify_check ask ;;
      6) action_show_entrypoint ;;
      7) action_rotate_entrypoint ;;
      8) action_logs ;;
      9) action_rescue ;;
      10) action_update ;;
      11) action_cleanup_images ;;
      r|"") continue ;;
      0|q|exit) ok "已退出 OmniWall 状态脚本 v${VERSION}。"; break ;;
      *) warn "无效选项：$choice" ;;
    esac
    printf "\n按回车键返回状态面板..."
    read -r _ || break
  done
}

main() {
  case "${1:-}" in
    "") interactive_loop ;;
    --summary) render_dashboard ;;
    --entrypoint) action_show_entrypoint noninteractive ;;
    --rotate) action_rotate_entrypoint ;;
    --notify-test) action_notify_check yes ;;
    -h|--help) usage ;;
    *) err "未知参数：$1"; usage; exit 1 ;;
  esac
}

main "$@"
