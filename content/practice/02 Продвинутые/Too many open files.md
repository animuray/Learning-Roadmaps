---
title: "Too many open files"
slug: too-many-open-files
order: 2
severity: high
minutes: 15
difficulty: Средне
tags: [ulimit, systemd, /proc]
summary: "Шлюз падает при старте с «Too many open files». ulimit в консоли поднят до 65535, но службе это не помогает."
---

# Too many open files

**Алерт `GatewayDown`, 19:45.** API-шлюз не поднимается после выкладки.

В новой версии шлюз при старте открывает соединения сразу ко всем бэкендам и прогревает файловый кеш. После выкладки служба падает: `OSError: [Errno 24] Too many open files`. Разработчик проверил: «`ulimit -n` на сервере — 65535, мы же поднимали в `/etc/security/limits.conf`». Не помогло.

**Что известно**

- Служба `inc-gateway`, проверка: `http://127.0.0.1:9262/health`.
- Шлюзу нужно около 300 открытых файлов. С запасом лимит должен быть не меньше **4096**.

## Лаборатория

```bash lib
inc_unit() { systemctl stop "$1" 2>/dev/null; systemctl reset-failed "$1" 2>/dev/null; true; }
```

### Поднять шлюз

Служба `inc-gateway` работает, у её процесса лимит открытых файлов не меньше 4096.

```bash setup
inc_unit inc-gateway
rm -rf /etc/systemd/system/inc-gateway.service.d /opt/inc-gateway
mkdir -p /opt/inc-gateway/cache
for i in $(seq 1 300); do echo "item $i" > /opt/inc-gateway/cache/$i.json; done
cat > /opt/inc-gateway/app.py <<'EOF'
import os, resource, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
print(f"gateway starting, open files limit {soft}", flush=True)
files = []
try:
    for name in sorted(os.listdir("/opt/inc-gateway/cache")):
        files.append(open(os.path.join("/opt/inc-gateway/cache", name)))
except OSError as e:
    print(f"FATAL: {e}", file=sys.stderr); sys.exit(1)
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(f"gateway ok, cache files open: {len(files)}\n".encode())
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 9262), H).serve_forever()
EOF
grep -q 'inc-gateway' /etc/security/limits.conf || printf '# inc-gateway: больше файлов\n*    soft    nofile    65535\n*    hard    nofile    65535\n' >> /etc/security/limits.conf
cat > /etc/systemd/system/inc-gateway.service <<'EOF'
[Unit]
Description=API gateway

[Service]
ExecStart=/usr/bin/python3 /opt/inc-gateway/app.py
DynamicUser=yes
Restart=on-failure
RestartSec=2
LimitNOFILE=256

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q inc-gateway
systemctl start inc-gateway >/dev/null 2>&1; true
```

```bash check
[ "$(systemctl is-active inc-gateway)" = active ] || fail "Служба inc-gateway не работает"
pid=$(systemctl show -p MainPID --value inc-gateway)
lim=$(awk '/Max open files/ {print $4}' /proc/$pid/limits)
[ "$lim" = unlimited ] || [ "$lim" -ge 4096 ] || fail "У процесса шлюза лимит открытых файлов $lim"
r=$(curl -s --max-time 3 127.0.0.1:9262/health)
[ "$r" = "gateway ok, cache files open: 300" ] || fail "Шлюз не отвечает на /health: ${r:-нет ответа}"
ok "шлюз работает, лимит открытых файлов $lim"
```

```text hint
1. В журнале службы видно, какой лимит получил процесс при старте. Сравнить с тем, что показывает команда лимитов в вашей консоли.
2. Разобраться, откуда берут лимиты процессы, запущенные systemd, а откуда — пользовательские сессии (вход по SSH). Посмотреть итоговый юнит службы.
3. Задать лимит в настройках службы через drop-in, перечитать конфигурацию и перезапустить. Проверить лимит у работающего процесса.
```

```bash solution
journalctl -u inc-gateway -n 4 --no-pager
ulimit -n
systemctl show -p LimitNOFILE inc-gateway
systemctl cat inc-gateway | grep -i limit
sudo mkdir -p /etc/systemd/system/inc-gateway.service.d
printf '[Service]\nLimitNOFILE=65535\n' | sudo tee /etc/systemd/system/inc-gateway.service.d/limits.conf >/dev/null
sudo systemctl daemon-reload
sudo systemctl reset-failed inc-gateway
sudo systemctl restart inc-gateway
sleep 1
grep 'open files' /proc/$(systemctl show -p MainPID --value inc-gateway)/limits
curl -s 127.0.0.1:9262/health
```

```text review
Причина: службе в юните задан `LimitNOFILE=256`, а шлюзу нужно больше 300 дескрипторов (300 файлов кеша плюс stdin, stdout, сокеты).

- `/etc/security/limits.conf` применяет **PAM** при входе пользователя (SSH, `su`, `login`). Службы systemd через PAM не проходят — им лимиты задаёт юнит (`LimitNOFILE=`) или `DefaultLimitNOFILE=` в `/etc/systemd/system.conf`. Поэтому `ulimit -n` в консоли показывает 65535, а у службы — 256.
- Проверять лимит нужно **у работающего процесса**: `cat /proc/<PID>/limits`. Посмотреть, сколько он открыл: `ls /proc/<PID>/fd | wc -l` или `lsof -p <PID>`.
- Дескриптор — это не только файл: каждое TCP-соединение, pipe, eventfd тоже. Высоконагруженный прокси на 10 000 соединений упрётся в лимит, даже не открыв ни одного файла.
- Ещё есть системный лимит на все процессы — `fs.file-max` (`/proc/sys/fs/file-nr` показывает, сколько занято).
- В Docker — `--ulimit nofile=65535:65535` или `ulimits:` в compose. В Kubernetes лимит берётся из настроек container runtime на узле.
```
