---
title: 在共享 Linux 服务器上部署专属 Mihomo 代理
date: 2026-12-16 20:44:20
categories:
  - Engineering
tags:
  - Linux
  - Docker
  - Clash
  - Proxy
  - Networking
---

在团队共用的 Linux 服务器上跑开发、拉依赖或使用 AI 编程助手（如 [Codex CLI](https://github.com/openai/codex)），一个稳定、隔离且省心的个人代理几乎是刚需。

过去我一直在 Docker 容器里跑 [`Xray-core`](https://github.com/XTLS/Xray-core)，但每次机场节点变动都得重新折腾一遍配置。最近把整套方案迁移到了 **Docker + [Mihomo](https://github.com/MetaCubeX/mihomo)（原 Clash.Meta）+ [MetaCubeXD](https://github.com/MetaCubeX/metacubexd) Web 面板**，彻底告别手动维护配置，这里把完整部署脚本、安全边界与实战中踩过的真实坑整理成记录。

## 一、为什么从 Xray-core 迁移到 Mihomo？

以前在共享服务器上用 Docker 跑 `Xray-core`（监听 `127.0.0.1:10809`），流程是这样的：

1. 在本地 Windows 的 [`v2rayN`](https://github.com/2dust/v2rayN) 客户端更新机场订阅；
2. 选一个节点导出配置，再手工改写成适配 `Xray-core` 的 `config.json`；
3. 传到服务器覆盖配置并重启容器。

节点稳定时还好，一旦机场换域名、节点失效或需要切换地区，整套人工搬运就非常繁琐；而且单节点挂掉时，服务器上的 `git` / `curl` / Agent 会直接卡死超时。

对比两套方案在**共享服务器客户端场景**下的实际差异：

| 维度 | 之前的 `Xray-core` 容器 | 现在的 `Mihomo` 容器 |
|---|---|---|
| **订阅更新** | 原生不支持订阅链接，每次需从 v2rayN 手动导出改写 `config.json` | 通过 `proxy-providers` 定时自动拉取机场 Clash YAML 订阅，写一次配置后免维护 |
| **节点切换与容灾** | 写死单节点，挂了就断流，必须改配置重启容器 | 支持 `url-test` 自动测速择优 + `select` 分组随时在 Web 面板一键切换 |
| **端口/规则与节点解耦** | 节点和本地监听混在同一份 `config.json` 里 | 自己只维护一份约 40 行的极简 `config.yaml`，机场下发的节点单独缓存在 `providers/` 中，更新订阅不会覆盖本地安全设置 |
| **可视化管理** | 无内置面板 | 内置 RESTful API + MetaCubeXD Web 面板，SSH 端口转发即可在本地浏览器测速、切节点、看实时流量 |

> **适用边界**：`Xray-core` 在 VPS 自建服务端与前沿抗审查协议（VLESS / REALITY / XHTTP）上依然是绝对主力；但在**共享服务器接入机场订阅的客户端场景**下，Mihomo 的免维护优势非常明显。

> **前提确认**：[`proxy-providers`](https://wiki.metacubex.one/config/proxy-providers/) 需要机场支持返回 Clash YAML 格式。很多机场的订阅链接其实**按 `User-Agent` 自动识别格式**——默认 UA 返回 V2Ray Base64 节点列表，带上 `User-Agent: clash.meta` 就会直接返回完整的 Clash YAML。可以先用 `curl -fsSL -A "clash.meta" "<SUB_URL>" | head` 验证。

## 二、共享服务器部署的安全原则

多人共用一台 Linux 机器，部署个人代理有三条底线：

1. **端口严禁暴露到 `0.0.0.0`**：Docker `-p` 必须显式写 `127.0.0.1:<冷门端口>:<容器端口>`，避开默认 `7890` / `9090`，杜绝公网与局域网访问。
   - **同机信任边界说明**：`127.0.0.1` 只隔离外部网络，同机其他登录用户理论上仍可访问本地回环端口。如果同机环境不可信，可在 Mihomo 配置中加上 `authentication: ["user:pass"]` 并在代理 URL 中带上账密；如果同机成员可信，省去代理端口账密可避免部分 CLI / 子客户端的代理认证兼容问题。
2. **文件权限全部锁到仅本人可读**：脚本设为 `700`，配置目录设为 `700`，含订阅链接和密钥的 `config.yaml` 以及存有各类 Token 的 `~/.bashrc` 均设为 `600`，防止同机其他用户读取。
3. **控制面板强制配置密钥（`secret`）**：即使同机其他用户扫到面板端口，没有密钥也无法查看或修改任何节点配置。

## 三、完整部署流程（单文件一键脚本）

### 第 1 步：确认端口未被占用并创建 `~/start-mihomo.sh`

共享服务器上先确认要用的端口没被同机他人占用：

```bash
ss -tln | grep -E '27890|29090' || echo "端口空闲"
```

接着把配置生成和容器启动合在一个脚本里，容器名按 `$USER` 隔离（避免多人共用宿主机 Docker 时 `docker rm -f` 误删他人容器）：

```bash
#!/usr/bin/env bash
set -euo pipefail

# ================= 按需修改这里 =================
# 建议用 openssl rand -hex 16 生成密钥，避免包含 " 或 \ 字符
UI_SECRET='REPLACE_WITH_STRONG_PANEL_SECRET'   # Web 面板登录密钥
PROXY_PORT="27890"                             # 宿主机代理端口（HTTP + SOCKS5）
UI_PORT="29090"                                # 宿主机面板端口
DATA_DIR="$HOME/mihomo"                        # 配置与订阅缓存目录
CONTAINER_NAME="mihomo-${USER:-$(id -un)}"     # 按用户名区分容器名，防同机冲突
SUB_URL='REPLACE_WITH_YOUR_SUBSCRIPTION_URL'   # 你的机场订阅链接
# ================================================

if [[ "$UI_SECRET" == REPLACE_* || "$SUB_URL" == REPLACE_* ]]; then
  echo "请先修改脚本顶部的 UI_SECRET 和 SUB_URL！" >&2
  exit 1
fi

mkdir -p "$DATA_DIR"
chmod 700 "$DATA_DIR"

cat > "$DATA_DIR/config.yaml" <<EOF
mixed-port: 7890
allow-lan: true          # 容器内必须为 true 才能接收 Docker 端口转发；宿主机由 127.0.0.1 隔离
bind-address: "*"

profile:
  store-selected: true   # 重启容器后记住面板中手动选中的节点

external-controller: 0.0.0.0:9090
secret: "${UI_SECRET}"
external-ui: ui
external-ui-url: "https://github.com/MetaCubeX/metacubexd/archive/refs/heads/gh-pages.zip"

proxy-providers:
  airport:
    type: http
    url: "${SUB_URL}"
    path: ./providers/airport.yaml
    interval: 21600      # 每 6 小时自动更新一次订阅
    header:
      User-Agent:
        - "clash.meta"   # 关键：触发机场返回 Clash YAML
    health-check:
      enable: true
      url: https://www.gstatic.com/generate_204
      interval: 300

proxy-groups:
  - name: PROXY
    type: select         # 可在面板手动锁定任意节点，默认挂在 AUTO
    proxies:
      - AUTO
    use:
      - airport

  - name: AUTO
    type: url-test
    use:
      - airport
    url: https://www.gstatic.com/generate_204
    interval: 300
    tolerance: 50

rules:
  - GEOIP,PRIVATE,DIRECT,no-resolve
  - GEOIP,CN,DIRECT
  - MATCH,PROXY
EOF

chmod 600 "$DATA_DIR/config.yaml"

docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  -p "127.0.0.1:${PROXY_PORT}:7890" \
  -p "127.0.0.1:${UI_PORT}:9090" \
  -v "${DATA_DIR}:/root/.config/mihomo" \
  metacubex/mihomo:latest

echo ""
echo "Mihomo 已启动！"
echo "1. 代理地址: http://127.0.0.1:${PROXY_PORT}"
echo "2. 打开面板（在本地电脑建 SSH 隧道，或在 VS Code Ports 转发 ${UI_PORT}）:"
echo "   ssh -L ${UI_PORT}:127.0.0.1:${UI_PORT} <user>@<server>"
echo "   浏览器访问: http://localhost:${UI_PORT}/ui"
echo "   Endpoint URL 填: http://localhost:${UI_PORT}"
```

> **安全细节**：为什么不用 `curl -o config.yaml "<SUB_URL>"` 直接拿机场下发的完整 YAML？因为机场原始 YAML 可能自带无密钥的 `external-controller`、不可控的 `dns` / `tun` / 外部规则，且每次覆盖更新都会冲掉你的本地安全设置；用 `proxy-providers` 时，Mihomo **只提取其中的 `proxies:` 节点列表**，监听端口、面板密钥和规则完全由你自己的极简配置掌控。

### 第 2 步：设权限并启动

```bash
chmod 700 ~/start-mihomo.sh
bash ~/start-mihomo.sh

# 查看日志确认订阅拉取成功、监听正常
docker logs --tail 30 "mihomo-${USER}"
```

> **首次启动提示**：`GEOIP,CN,DIRECT` 规则需要 [`geoip.metadb`](https://github.com/MetaCubeX/meta-rules-dat)。如果服务器首次启动时无法直连下载 `geoip.metadb` 导致日志报错，可以先将 `GEOIP,CN,DIRECT` 暂时注释掉（只留 `GEOIP,PRIVATE,DIRECT,no-resolve` 和 `MATCH,PROXY`），或者手动将 `geoip.metadb` 放到 `~/mihomo/` 中再启动。

### 第 3 步：配置 `~/.bashrc` 代理环境变量

建议同时导出**小写和大写** 6 个环境变量（部分 Rust / Node / Python 工具只认其中一种大小写）；不建议全局导出 `ALL_PROXY=socks5h://...`，因为部分未安装 `PySocks` 的 Python `requests` 环境会直接报错，常规开发走 HTTP 代理即可：

```bash
cat >> ~/.bashrc <<'EOF'

# proxy
export http_proxy="http://127.0.0.1:27890"
export https_proxy="http://127.0.0.1:27890"
export HTTP_PROXY="$http_proxy"
export HTTPS_PROXY="$https_proxy"
export no_proxy="localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,.local,.internal"
export NO_PROXY="$no_proxy"
EOF

chmod 600 ~/.bashrc
source ~/.bashrc
```

### 第 4 步：通过本地端口转发打开 Web 面板

1. 在本地终端运行 `ssh -L 29090:127.0.0.1:29090 <user>@<server>`（如果用 VS Code Remote-SSH，直接在底部 `Ports` 面板添加 `29090` 端口转发更省事）。
2. 本地浏览器打开 `http://localhost:29090/ui`（如果服务器首次启动时直连 GitHub 超时导致 `/ui` 静态文件没下下来，直接在本地浏览器打开在线面板 [https://metacubexd.pages.dev](https://metacubexd.pages.dev) 或 [https://d.metacubex.one](https://d.metacubex.one) 效果完全一样，纯前端只连本地转发端口）。
3. 填入 **Endpoint URL**：`http://localhost:29090` 和你设置的 `UI_SECRET`，登录即可在 `PROXY` 分组测速、手动切节点、一键刷新订阅、查看实时连接。

### 第 5 步：停用旧的 Xray 容器

确认新代理测试通过（`curl -I -m 8 https://www.google.com` 返回 `200`）后，关闭旧容器并取消其开机自启：

```bash
# 将 my-xray 替换为你的旧 Xray 容器名
docker update --restart=no my-xray && docker stop my-xray
```

## 四、附：通用网络环境自测脚本 `check-net`

为了每次排查代理或网络不用重复手敲命令，可以把下面脚本保存到 `~/.local/bin/check-net`（`chmod 755`，若 `~/.local/bin` 不在 `PATH` 中可在 `~/.bashrc` 补充 `export PATH="$HOME/.local/bin:$PATH"`），随时运行 `check-net` 一键自检（自动对代理 URL 中的账密脱敏）：

```bash
#!/usr/bin/env bash
set -u

mask_secret() {
  sed -E 's#(https?|socks5h?)://[^:@/]+:[^@/]+@#\1://***:***@#g'
}

echo "=== 1. 接口与路由 ==="
ip -4 -brief addr show 2>/dev/null || ip addr
echo "--- Default Route ---"
ip route show default 2>/dev/null || true

echo ""
echo "=== 2. DNS 配置与解析 ==="
grep -E '^\s*nameserver' /etc/resolv.conf 2>/dev/null || echo "(无 nameserver)"
if getent hosts github.com >/dev/null 2>&1; then
  echo "[OK]   本地 DNS 解析 github.com -> $(getent hosts github.com | awk 'NR==1{print $1}')"
else
  echo "[FAIL] 本地 DNS 无法解析 github.com"
fi

echo ""
echo "=== 3. 代理环境变量 ==="
proxy_vars=$(env | grep -iE '^(http|https|all|ftp|no)_proxy=' | sort | mask_secret)
if [[ -n "$proxy_vars" ]]; then
  echo "$proxy_vars"
else
  echo "(未设置代理环境变量)"
fi

echo ""
echo "=== 4. 连通性测试 ==="
test_url() {
  local label="$1"
  local url="$2"
  shift 2
  local out
  if out=$(curl -fsS -o /dev/null -m 5 -w "HTTP %{http_code} (%{time_total}s)" "$@" "$url" 2>&1); then
    printf "[OK]   %-24s -> %s\n" "$label" "$out"
  else
    printf "[FAIL] %-24s -> %s\n" "$label" "$out"
  fi
}

test_url "直连 Baidu (noproxy)" "https://www.baidu.com" --noproxy '*'
test_url "默认环境 Baidu"        "https://www.baidu.com"
test_url "默认环境 GitHub"       "https://github.com"
test_url "默认环境 Google"       "https://www.google.com"
```

## 五、实战中踩过的 4 个真实坑（已验证根因与解法）

下面每一条都是本次部署与联调中**真实触发、通过日志或系统状态直接定位并验证解决**的坑：

### 坑 1：`chmod ~/mihomo` 报“不允许的操作”

- **原因**：之前 `docker run -v ~/mihomo:...` 时宿主机目录尚未创建，Docker 守护进程以 `root:root` 自动建出了该目录，导致普通用户无权修改权限。
- **解决**：`sudo chown -R "$USER:$USER" ~/mihomo`（若无 sudo，换一个新的 `DATA_DIR` 并在 `docker run` 前先 `mkdir`）。

### 坑 2：`curl` 测代理报 `Recv failure: 连接被对方重置`

- **定位**：看 `docker logs "mihomo-${USER}"`，发现输出的是 `Mixed(http+socks) proxy listening at: 127.0.0.1:7890`。
- **原因**：`allow-lan: false` 会让 Mihomo 只监听**容器内部**的 `lo` 网卡（`127.0.0.1`），而 Docker 端口转发是经由网桥（`172.17.0.1`）把流量送到容器的 `eth0`，结果无进程监听直接重置连接。
- **解决**：容器内改为 `allow-lan: true` + `bind-address: "*"`，宿主机侧依然靠 `-p 127.0.0.1:27890:7890` 保证仅本机可访问。

### 坑 3：Web 面板能打开，但输入密钥后报 `Backend unreachable`

- **定位**：浏览器按 `F12` 看 Console，发现请求发往了 `GET http://127.0.0.1:9090/version net::ERR_CONNECTION_REFUSED`。
- **原因**：MetaCubeXD 登录框默认连的是 `9090` 端口，而不是本地转发出来的 `29090`。
- **解决**：在 Endpoint URL 输入框中显式填写与浏览器地址栏一致的 `http://localhost:29090`（注意不要带 `/ui`）。

### 坑 4：`curl` 全通，但 Codex CLI 一直 `Reconnecting` 且报 `codex_apps` MCP 失败

- **定位**：通过检查进程真实环境变量抓到真凶：
  ```bash
  for p in $(pgrep -u "$USER" -x codex); do
    echo "=== PID $p ==="; tr '\0' '\n' < "/proc/$p/environ" | grep -i proxy
  done
  ```
  发现后台还有多个常驻的 `codex app-server` 旧进程，手里依然攥着早已停掉的旧代理 `http://127.0.0.1:10809`。
- **原因（叠加因素）**：
  1. **环境变量启动时继承 + 远端守护进程残留**：`source ~/.bashrc` 只影响当前终端，重启本地 VS Code 窗口也不会杀死服务器上的远端守护进程；新开的 `codex` 复用了活着的旧 `app-server` 套接字。
  2. **版本错配与客户端修复**：`codex doctor` 显示前台 CLI（`0.177.3`）与后台 `app-server`（`0.178.0`）版本不一致；查阅官方 [Codex Releases](https://github.com/openai/codex/releases)（`rust-v0.178.0`）确认该版本升级了 `rmcp`（`#67359`）并改进了 WebSocket 重连逻辑（`#67023`、`#67060`）。
- **解决**：用 `pkill -u "$USER" -x codex`（带 `-u "$USER"` 确保不影响同机其他用户）清掉旧守护进程，并将 Codex CLI 升级到 `0.178.0`，之后 HTTP、WebSocket（`HTTP 101`）与多节点切换全部恢复正常。

## 六、常用运维速查

```bash
# 查看 Mihomo 实时流量与当前走的节点
docker logs -f --tail 20 "mihomo-${USER}"

# 临时停用 / 恢复代理容器
docker stop "mihomo-${USER}"
docker start "mihomo-${USER}"

# 宿主机排查当前连着 27890 的进程（加 sudo 可看同机其他用户）
ss -tnp | grep 27890

# 修改 ~/.bashrc 代理后，清理自己名下的旧后台守护进程
pkill -u "$USER" -x codex
```

## 参考链接

- [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo) — Mihomo（原 Clash.Meta）代理内核源码仓库
- [Mihomo 官方文档（Wiki）](https://wiki.metacubex.one/) & [`proxy-providers` 配置规范](https://wiki.metacubex.one/config/proxy-providers/)
- [Docker Hub: `metacubex/mihomo`](https://hub.docker.com/r/metacubex/mihomo) — 官方多架构 Docker 镜像
- [MetaCubeX/metacubexd](https://github.com/MetaCubeX/metacubexd) — MetaCubeXD Web 控制面板（在线版：[metacubexd.pages.dev](https://metacubexd.pages.dev) / [d.metacubex.one](https://d.metacubex.one)）
- [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat) — `geoip.metadb` 等规则数据库发布仓库
- [XTLS/Xray-core](https://github.com/XTLS/Xray-core) & [2dust/v2rayN](https://github.com/2dust/v2rayN) — 原方案核心与客户端仓库
- [openai/codex](https://github.com/openai/codex) — Codex CLI 仓库与 [Releases](https://github.com/openai/codex/releases)
