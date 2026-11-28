---
title: "API исчерпал подключения к PostgreSQL"
slug: pg-connections
order: 1
severity: critical
minutes: 20
difficulty: Сложно
tags: [postgresql, pg_stat_activity, пул соединений]
summary: "API отвечает ошибкой «remaining connection slots are reserved». База жива, но все подключения кто-то занял и не отдаёт."
---

# API исчерпал подключения к PostgreSQL

**Алерт `OrdersAPIErrors`, 10:02.** 100% запросов к API заказов заканчиваются ошибкой 500.

В логе API: `FATAL: remaining connection slots are reserved for roles with the SUPERUSER attribute`. Первая мысль дежурного — поднять `max_connections`. Но DBA против: «сервер базы маленький, каждое соединение — это память. Найдите, кто съел подключения». Утром выкатили новую версию сервиса отчётов.

**Что известно**

- Кластер PostgreSQL 16 **`16/inc`**, порт `5440`, база `shop`, `max_connections = 20`.
- API заказов — служба `inc-orders-api`, `http://127.0.0.1:9261/health`.
- Сервис отчётов — служба `inc-reporter`, конфиг `/etc/inc-reporter.conf`. Отчёты нужны бухгалтерии: сервис должен работать.

## Лаборатория

```bash lib
inc_unit() { systemctl stop "$1" 2>/dev/null; systemctl reset-failed "$1" 2>/dev/null; true; }
inc_pg() {
  pg_dropcluster --stop 16 inc >/dev/null 2>&1
  rm -rf /var/lib/postgresql/16/inc /etc/postgresql/16/inc
  pg_createcluster 16 inc -p 5440 >/dev/null 2>&1
  systemctl daemon-reload
  systemctl start postgresql@16-inc
}
inc_q() { sudo -u postgres psql -qXtA -p 5440 "$@" 2>/dev/null; }
```

### Освободить подключения

API заказов работает, сервис отчётов тоже работает, но держит не больше 5 подключений. `max_connections` остался 20.

```bash setup
inc_unit inc-orders-api; inc_unit inc-reporter
inc_pg
echo "max_connections = 20" > /etc/postgresql/16/inc/conf.d/connections.conf
systemctl restart postgresql@16-inc
inc_q -c "CREATE ROLE app LOGIN PASSWORD 'app-pass'" -c "CREATE ROLE report LOGIN PASSWORD 'report-pass'" -c "CREATE DATABASE shop OWNER app" >/dev/null
inc_q -d shop -c "CREATE TABLE orders AS SELECT g AS id, (g % 500) * 10 AS total FROM generate_series(1, 1000) g" \
  -c "ALTER TABLE orders OWNER TO app" -c "GRANT SELECT ON orders TO report" >/dev/null
mkdir -p /opt/inc-pgconn
cat > /opt/inc-pgconn/api.py <<'EOF'
import psycopg2
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            with psycopg2.connect(host="127.0.0.1", port=5440, dbname="shop", user="app", password="app-pass",
                                  application_name="orders-api", connect_timeout=2) as c:
                cur = c.cursor(); cur.execute("SELECT count(*) FROM orders"); n = cur.fetchone()[0]
            self.send_response(200); self.end_headers(); self.wfile.write(f"orders api ok, orders={n}\n".encode())
        except Exception as e:
            self.send_response(500); self.end_headers(); self.wfile.write(f"error: {str(e).strip()}\n".encode())
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 9261), H).serve_forever()
EOF
cat > /opt/inc-pgconn/reporter.py <<'EOF'
import configparser, time, psycopg2
cfg = configparser.ConfigParser(); cfg.read("/etc/inc-reporter.conf")
size = cfg.getint("pool", "size")
pool = []
for i in range(size):
    pool.append(psycopg2.connect(host="127.0.0.1", port=5440, dbname="shop", user="report", password="report-pass",
                                 application_name="reporter"))
print(f"reporter started with {len(pool)} connections", flush=True)
while True:
    cur = pool[0].cursor(); cur.execute("SELECT sum(total) FROM orders"); cur.fetchone(); pool[0].rollback()
    time.sleep(5)
EOF
cat > /etc/inc-reporter.conf <<'EOF'
[pool]
# v2.0: держим соединения открытыми, чтобы отчёты строились быстрее
size = 17
EOF
for s in orders-api:api reporter:reporter; do
  cat > /etc/systemd/system/inc-${s%%:*}.service <<EOF
[Unit]
After=postgresql@16-inc.service

[Service]
ExecStart=/usr/bin/python3 /opt/inc-pgconn/${s##*:}.py
DynamicUser=yes
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
done
systemctl daemon-reload
systemctl enable -q --now inc-reporter
sleep 2
systemctl enable -q --now inc-orders-api
```

```bash check
[ "$(systemctl is-active postgresql@16-inc)" = active ] || fail "Кластер 16/inc не работает"
[ "$(inc_q -c 'SHOW max_connections')" = 20 ] || fail "max_connections изменён: $(inc_q -c 'SHOW max_connections')"
[ "$(systemctl is-active inc-reporter)" = active ] || fail "Сервис отчётов inc-reporter не работает"
sleep 2
n=$(inc_q -c "SELECT count(*) FROM pg_stat_activity WHERE usename = 'report'")
[ "$n" -ge 1 ] || fail "Сервис отчётов не подключён к базе"
[ "$n" -le 5 ] || fail "Сервис отчётов держит $n подключений"
r=$(curl -s --max-time 5 127.0.0.1:9261/health)
[[ "$r" == "orders api ok"* ]] || fail "API заказов не работает: ${r:-нет ответа}"
ok "API работает, сервис отчётов держит $n подключений из 20"
```

```text hint
1. Подключиться к базе как суперпользователь (для него зарезервированы слоты) и посмотреть, кто держит подключения: пользователь, приложение, состояние, сколько штук.
2. Найти сервис, которому принадлежат эти подключения, и его настройку, которая задаёт их число.
3. Уменьшить её и перезапустить сервис. Обрывать подключения вручную бесполезно — сервис откроет их снова.
```

```bash solution
curl -s 127.0.0.1:9261/health
sudo -u postgres psql -p 5440 -c "SELECT usename, application_name, state, count(*) FROM pg_stat_activity WHERE backend_type = 'client backend' GROUP BY 1, 2, 3 ORDER BY 4 DESC"
sudo -u postgres psql -p 5440 -Atc 'SHOW max_connections' -c 'SHOW superuser_reserved_connections'
cat /etc/inc-reporter.conf
sudo sed -i 's/^size = 17$/size = 3/' /etc/inc-reporter.conf
sudo systemctl restart inc-reporter
sleep 3
curl -s 127.0.0.1:9261/health
```

```text review
Причина: новая версия сервиса отчётов при старте открывает пул из 17 соединений и держит их в состоянии `idle`. При `max_connections = 20` три слота зарезервированы для суперпользователя (`superuser_reserved_connections = 3`), и обычным ролям остаётся 17 — все их занял reporter. API не может открыть ни одного соединения.

- Кто держит подключения: `SELECT usename, application_name, client_addr, state, count(*) FROM pg_stat_activity GROUP BY ...`. Задавайте `application_name` в каждом приложении — без него непонятно, чьи это соединения.
- Поднять `max_connections` — лечение симптома: каждый backend PostgreSQL — отдельный процесс с собственной памятью (`work_mem` на каждую операцию), а следующий «жадный» сервис займёт и новые слоты.
- `pg_terminate_backend()` поможет на минуту: пул переподключится.
- Защита на стороне базы: `ALTER ROLE report CONNECTION LIMIT 5`, а для зависших сессий — `idle_session_timeout` и `idle_in_transaction_session_timeout`.
- При множестве сервисов перед базой ставят **PgBouncer** в режиме `transaction`: тысяча клиентских соединений превращается в два десятка серверных.
- Размер пула считают от бюджета: сумма пулов всех экземпляров всех сервисов должна быть меньше `max_connections - superuser_reserved_connections`.
```

```text notes
max_connections\s*=\s*([3-9][0-9]|[1-9][0-9]{2,}) => Поднимали max_connections — по условию база маленькая, лимит не меняем.
pg_terminate_backend => Обрывали подключения вручную — пул сервиса откроет их снова, нужно менять его настройку.
```
