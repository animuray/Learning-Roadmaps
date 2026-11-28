---
title: "502 Bad Gateway после релиза"
slug: bad-gateway
order: 9
severity: medium
minutes: 10
difficulty: Легко
tags: [nginx, upstream, ss]
summary: "Приложение после релиза запущено и здорово, но nginx отдаёт 502. Разобраться, куда nginx отправляет запросы."
---

# 502 Bad Gateway после релиза

**Алерт `HTTP5xxRate`, 15:42.** Каталог отвечает 502 на все запросы.

Час назад вышел релиз каталога 3.0. Разработчики клянутся, что приложение работает: «служба active, ошибок в логе нет, мы проверяли». В релизе среди прочего изменили настройки приложения.

**Что известно**

- Сайт — nginx на `127.0.0.1:9220`, приложение — служба `inc-catalog`, настройки в `/etc/inc-catalog/env`.
- Настройки приложения — зона ответственности разработчиков, их не меняем.

## Лаборатория

```bash lib
inc_unit() { systemctl stop "$1" 2>/dev/null; systemctl reset-failed "$1" 2>/dev/null; true; }
inc_nginx() { systemctl enable -q nginx 2>/dev/null; nginx -t -q 2>/dev/null || return 1; systemctl is-active -q nginx && systemctl reload nginx || systemctl restart nginx; }
```

### Вернуть каталог

`http://127.0.0.1:9220/` отвечает каталогом, настройки приложения в `/etc/inc-catalog/env` не изменены.

```bash setup
inc_unit inc-catalog
mkdir -p /opt/inc-catalog /etc/inc-catalog
cat > /opt/inc-catalog/app.py <<'EOF'
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
port = int(os.environ["LISTEN_PORT"])
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"catalog 3.0 ok\n")
    def log_message(self, *a): pass
print(f"catalog 3.0 listening on 127.0.0.1:{port}", flush=True)
HTTPServer(("127.0.0.1", port), H).serve_forever()
EOF
printf '# catalog 3.0: порт по новому стандарту портов сервисов\nLISTEN_PORT=9222\nLOG_LEVEL=info\n' > /etc/inc-catalog/env
md5sum /etc/inc-catalog/env | cut -d' ' -f1 > /var/lib/lab/inc-catalog.md5
cat > /etc/systemd/system/inc-catalog.service <<'EOF'
[Unit]
Description=Catalog

[Service]
EnvironmentFile=/etc/inc-catalog/env
ExecStart=/usr/bin/python3 /opt/inc-catalog/app.py
DynamicUser=yes
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
cat > /etc/nginx/sites-enabled/inc-catalog.conf <<'EOF'
upstream catalog_backend {
    server 127.0.0.1:9221;
}

server {
    listen 127.0.0.1:9220;
    location / {
        proxy_pass http://catalog_backend;
        proxy_set_header Host $host;
    }
}
EOF
systemctl daemon-reload
systemctl enable -q --now inc-catalog
inc_nginx
```

```bash check
[ "$(md5sum /etc/inc-catalog/env | cut -d' ' -f1)" = "$(cat /var/lib/lab/inc-catalog.md5)" ] || fail "Настройки приложения в /etc/inc-catalog/env изменены"
[ "$(systemctl is-active inc-catalog)" = active ] || fail "Служба inc-catalog не работает"
[ "$(systemctl is-active nginx)" = active ] || fail "nginx не работает"
nginx -t -q 2>/dev/null || fail "Конфигурация nginx с ошибками"
r=$(curl -s --max-time 3 127.0.0.1:9220/)
[ "$r" = "catalog 3.0 ok" ] || fail "На 127.0.0.1:9220 нет каталога: $(curl -s -o /dev/null -w '%{http_code}' --max-time 3 127.0.0.1:9220/)"
ok "каталог отвечает: $r"
```

```text hint
1. Прочитать журнал ошибок nginx: в строке про 502 написано, куда он пытался подключиться.
2. Посмотреть, какие порты на самом деле слушает приложение, и сравнить с адресом в конфиге nginx.
3. Привести конфиг nginx к новому порту, проверить синтаксис и применить без остановки сайта.
```

```bash solution
curl -si 127.0.0.1:9220/ | head -1
sudo tail -n 3 /var/log/nginx/error.log
sudo ss -ltnp | grep python3
cat /etc/inc-catalog/env
sudo sed -i 's/server 127.0.0.1:9221;/server 127.0.0.1:9222;/' /etc/nginx/sites-enabled/inc-catalog.conf
sudo nginx -t
sudo systemctl reload nginx
curl -s 127.0.0.1:9220/
```

```text review
Причина: в релизе 3.0 приложение переехало на порт `9222` (`LISTEN_PORT` в env), а в `upstream` nginx остался `9221`. Приложение действительно здорово — просто nginx стучится не туда. В `error.log`: `connect() failed (111: Connection refused) while connecting to upstream, upstream: "http://127.0.0.1:9221/"`.

- 502 почти всегда диагностируется по `error.log` nginx: там адрес upstream и причина (`Connection refused` — никто не слушает, `Connection reset` — приложение оборвало соединение, `upstream prematurely closed` — упало посреди ответа).
- `ss -ltnp` показывает, кто какой порт слушает. Это быстрее, чем искать порт в конфигах приложения.
- Конфиг nginx и настройки приложения лучше брать из одного источника: один шаблон в Ansible или Helm, где порт — одна переменная. Иначе любое изменение порта приводит к такому инциденту.
- Проверка здоровья после релиза должна идти **через nginx**, а не напрямую в приложение — тогда такой релиз не прошёл бы.
```
