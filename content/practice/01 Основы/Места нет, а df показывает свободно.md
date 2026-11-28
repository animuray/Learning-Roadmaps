---
title: "Места нет, а df показывает свободно"
slug: inodes
order: 10
severity: high
minutes: 15
difficulty: Средне
tags: [inode, df, find, cron]
summary: "Пользователи не могут войти — «No space left on device», хотя df показывает почти пустой раздел."
---

# Места нет, а df показывает свободно

**Алерт `LoginErrors`, 10:05.** 100% попыток входа заканчиваются ошибкой 500.

В логе сервиса входа: `cannot create session: [Errno 28] No space left on device`. Дежурный посмотрел `df -h` — на разделе с сессиями занято меньше 10%. «Места полно, это баг в приложении», — написал он в чат и ушёл спать.

**Что известно**

- Сервис входа — служба `inc-sessions`, `http://127.0.0.1:9216/login`. Сессии — файлы в `/srv/inc-sess/sessions/` (отдельный раздел).
- Сессия живёт сутки. Файлы сессий старше двух дней не нужны. Сессии за последние сутки удалять нельзя — пользователей выкинет из аккаунтов.

## Лаборатория

```bash lib
# inc_loop точка_монтирования размер_МБ [inode] — отдельный маленький раздел (файл-образ ext4)
inc_loop() {
  local mp=$1 img=/var/lib/inc-disks/$(basename "$1").img
  while mountpoint -q "$mp"; do umount -l "$mp" || break; done
  mkdir -p /var/lib/inc-disks "$mp"; rm -f "$img"
  truncate -s "${2}M" "$img"
  mkfs.ext4 -q -F -m 0 ${3:+-N $3} "$img"
  mount -o loop "$img" "$mp"
}
```

### Вернуть вход и не допустить повтора

Вход на `/login` работает, свежие сессии на месте, занято не больше половины inode раздела, а старые сессии будут удаляться автоматически.

```bash setup
systemctl stop inc-sessions 2>/dev/null; systemctl reset-failed inc-sessions 2>/dev/null
rm -f /etc/cron.d/*inc-sess* /etc/tmpfiles.d/*inc-sess*
for u in root student; do crontab -u $u -l 2>/dev/null | grep -v inc-sess | crontab -u $u - 2>/dev/null; done
inc_loop /srv/inc-sess 64 4096
s=/srv/inc-sess/sessions
mkdir -p $s && chmod 1777 $s
name() { printf 'sess_%08x' $(( ($1 * 2654435761) % 4294967296 )); }
: > /var/lib/inc-disks/sess-recent.txt
for i in $(seq 1 40); do n=$(name $i); echo "user=$i" > $s/$n; echo $n >> /var/lib/inc-disks/sess-recent.txt; done
i=41; while [ $i -lt 20000 ] && : 2>/dev/null > $s/$(name $i); do i=$((i + 1)); done
find $s -type f -newer /var/lib/inc-disks/sess-recent.txt -exec touch -d '5 days ago' {} +
mkdir -p /opt/inc-sessions
cat > /opt/inc-sessions/app.py <<'EOF'
import os, secrets
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            path = f"/srv/inc-sess/sessions/sess_{secrets.token_hex(4)}"
            with open(path, "w") as f:
                f.write("user=new\n")
            os.remove(path)
            self.send_response(200); self.end_headers(); self.wfile.write(b"login ok\n")
        except OSError as e:
            self.send_response(500); self.end_headers(); self.wfile.write(f"cannot create session: {e}\n".encode())
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 9216), H).serve_forever()
EOF
systemd-run -q --unit=inc-sessions -p Restart=always python3 /opt/inc-sessions/app.py
true
```

```bash check
s=/srv/inc-sess/sessions
mountpoint -q /srv/inc-sess || fail "Раздел /srv/inc-sess не смонтирован — нажмите «Начать задачу» заново"
while read -r n; do [ -f "$s/$n" ] || fail "Удалены свежие сессии пользователей"; done < /var/lib/inc-disks/sess-recent.txt
iuse=$(df --output=ipcent /srv/inc-sess | tail -1 | tr -dc 0-9)
[ "$iuse" -le 50 ] || fail "На разделе занято ${iuse}% inode"
r=$(curl -s --max-time 3 127.0.0.1:9216/login)
[ "$r" = "login ok" ] || fail "Вход не работает: ${r:-нет ответа}"
grep -rqs /srv/inc-sess /etc/cron.d /etc/cron.daily /etc/cron.hourly /var/spool/cron/crontabs /etc/tmpfiles.d /etc/systemd/system \
  || fail "Старые сессии не удаляются автоматически — через неделю всё повторится"
ok "вход работает, inode заняты на ${iuse}%"
```

```text hint
1. Ошибка «нет места» бывает не только из-за байтов. У каждого файла есть индексный дескриптор, и их число на разделе фиксировано. Посмотреть заполненность раздела по ним.
2. Найти, где лежит множество мелких файлов, и разделить их по возрасту: какие старше двух дней.
3. Удалить только старые сессии и поставить регулярную очистку (по расписанию или правилом для временных файлов systemd).
```

```bash solution
df -h /srv/inc-sess
df -i /srv/inc-sess
sudo find /srv/inc-sess -xdev -type f | cut -d/ -f1-4 | sort | uniq -c | sort -n | tail -3
sudo find /srv/inc-sess/sessions -type f -mtime +2 | wc -l
sudo find /srv/inc-sess/sessions -type f -mtime +2 -delete
df -i /srv/inc-sess
echo 'e /srv/inc-sess/sessions - - - 2d' | sudo tee /etc/tmpfiles.d/inc-sessions.conf
sudo systemd-tmpfiles --clean /etc/tmpfiles.d/inc-sessions.conf
curl -s 127.0.0.1:9216/login
```

```text review
Причина: на разделе закончились **inode**. Каждый файл — даже пустой — занимает один inode, а их число задаётся при создании файловой системы. 4000 крошечных файлов сессий заняли все inode при почти пустом диске. Ядро в обоих случаях отвечает одной и той же ошибкой `ENOSPC` — «No space left on device».

- Первое, что делать при такой ошибке: **`df -h` и `df -i`**. Второй показывает IUse%.
- Где много файлов: `find /раздел -xdev -type f | cut -d/ -f1-4 | sort | uniq -c | sort -n` или `du --inodes -x --max-depth=2`.
- `rm sessions/*` на сотнях тысяч файлов упадёт с `Argument list too long` — используйте `find ... -delete`.
- Регулярная очистка: `systemd-tmpfiles` (`e путь - - - 2d` в `/etc/tmpfiles.d/` — удалять содержимое старше двух дней, запускается таймером `systemd-tmpfiles-clean.timer`) или задание cron с тем же `find`. Для сессий PHP есть встроенный сборщик `session.gc_*`.
- Если мелких файлов много по природе задачи (кеш, очередь), раздел создают с бо́льшим числом inode (`mkfs.ext4 -i 4096` или `-N`) или выбирают XFS — там inode выделяются динамически.
```

```text notes
rm\s+-[a-z]*r[a-z]*f?\s+[^\n]*sessions/?(\*|\s|$) => Удаляли все сессии — пользователей с активными сессиями выкинет из аккаунтов. Удаляйте по возрасту.
```
