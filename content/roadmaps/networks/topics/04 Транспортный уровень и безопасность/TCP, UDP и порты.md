---
title: TCP, UDP и порты
slug: tcp-udp-i-porty
description: Транспортный уровень — абстракция порта, сокет, TCP с тройным рукопожатием, состояниями соединения и надёжной доставкой, UDP без гарантий, заголовки TCP и UDP, известные порты и как смотреть открытые порты и соединения.
duration: 90
level: Средний
quizSize: 10
materials:
  - title: Видеолекция №9 — транспортный уровень, TCP/IP, порты, NAT
    url: https://sadykov.notion.site/3af39d79388c4e04bfc52e0ccd765c29
    type: видео
  - title: Список вопросов к практическим работам (L4, NAT, SSH)
    url: https://sadykov.notion.site/114a7f51deb249239e25bca6799904cd
    type: статья
---

# TCP, UDP и порты

Сетевой уровень доставляет пакет до **узла**. Транспортный уровень (L4) доставляет данные до **приложения** на этом узле и решает, нужна ли надёжность.

## Порт и сокет

**Порт** — 16-битный номер (0–65535), по которому ОС понимает, какому приложению отдать данные. **Сокет** — пара «IP-адрес + порт»; соединение однозначно задаётся четвёркой: адрес и порт отправителя, адрес и порт получателя (плюс протокол).

| Диапазон | Что это |
| --- | --- |
| 0–1023 | **известные (well-known)**: 22 SSH, 25 SMTP, 53 DNS, 80 HTTP, 123 NTP, 443 HTTPS |
| 1024–49151 | **зарегистрированные**: 3306 MySQL, 5432 PostgreSQL, 6379 Redis, 8080 |
| 49152–65535 | **динамические (эфемерные)** — порт клиента, выбирается ОС |

## TCP

**TCP (Transmission Control Protocol)** — надёжная доставка потока байт:

- **Установление соединения — тройное рукопожатие:** клиент → `SYN` (seq=x), сервер → `SYN-ACK` (seq=y, ack=x+1), клиент → `ACK` (ack=y+1).
- **Нумерация и подтверждения:** каждый байт пронумерован (sequence number), получатель подтверждает принятое (ACK); не подтверждено вовремя — повтор.
- **Порядок:** получатель собирает сегменты в правильном порядке.
- **Управление потоком (window)** — получатель сообщает, сколько ещё может принять; **контроль перегрузки** — отправитель снижает скорость при потерях.
- **Завершение:** `FIN` → `ACK`, `FIN` → `ACK` (или `RST` — разрыв сразу).

Состояния соединения: LISTEN (сервер ждёт), SYN-SENT, SYN-RECEIVED, **ESTABLISHED**, FIN-WAIT, **TIME-WAIT** (закрывший первым ждёт 2×MSL, чтобы опоздавшие сегменты не попали в новое соединение), CLOSE-WAIT (приложение не закрыло сокет — частая утечка), CLOSED.

Флаги заголовка TCP: SYN, ACK, FIN, RST, PSH, URG. Заголовок — от 20 байт: порты, seq, ack, флаги, окно, контрольная сумма.

## UDP

**UDP (User Datagram Protocol)** — «отправил и забыл»: заголовок **8 байт** (порты, длина, контрольная сумма), без соединения, подтверждений, порядка и повторов. Минусы — потери и дубли нужно обрабатывать приложению. Плюсы — минимальная задержка и накладные расходы. Где: DNS, DHCP, NTP, SNMP, syslog, голос и видео, игры, QUIC (HTTP/3 — надёжность реализована поверх UDP).

| | TCP | UDP |
| --- | --- | --- |
| Соединение | есть (рукопожатие) | нет |
| Гарантия доставки и порядка | да | нет |
| Заголовок | от 20 байт | 8 байт |
| Скорость старта | 1 RTT на рукопожатие | сразу |
| Примеры | HTTP, SSH, SMTP, базы данных | DNS, DHCP, NTP, видео |

## Команды

```bash
ss -tulpn                      # слушающие порты: t — TCP, u — UDP, l — LISTEN, p — процесс, n — без имён
ss -tn state established       # установленные TCP-соединения
ss -tn '( dport = :5432 or sport = :5432 )'
nc -zv 10.0.0.5 22             # проверить TCP-порт
nc -u 10.0.0.5 53              # отправить по UDP
sudo tcpdump -n 'tcp[tcpflags] & tcp-syn != 0'   # только пакеты с SYN
```

## Практика

- [ ] Посмотреть лекцию №9 (часть про TCP/UDP)
- [ ] Поймать тройное рукопожатие и завершение соединения: `sudo tcpdump -n -i any port 80` и `curl http://example.com`
- [ ] Найти на своём компьютере все слушающие порты и процессы, которым они принадлежат
- [ ] Пройти лабораторию

## Лаборатория

```bash lib
# «Машины» задачи — network namespace lab-*, «кабели» — пары veth. Всё лабораторное начинается с lab.
lab_net_reset() {
  for u in $(systemctl list-units --all --plain --no-legend 'lab-net-*' | awk '{print $1}'); do
    systemctl stop "$u" 2>/dev/null; systemctl reset-failed "$u" 2>/dev/null
  done
  for ns in $(ip netns list | awk '$1 ~ /^lab-/ {print $1}'); do
    ip netns pids "$ns" | xargs -r kill -9 2>/dev/null; ip netns del "$ns"
  done
  for l in $(ip -o link show | awk -F': ' '{print $2}' | cut -d@ -f1 | grep '^lab'); do ip link del "$l" 2>/dev/null; done
  rm -rf /etc/netns/lab-*
  true
}
# lab_ns имя — пустая «машина» lab-имя с поднятым loopback
lab_ns() { ip netns add "lab-$1"; ip -n "lab-$1" link set lo up; }
# lab_link ns1 if1 addr1 ns2 if2 addr2 — кабель между двумя машинами; ns «-» — сам стенд, addr «-» — без адреса
lab_link() {
  local t1=labt$RANDOM t2=labu$RANDOM
  ip link add "$t1" type veth peer name "$t2"
  _lab_end "$1" "$t1" "$2" "$3"; _lab_end "$4" "$t2" "$5" "$6"
}
_lab_end() {
  if [ "$1" = - ]; then
    ip link set "$2" name "$3"; ip link set "$3" up; [ "$4" = - ] || ip addr add "$4" dev "$3"
  else
    ip link set "$2" netns "lab-$1"; ip -n "lab-$1" link set "$2" name "$3"; ip -n "lab-$1" link set "$3" up
    [ "$4" = - ] || ip -n "lab-$1" addr add "$4" dev "$3"
  fi
}
# lab_bg имя ns команда... — фоновый процесс внутри машины (служба lab-net-имя)
lab_bg() { local u=$1 ns=$2; shift 2; systemd-run -q --unit="lab-net-$u" ip netns exec "lab-$ns" "$@"; }
# lab_wait_port ns адрес порт — дождаться, пока сервис начнёт слушать
lab_wait_port() { for i in $(seq 40); do ip netns exec "lab-$1" ss -ltnH "src $2 and sport = :$3" | grep -q . && return 0; sleep 0.25; done; return 1; }
# lab_services — сервер lab-srv (10.60.0.1) и клиенты lab-pc1 (.11), lab-pc2 (.12) на одном коммутаторе
lab_services() {
  lab_ns srv; lab_ns sw
  ip -n lab-sw link add br0 type bridge; ip -n lab-sw link set br0 up
  lab_link sw p0 - srv eth0 10.60.0.1/24; ip -n lab-sw link set p0 master br0
  for i in 1 2; do lab_ns pc$i; lab_link sw p$i - pc$i eth0 10.60.0.1$i/24; ip -n lab-sw link set p$i master br0; done
  cat > /opt/lab-ports.py <<'EOF'
import socket, sys, threading
def tcp(port):
    s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("0.0.0.0", port)); s.listen(64)
    conns = []
    while True:
        c, _ = s.accept(); conns.append(c)
def udp(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind(("0.0.0.0", port))
    while True:
        data, addr = s.recvfrom(2048); s.sendto(b"pong:" + data, addr)
for spec in sys.argv[1:]:
    proto, port = spec.split(":")
    threading.Thread(target=tcp if proto == "tcp" else udp, args=(int(port),), daemon=True).start()
threading.Event().wait()
EOF
}
# clients ns адрес порт N — держать N открытых TCP-соединений
lab_clients() {
  lab_bg "cl-$1" "$1" python3 -c "import socket,time; c=[socket.create_connection(('$2',$3)) for _ in range($4)]; time.sleep(10**6)"
}
```

### Какие порты открыты

На сервере **`lab-srv`** работают несколько служб. Выясните, какие **TCP и UDP порты** на нём слушают, и запишите их в файл **`~/net/ports.txt`** — по строке на порт: `tcp 22`, `udp 53` и т. д. (порядок неважен). Команды на сервере: `sudo ip netns exec lab-srv <команда>`.

```bash setup
lab_net_reset
lab_services
t=$((20000 + RANDOM % 9000)); u=$((40000 + RANDOM % 9000))
echo "tcp 22
tcp 80
tcp 5432
tcp $t
udp 53
udp 123
udp $u" | sort > /var/lib/lab/ports-want
lab_bg srv srv python3 /opt/lab-ports.py tcp:22 tcp:80 tcp:5432 tcp:$t udp:53 udp:123 udp:$u
lab_wait_port srv 0.0.0.0 $t
mkdir -p /home/student/net && rm -f /home/student/net/ports.txt && chown student:student /home/student/net
```

```bash check
[ -s /var/lib/lab/ports-want ] || fail "Задача не начата — нажмите «Начать задачу»"
f=/home/student/net/ports.txt
[ -f $f ] || fail "Нет файла ~/net/ports.txt"
got=$(grep -v '^\s*$' $f | tr 'A-Z' 'a-z' | tr -s ' \t' ' ' | sed 's/^ //; s/ $//' | sort -u)
want=$(cat /var/lib/lab/ports-want)
missing=$(comm -13 <(echo "$got") <(echo "$want") | wc -l)
extra=$(comm -23 <(echo "$got") <(echo "$want") | wc -l)
[ "$extra" = 0 ] || fail "В файле есть порты, которые на lab-srv не слушают: $(comm -23 <(echo "$got") <(echo "$want") | tr '\n' ';')"
[ "$missing" = 0 ] || fail "В файле не хватает портов: $missing"
ok "все 7 портов найдены"
```

```text hint
1. Посмотреть на сервере список слушающих сокетов сразу для TCP и UDP, с числовыми портами.
2. Взять из него протокол и номер порта каждой строки и записать в файл в нужном формате.
```

```bash solution
sudo ip netns exec lab-srv ss -tulpn
mkdir -p ~/net
sudo ip netns exec lab-srv ss -tulnH | awk '{split($5, a, ":"); print $1, a[length(a)]}' | sort -u > ~/net/ports.txt
cat ~/net/ports.txt
```

```text review
Эталон: `ss -tulpn` в пространстве имён сервера; из колонки «Local Address:Port» — номер порта, из первой колонки — протокол.

- `ss` заменил старый `netstat`; `-p` показывает процесс (нужен root), `-n` — числа вместо имён служб.
- Проверка снаружи — `nmap -sT -p- 10.60.0.1` (TCP) и `nmap -sU` (UDP, медленно: закрытый UDP-порт отвечает ICMP, открытый часто молчит).
- Слушать на `0.0.0.0` — значит на всех адресах; служба только для своих — на `127.0.0.1`.
```

### Кто держит соединения с базой

С базой на **`lab-srv`** (TCP 5432) работают два клиента: `lab-pc1` (`10.60.0.11`) и `lab-pc2` (`10.60.0.12`). Выясните, сколько **установленных** TCP-соединений к порту 5432 держит каждый из них, и запишите в **`~/net/conns.txt`** две строки `адрес число`, например `10.60.0.11 7`.

```bash setup
lab_net_reset
lab_services
lab_bg srv srv python3 /opt/lab-ports.py tcp:5432
lab_wait_port srv 0.0.0.0 5432
a=$((2 + RANDOM % 5)); b=$((2 + RANDOM % 5)); [ $a = $b ] && b=$((b + 1))
lab_clients pc1 10.60.0.1 5432 $a
lab_clients pc2 10.60.0.1 5432 $b
printf '10.60.0.11 %s\n10.60.0.12 %s\n' $a $b > /var/lib/lab/conns-want
for i in $(seq 40); do [ "$(ip netns exec lab-srv ss -tnH state established '( sport = :5432 )' | wc -l)" = $((a + b)) ] && break; sleep 0.25; done
mkdir -p /home/student/net && rm -f /home/student/net/conns.txt && chown student:student /home/student/net
```

```bash check
[ -s /var/lib/lab/conns-want ] || fail "Задача не начата — нажмите «Начать задачу»"
f=/home/student/net/conns.txt
[ -f $f ] || fail "Нет файла ~/net/conns.txt"
got=$(grep -v '^\s*$' $f | tr -s ' \t' ' ' | sed 's/^ //; s/ $//' | sort)
for ip in 10.60.0.11 10.60.0.12; do
  g=$(echo "$got" | awk -v ip=$ip '$1 == ip {print $2}')
  w=$(awk -v ip=$ip '$1 == ip {print $2}' /var/lib/lab/conns-want)
  [ -n "$g" ] || fail "В файле нет строки для $ip"
  [ "$g" = "$w" ] || fail "Для $ip указано $g соединений — неверно"
done
ok "соединения посчитаны: $(tr '\n' ';' < /var/lib/lab/conns-want)"
```

```text hint
1. Посмотреть на сервере только установленные TCP-соединения, где локальный порт — порт базы.
2. Взять адрес удалённой стороны, отбросить порт клиента и посчитать повторы каждого адреса.
```

```bash solution
sudo ip netns exec lab-srv ss -tn state established '( sport = :5432 )'
mkdir -p ~/net
sudo ip netns exec lab-srv ss -tnH state established '( sport = :5432 )' | awk '{split($4, a, ":"); print a[1]}' | sort | uniq -c | awk '{print $2, $1}' > ~/net/conns.txt
cat ~/net/conns.txt
```

```text review
Эталон: `ss -tn state established '( sport = :5432 )'` → адрес клиента из колонки Peer → `sort | uniq -c`.

- У каждого соединения свой эфемерный порт клиента — поэтому с одного адреса может быть много соединений к одному порту сервера.
- Так находят «кто съел все соединения базы» (у PostgreSQL лимит `max_connections`); в самой базе — `SELECT client_addr, count(*) FROM pg_stat_activity GROUP BY 1`.
- Много соединений в CLOSE-WAIT — приложение не закрывает сокеты; много TIME-WAIT на клиенте — частые короткие соединения без keep-alive.
```

## Тест

### Сколько бит в номере порта и какой диапазон значений?
- [ ] 8 бит, 0–255
- [x] 16 бит, 0–65535
- [ ] 32 бита
- [ ] 12 бит, 0–4095
> Порт задаёт приложение на узле.

### Перечислите шаги тройного рукопожатия TCP.
- [x] SYN → SYN-ACK → ACK
- [ ] SYN → ACK → FIN
- [ ] ACK → SYN → SYN-ACK
- [ ] HELLO → OK → DATA
> После него соединение в состоянии ESTABLISHED.

### Чем UDP отличается от TCP?
- [ ] UDP надёжнее
- [x] UDP без соединения, подтверждений и гарантии порядка; заголовок 8 байт
- [ ] UDP работает только в локальной сети
- [ ] UDP шифрует данные
> Зато UDP быстрее стартует и легче.

### Какой размер заголовка UDP?
= 8
= 8 байт
> Порты отправителя и получателя, длина, контрольная сумма.

### Какие порты у SSH, DNS, HTTP и HTTPS?
- [x] 22, 53, 80, 443
- [ ] 21, 25, 8080, 8443
- [ ] 23, 53, 80, 8080
- [ ] 22, 67, 443, 80
> DNS — 53/UDP (и TCP для больших ответов).

### Какой командой в Linux посмотреть слушающие TCP и UDP порты с процессами?
= ss -tulpn
= ss -tlnp
= netstat -tulpn
> -t TCP, -u UDP, -l слушающие, -p процесс, -n числа.

### Что означает состояние TIME-WAIT?
- [ ] Сервер ждёт подключения
- [x] Сторона, закрывшая соединение первой, ждёт, чтобы опоздавшие сегменты не попали в новое соединение
- [ ] Соединение установлено
- [ ] Ошибка соединения
> Длится 2×MSL.

### Много соединений в состоянии CLOSE-WAIT. Что это значит?
- [ ] Сеть перегружена
- [x] Удалённая сторона закрыла соединение, а приложение не закрыло свой сокет — утечка
- [ ] Порты закрыты файрволом
- [ ] Нормальная работа
> Искать ошибку в коде приложения.

### Какой флаг TCP обрывает соединение сразу?
= RST
= reset
> FIN — вежливое завершение, RST — немедленный разрыв.

### Почему DNS и DHCP используют UDP?
- [ ] UDP шифрован
- [x] Короткие запросы-ответы: рукопожатие TCP заняло бы больше времени, чем сам обмен
- [ ] TCP запрещён для них стандартом
- [ ] UDP проходит через NAT, а TCP нет
> При потере запроса клиент просто повторяет его.

### Что такое эфемерный порт?
- [ ] Порт, закрытый файрволом
- [x] Временный порт клиента из верхнего диапазона, который ОС выбирает для исходящего соединения
- [ ] Порт для UDP
- [ ] Порт 0
> В Linux диапазон — net.ipv4.ip_local_port_range.

### Чем HTTP/3 (QUIC) интересен с точки зрения транспорта?
- [ ] Работает без IP
- [x] Работает поверх UDP, а надёжность и шифрование реализует сам
- [ ] Использует только TCP
- [ ] Не использует порты
> Быстрее устанавливает соединение и лучше переживает потери.

### Что делает механизм окна (window) в TCP?
- [ ] Шифрует данные
- [x] Получатель сообщает, сколько данных ещё может принять — управление потоком
- [ ] Задаёт таймаут
- [ ] Выбирает порт
> Не даёт быстрому отправителю «затопить» медленного получателя.
