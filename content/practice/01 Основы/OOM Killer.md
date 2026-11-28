---
title: "OOM Killer"
slug: oom-killer
order: 5
severity: high
minutes: 15
difficulty: Средне
tags: [память, cgroups, dmesg, systemd]
summary: "Сервис кеша перезапускается каждые несколько секунд без единой ошибки в своём логе. Его убивает ядро."
---

# OOM Killer

**Алерт `ServiceFlapping`, 09:15.** Служба `inc-cache` перезапустилась больше 50 раз за 10 минут.

Вчера аналитики попросили увеличить кеш прогрева до 100 МБ, чтобы ускорить главную страницу. Изменение выкатили вечером. В логе самого приложения последняя строка — «warming cache…», ни одной ошибки.

**Что известно**

- Служба `inc-cache`, конфиг `/etc/inc-cache.conf`, проверка: `http://127.0.0.1:9215/`.
- Размер кеша — требование бизнеса, его не уменьшаем. Ограничение памяти для службы должно остаться: сервер общий.

## Лаборатория

```bash lib
inc_unit() { systemctl stop "$1" 2>/dev/null; systemctl reset-failed "$1" 2>/dev/null; true; }
```

### Остановить перезапуски

Служба `inc-cache` работает стабильно с кешем 100 МБ, ограничение памяти у неё есть, но кешу его хватает.

```bash setup
inc_unit inc-cache
rm -rf /etc/systemd/system/inc-cache.service.d
mkdir -p /opt/inc-cache
cat > /opt/inc-cache/app.py <<'EOF'
import configparser
from http.server import BaseHTTPRequestHandler, HTTPServer
cfg = configparser.ConfigParser(); cfg.read("/etc/inc-cache.conf")
mb = cfg.getint("cache", "size_mb")
print(f"warming cache: {mb} MB", flush=True)
cache = b"x" * (mb << 20)
print("cache ready", flush=True)
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(f"cache warm: {len(cache) >> 20} MB\n".encode())
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 9215), H).serve_forever()
EOF
printf '[cache]\nsize_mb = 100\n' > /etc/inc-cache.conf
cat > /etc/systemd/system/inc-cache.service <<'EOF'
[Unit]
Description=Page cache
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/bin/python3 /opt/inc-cache/app.py
Restart=always
RestartSec=2
MemoryMax=64M
MemorySwapMax=0

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q inc-cache
systemctl restart inc-cache
```

```bash check
[ "$(sed -n 's/^\s*size_mb\s*=\s*//p' /etc/inc-cache.conf)" = 100 ] || fail "Размер кеша в конфиге — не 100 МБ"
max=$(systemctl show -p MemoryMax --value inc-cache)
[ "$max" != infinity ] || fail "У службы больше нет ограничения памяти"
[ "$max" -le $((1024 * 1024 * 1024)) ] || fail "Ограничение памяти больше 1 ГБ — это уже не ограничение"
[ "$(systemctl is-active inc-cache)" = active ] || fail "Служба inc-cache не работает"
p1=$(systemctl show -p MainPID --value inc-cache); n1=$(systemctl show -p NRestarts --value inc-cache)
sleep 5
p2=$(systemctl show -p MainPID --value inc-cache); n2=$(systemctl show -p NRestarts --value inc-cache)
[ "$p1" = "$p2" ] && [ "$n1" = "$n2" ] || fail "Служба продолжает перезапускаться"
r=$(curl -s --max-time 3 127.0.0.1:9215/)
[ "$r" = "cache warm: 100 MB" ] || fail "Кеш не прогрелся: ${r:-нет ответа}"
ok "inc-cache работает стабильно: $r, MemoryMax = $((max / 1024 / 1024)) МБ"
```

```text hint
1. Посмотреть статус службы: с каким результатом завершается процесс. Если приложение ничего не пишет перед смертью — значит, его убили снаружи. Поискать в журнале ядра, кто и почему.
2. Сравнить, сколько памяти нужно процессу под кеш (плюс сам интерпретатор), и какое ограничение задано службе.
3. Поднять ограничение с запасом через drop-in, перечитать конфигурацию и перезапустить службу.
```

```bash solution
systemctl status inc-cache --no-pager | head -8
sudo journalctl -k -n 20 --no-pager | grep -i -E 'oom|killed' | tail -3
systemctl show -p MemoryMax -p MemoryPeak inc-cache
sudo mkdir -p /etc/systemd/system/inc-cache.service.d
printf '[Service]\nMemoryMax=256M\n' | sudo tee /etc/systemd/system/inc-cache.service.d/memory.conf >/dev/null
sudo systemctl daemon-reload
sudo systemctl restart inc-cache
sleep 3
curl -s 127.0.0.1:9215/
```

```text review
Причина: служба ограничена `MemoryMax=64M`, а кеш теперь 100 МБ плюс около 10 МБ на сам Python. Как только процесс превышает лимит cgroup, ядро вызывает OOM killer **внутри этой cgroup** и убивает процесс сигналом `SIGKILL`. Приложение ничего не успевает записать.

- Признаки: в статусе `status=9/KILL` и `Result: oom-kill`, в журнале ядра (`journalctl -k`, `dmesg`) — `Memory cgroup out of memory: Killed process ... (python3)`.
- Лимит — защита общего сервера, убирать его (`MemoryMax=infinity`) нельзя. Правильно — посчитать потребность с запасом 30–50% и задать лимит через drop-in.
- `MemoryHigh=` — мягкий порог: при его превышении ядро начинает активно отбирать память у службы, но не убивает её. Пара `MemoryHigh` + `MemoryMax` даёт время заметить рост.
- В Kubernetes то же самое: превышение `resources.limits.memory` даёт `OOMKilled` в `kubectl describe pod` и `Last State: Terminated, Reason: OOMKilled`.
- Если OOM убивает процессы на всём сервере (не в cgroup), в логе будет `Out of memory: Killed process` — тогда смотрят, кто съел память, и `oom_score_adj` важных процессов.
```

```text notes
MemoryMax=infinity => Ограничение памяти снимали совсем — на общем сервере одна служба сможет забрать всю память.
(sed|tee|echo|printf)[^\n]*size_mb => Меняли размер кеша — по условию он нужен бизнесу, менять нужно ограничение службы.
```
