---
title: "SSL-сертификат истёк"
slug: ssl-expired
order: 8
severity: high
minutes: 15
difficulty: Средне
tags: [tls, openssl, nginx]
summary: "Браузеры показывают «Подключение не защищено». Новый сертификат давно выпущен, но сайт по-прежнему отдаёт старый."
---

# SSL-сертификат истёк

**Алерт `TLSCertExpired`, 00:03.** Сертификат `shop.inc.lab` недействителен: срок истёк. Покупатели видят в браузере `NET::ERR_CERT_DATE_INVALID`.

Отдел безопасности уверяет, что перевыпустил сертификат во внутреннем УЦ ещё месяц назад и «положил на сервер, куда обычно». Процедуру замены на сервере никто не помнит: её делали год назад.

**Что известно**

- Сайт — nginx, `https://shop.inc.lab:9443` (имя указывает на `127.0.0.1`).
- Корневой сертификат внутреннего УЦ — `/etc/inc-ssl/ca/ca.crt`.

## Лаборатория

```bash lib
# inc_nginx — применить конфиг nginx (и запустить его, если он не работает)
inc_nginx() { systemctl enable -q nginx 2>/dev/null; nginx -t -q 2>/dev/null || return 1; systemctl is-active -q nginx && systemctl reload nginx || systemctl restart nginx; }
```

### Вернуть действующий сертификат

`https://shop.inc.lab:9443` отдаёт действующий сертификат, выпущенный внутренним УЦ, и проходит проверку без отключения проверки сертификата.

```bash setup
d=/etc/inc-ssl
rm -rf $d && mkdir -p $d/ca/db $d/live $d/renewed
sed -i '/shop\.inc\.lab/d' /etc/hosts && echo "127.0.0.1 shop.inc.lab" >> /etc/hosts
cd $d/ca
: > db/index; echo 1000 > db/serial
cat > ca.cnf <<EOF
[ca]
default_ca = c
[c]
dir = $d/ca
database = \$dir/db/index
serial = \$dir/db/serial
new_certs_dir = \$dir/db
certificate = \$dir/ca.crt
private_key = \$dir/ca.key
default_md = sha256
policy = p
copy_extensions = copy
unique_subject = no
[p]
commonName = supplied
EOF
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 3650 -subj "/CN=Inc Internal CA" 2>/dev/null
issue() { # каталог начало конец
  openssl req -new -newkey rsa:2048 -nodes -keyout "$1/shop.inc.lab.key" -out "$1/req.csr" -subj "/CN=shop.inc.lab" \
    -addext "subjectAltName=DNS:shop.inc.lab" 2>/dev/null
  openssl ca -batch -config ca.cnf -notext -startdate "$2" -enddate "$3" -in "$1/req.csr" -out "$1/shop.inc.lab.crt" 2>/dev/null
  rm -f "$1/req.csr"
}
issue $d/live "$(date -u -d '-400 days' +%Y%m%d%H%M%SZ)" "$(date -u -d '-1 day' +%Y%m%d%H%M%SZ)"
issue $d/renewed "$(date -u -d '-30 days' +%Y%m%d%H%M%SZ)" "$(date -u -d '+335 days' +%Y%m%d%H%M%SZ)"
chmod 600 $d/live/*.key $d/renewed/*.key $d/ca/ca.key
mkdir -p /srv/inc-ssl && echo "shop.inc.lab ok" > /srv/inc-ssl/index.html
cat > /etc/nginx/sites-enabled/inc-ssl.conf <<'EOF'
server {
    listen 127.0.0.1:9443 ssl;
    server_name shop.inc.lab;
    ssl_certificate     /etc/inc-ssl/live/shop.inc.lab.crt;
    ssl_certificate_key /etc/inc-ssl/live/shop.inc.lab.key;
    root /srv/inc-ssl;
}
EOF
inc_nginx
```

```bash check
ca=/etc/inc-ssl/ca/ca.crt
[ -f $ca ] || fail "Нет корневого сертификата УЦ — нажмите «Начать задачу» заново"
cert=$(echo | timeout 5 openssl s_client -connect 127.0.0.1:9443 -servername shop.inc.lab 2>/dev/null | openssl x509 2>/dev/null)
[ -n "$cert" ] || fail "На 127.0.0.1:9443 не отвечает TLS"
echo "$cert" | openssl x509 -noout -checkend 0 >/dev/null || fail "Сайт отдаёт сертификат с истёкшим сроком (до $(echo "$cert" | openssl x509 -noout -enddate | cut -d= -f2))"
echo "$cert" | openssl x509 -noout -checkend 2592000 >/dev/null || fail "Сертификат истекает меньше чем через 30 дней"
echo "$cert" | openssl verify -CAfile $ca >/dev/null 2>&1 || fail "Сертификат на сайте выпущен не внутренним УЦ"
code=$(curl -s -o /dev/null -w '%{http_code}' --cacert $ca --max-time 5 https://shop.inc.lab:9443/)
[ "$code" = 200 ] || fail "HTTPS-запрос с проверкой сертификата не проходит (код $code)"
ok "сертификат действует до $(echo "$cert" | openssl x509 -noout -enddate | cut -d= -f2)"
```

```text hint
1. Посмотреть, какой сертификат отдаёт сайт: срок действия и издателя. Затем — какие файлы сертификата и ключа указаны в конфиге nginx.
2. Поискать на сервере другие сертификаты для этого имени и сравнить их сроки.
3. Подключить действующую пару «сертификат + ключ» (они должны подходить друг к другу), проверить конфиг nginx и применить его без остановки сайта.
```

```bash solution
echo | openssl s_client -connect 127.0.0.1:9443 -servername shop.inc.lab 2>/dev/null | openssl x509 -noout -subject -issuer -dates
grep -n ssl_certificate /etc/nginx/sites-enabled/inc-ssl.conf
sudo find /etc/inc-ssl -name '*.crt' -exec sh -c 'echo "$1: $(openssl x509 -noout -enddate -in "$1")"' _ {} \;
sudo openssl x509 -noout -pubkey -in /etc/inc-ssl/renewed/shop.inc.lab.crt | md5sum
sudo openssl pkey -pubout -in /etc/inc-ssl/renewed/shop.inc.lab.key | md5sum
sudo cp /etc/inc-ssl/renewed/shop.inc.lab.crt /etc/inc-ssl/renewed/shop.inc.lab.key /etc/inc-ssl/live/
sudo nginx -t
sudo systemctl reload nginx
curl -sv --cacert /etc/inc-ssl/ca/ca.crt https://shop.inc.lab:9443/ 2>&1 | grep -E 'expire|SSL certificate verify'
```

```text review
Причина: новый сертификат лежал в `/etc/inc-ssl/renewed/`, а nginx читает `/etc/inc-ssl/live/`. Его выпустили, но не установили — и никто не заметил до истечения старого.

- Что отдаёт сервер на самом деле: `openssl s_client -connect host:port -servername имя | openssl x509 -noout -dates -subject -issuer`. `-servername` обязателен: без SNI сервер может отдать сертификат другого сайта.
- Сертификат и ключ должны быть парой. Сравнивать открытые ключи: `openssl x509 -pubkey` и `openssl pkey -pubout`. Если положить новый сертификат со старым ключом, `nginx -t` скажет `key values mismatch`, а `reload` оставит старую конфигурацию.
- `nginx -t` и `reload`, а не `restart`: при ошибке в конфиге reload не уронит работающий сайт.
- Отключать проверку (`curl -k`, `verify=False`) — не решение: клиенты всё равно видят ошибку, а вы перестаёте её замечать.
- Профилактика: автоматическое продление (certbot/ACME, cert-manager в Kubernetes) с хуком `reload`, и алерт заранее — `probe_ssl_earliest_cert_expiry - time() < 14 * 86400` в blackbox_exporter.
```

```text notes
curl[^\n]*\s-k\b|--insecure => Проверку сертификата отключали (curl -k) — так не видно, что именно отдаёт сайт. Проверяйте с --cacert.
```
