---
title: "API завис, а PostgreSQL работает"
slug: pg-locks
order: 7
severity: critical
minutes: 20
difficulty: Сложно
tags: [postgresql, блокировки, pg_locks, транзакции]
summary: "Оплата заказов висит до таймаута. База отвечает, CPU и диск в норме. Кто-то открыл транзакцию и ушёл."
---

# API завис, а PostgreSQL работает

**Алерт `OrdersAPILatency`, 15:20.** 100% запросов на оплату заказа завершаются по таймауту.

База доступна: `SELECT 1` проходит мгновенно, CPU и диск в норме, подключений немного. Чтение заказов работает. Не работает только запись: каждая попытка обновить заказ ждёт, пока не сработает таймаут. Час назад аналитик «быстро поправлял статусы» вручную в psql и, по его словам, всё закрыл.

**Что известно**

- Кластер PostgreSQL 16 **`16/inc`**, порт `5440`, база `shop`, таблица `orders`.
- API оплаты — служба `inc-pay-api`, `http://127.0.0.1:9263/pay`: обновляет статус заказа, ждёт не больше 3 секунд.
- Нужно не только разблокировать оплату, но и сделать так, чтобы забытая открытая транзакция в базе `shop` сама закрывалась не позже чем через **минуту**.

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

### Разблокировать оплату

Оплата заказа проходит. В базе нет транзакций, которые простаивают дольше 10 секунд, а забытые транзакции в базе `shop` закрываются автоматически не позже чем через минуту.

```bash setup
inc_unit inc-pay-api; inc_unit inc-analyst
inc_pg
inc_q -c "CREATE ROLE app LOGIN PASSWORD 'app-pass'" -c "CREATE ROLE analyst LOGIN PASSWORD 'analyst-pass'" -c "CREATE DATABASE shop OWNER app" >/dev/null
inc_q -d shop -c "CREATE TABLE orders (id int PRIMARY KEY, status text, total int)" \
  -c "INSERT INTO orders SELECT g, 'new', g * 10 FROM generate_series(1, 200) g" \
  -c "ALTER TABLE orders OWNER TO app" -c "GRANT SELECT, UPDATE ON orders TO analyst" >/dev/null
mkdir -p /opt/inc-locks
cat > /opt/inc-locks/api.py <<'EOF'
import random, psycopg2
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        oid = random.randint(1, 200)
        try:
            with psycopg2.connect(host="127.0.0.1", port=5440, dbname="shop", user="app", password="app-pass",
                                  application_name="pay-api", options="-c statement_timeout=3000", connect_timeout=2) as c:
                c.cursor().execute("UPDATE orders SET status = 'paid' WHERE id = %s", (oid,))
            self.send_response(200); self.end_headers(); self.wfile.write(f"order {oid} paid\n".encode())
        except Exception as e:
            self.send_response(504); self.end_headers(); self.wfile.write(f"payment failed: {str(e).strip()}\n".encode())
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 9263), H).serve_forever()
EOF
systemd-run -q --unit=inc-pay-api -p DynamicUser=yes -p Restart=always python3 /opt/inc-locks/api.py
systemd-run -q --unit=inc-analyst -p User=postgres --setenv=PGPASSWORD=analyst-pass \
  bash -c "{ echo \"BEGIN; UPDATE orders SET status = 'review' WHERE total > 0;\"; sleep infinity; } | psql -qX -h 127.0.0.1 -p 5440 -U analyst -d shop"
sleep 2
```

```bash check
[ "$(systemctl is-active postgresql@16-inc)" = active ] || fail "Кластер 16/inc не работает"
[ "$(inc_q -d shop -c 'SELECT count(*) FROM orders')" = 200 ] || fail "В таблице orders не 200 строк"
old=$(inc_q -c "SELECT count(*) FROM pg_stat_activity WHERE state LIKE 'idle in transaction%' AND now() - state_change > interval '10 seconds'")
[ "$old" = 0 ] || fail "В базе есть транзакции, которые простаивают дольше 10 секунд ($old)"
for i in 1 2 3; do
  r=$(curl -s --max-time 6 127.0.0.1:9263/pay)
  [[ "$r" == order*paid ]] || fail "Оплата не проходит: ${r:-нет ответа}"
done
t=$(PGPASSWORD=app-pass psql -qXtA -h 127.0.0.1 -p 5440 -U app -d shop -c "SELECT setting FROM pg_settings WHERE name = 'idle_in_transaction_session_timeout'" 2>/dev/null)
[ -n "$t" ] || fail "Не удалось подключиться к базе shop пользователем приложения"
[ "$t" != 0 ] || fail "Забытая транзакция в базе shop может висеть бесконечно"
[ "$t" -le 60000 ] || fail "Забытая транзакция в базе shop закроется только через $((t / 1000)) с"
ok "оплата проходит, зависшие транзакции закрываются через $((t / 1000)) с"
```

```text hint
1. Посмотреть активность в базе: какие сессии ждут и чего (тип ожидания), а какие простаивают внутри открытой транзакции и как давно.
2. Найти, кто именно блокирует запросы API: у PostgreSQL есть функция, которая по процессу возвращает блокирующие его процессы.
3. Завершить блокирующую сессию средствами самой базы. Затем задать для базы shop тайм-аут простоя внутри транзакции — он применяется к новым подключениям.
```

```bash solution
curl -s 127.0.0.1:9263/pay
sudo -u postgres psql -p 5440 -c "SELECT pid, usename, application_name, state, wait_event_type, now() - state_change AS idle_for, left(query, 60) AS query FROM pg_stat_activity WHERE datname = 'shop'"
curl -s 127.0.0.1:9263/pay >/dev/null &
sleep 1
sudo -u postgres psql -p 5440 -c "SELECT pid, pg_blocking_pids(pid) AS blocked_by, left(query, 50) FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0"
sudo -u postgres psql -p 5440 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'shop' AND state = 'idle in transaction'"
sudo -u postgres psql -p 5440 -c "ALTER DATABASE shop SET idle_in_transaction_session_timeout = '60s'"
wait
curl -s 127.0.0.1:9263/pay
```

```text review
Причина: аналитик выполнил `BEGIN; UPDATE orders ...` и не сделал `COMMIT`. Сессия висит в состоянии **`idle in transaction`** и держит блокировки строк на всех заказах. Каждый `UPDATE` от API встаёт в очередь (`wait_event_type = Lock`) и падает по `statement_timeout`. Чтение не блокируется: MVCC позволяет читать старые версии строк.

- Найти виновника: `pg_stat_activity` (столбцы `state`, `wait_event_type`, `xact_start`, `state_change`) и `pg_blocking_pids(pid)` для ждущих запросов. Подробнее — `pg_locks`.
- `pg_cancel_backend(pid)` отменяет текущий запрос — для `idle in transaction` бесполезен, запроса нет. `pg_terminate_backend(pid)` закрывает сессию, и транзакция откатывается. Изменения аналитика пропадут — это правильно, он их не зафиксировал.
- `kill -9` процесса postgres нельзя: postmaster сочтёт это аварией и перезапустит все сессии с восстановлением.
- Защита: `idle_in_transaction_session_timeout` на уровне базы (`ALTER DATABASE ... SET`) или роли (`ALTER ROLE analyst SET`). Применяется к **новым** подключениям. Для ручной работы — `lock_timeout` в сессии и правило «сначала `BEGIN`, проверка, сразу `COMMIT`».
- Долгая открытая транзакция вредит и без блокировок: VACUUM не может удалить старые версии строк, таблицы раздуваются. Мониторьте `max(now() - xact_start)`.
- Аналитикам — read-only реплика, а не права `UPDATE` на боевую базу.
```

```text notes
kill\s+-9 => Процесс базы убивали kill -9 — PostgreSQL сочтёт это аварией и перезапустит все сессии. Завершайте сессии через pg_terminate_backend.
systemctl\s+restart\s+postgresql => Перезапускали PostgreSQL — это рвёт все подключения. Достаточно завершить одну сессию.
```
