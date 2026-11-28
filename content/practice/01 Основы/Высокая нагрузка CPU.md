---
title: "Высокая нагрузка CPU"
slug: high-cpu
order: 4
severity: medium
minutes: 10
difficulty: Легко
tags: [top, ps, systemd]
summary: "Сервер тормозит, загрузка процессора под потолком. Виновник — служба, которую нельзя просто убить: она вернётся."
---

# Высокая нагрузка CPU

**Алерт `HighCPU`, 16:30.** Загрузка CPU выше 90% уже 15 минут. Сайт отвечает медленно, SSH «подлипает».

Днём выкатили новую версию сервиса превью картинок — в конфиге «ускорили опрос очереди». Перезапуск сервиса не помогает: через секунду всё снова под потолком.

**Что известно**

- Сервис превью — служба `inc-thumbs`, конфиг `/etc/inc-thumbs.conf`.
- Сервис должен продолжать работать: превью нужны каталогу.

## Лаборатория

```bash lib
inc_unit() { systemctl stop "$1" 2>/dev/null; systemctl reset-failed "$1" 2>/dev/null; true; }
```

### Найти и унять процесс

Служба `inc-thumbs` работает, но процессор почти не занимает. Очередь опрашивается не чаще раза в секунду.

```bash setup
inc_unit inc-thumbs
mkdir -p /opt/inc-thumbs /var/spool/inc-thumbs
cat > /opt/inc-thumbs/worker.py <<'EOF'
import configparser, os, time
cfg = configparser.ConfigParser(); cfg.read("/etc/inc-thumbs.conf")
interval = cfg.getfloat("queue", "poll_interval")
print(f"thumbs worker started, poll_interval={interval}", flush=True)
while True:
    for name in os.listdir("/var/spool/inc-thumbs"):
        pass
    time.sleep(interval)
EOF
cat > /etc/inc-thumbs.conf <<'EOF'
[queue]
# как часто проверять очередь, секунды
poll_interval = 0
EOF
cat > /etc/systemd/system/inc-thumbs.service <<'EOF'
[Unit]
Description=Thumbnail worker

[Service]
ExecStart=/usr/bin/python3 /opt/inc-thumbs/worker.py
Restart=always
RestartSec=1
CPUQuota=60%

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q inc-thumbs
systemctl restart inc-thumbs
```

```bash check
[ "$(systemctl is-active inc-thumbs)" = active ] || fail "Служба inc-thumbs не работает — превью не создаются"
[ "$(systemctl is-enabled inc-thumbs 2>/dev/null)" = enabled ] || fail "Служба inc-thumbs выключена из автозапуска"
iv=$(sed -n 's/^\s*poll_interval\s*=\s*//p' /etc/inc-thumbs.conf | tail -1)
awk -v v="$iv" 'BEGIN { exit !(v + 0 >= 1) }' || fail "Очередь опрашивается чаще раза в секунду (poll_interval = ${iv:-не задан})"
a=$(systemctl show -p CPUUsageNSec --value inc-thumbs); sleep 3; b=$(systemctl show -p CPUUsageNSec --value inc-thumbs)
used=$(( (b - a) / 30000000 ))
[ "$used" -lt 10 ] || fail "Служба по-прежнему занимает около ${used}% CPU"
ok "inc-thumbs работает и занимает ${used}% CPU (poll_interval = $iv)"
```

```text hint
1. Найти, какой процесс съедает процессор, и к какой службе он относится.
2. Убитый процесс вернётся: служба перезапускается сама. Нужно понять, почему он крутится вхолостую — посмотреть код и конфиг, что изменилось.
3. Исправить настройку и перезапустить службу, затем убедиться, что нагрузка ушла.
```

```bash solution
top -b -n 1 -o %CPU | head -12
ps -eo pid,user,%cpu,cmd --sort=-%cpu | head -5
pid=$(ps -eo pid,cmd --sort=-%cpu | awk '/worker.py/ {print $1; exit}')
systemctl status "$pid" --no-pager | head -3
systemctl cat inc-thumbs
cat /etc/inc-thumbs.conf
sudo sed -i 's/^poll_interval = 0$/poll_interval = 2/' /etc/inc-thumbs.conf
sudo systemctl restart inc-thumbs
sleep 3
top -b -n 1 -o %CPU | head -10
```

```text review
Причина: `poll_interval = 0` — воркер проверяет каталог очереди без пауз (`time.sleep(0)`), это busy loop. Процесс всё время в состоянии `R` и съедает целое ядро. Лимит `CPUQuota=60%` из юнита не даёт ему забрать больше.

- `top` (клавиша `P` — сортировка по CPU) или `ps -eo pid,%cpu,cmd --sort=-%cpu` показывают виновника. `systemctl status <PID>` говорит, к какой службе он относится.
- `kill` здесь бесполезен: у службы `Restart=always`, она вернётся через секунду с тем же конфигом.
- В `top` смотрите `us` (код приложения), `sy` (ядро — частые системные вызовы, как здесь `listdir`), `wa` (ожидание диска). Высокий `wa` — не нагрузка на CPU, а медленный диск.
- `CPUQuota=` в юните — хорошая страховка: даже сломанный сервис не положит весь сервер. Посмотреть потребление по службам: `systemd-cgtop`.
- Опрос очереди в цикле — антипаттерн. Надёжнее блокирующее ожидание (inotify, `BLPOP` в Redis, подписка в брокере), тогда процесс спит, пока нет работы.
```

```text notes
kill\s => Процесс убивали — у службы Restart=always, она возвращается. Чинить нужно причину в конфиге.
```
