---
title: Списки доступа ACL
slug: spiski-dostupa-acl
description: Контроль трафика между сегментами сети — стандартные и расширенные ACL на Cisco, обратная маска, порядок правил и неявный запрет, куда и в каком направлении вешать ACL, stateless и stateful фильтрация, то же самое на Linux в nftables.
duration: 120
level: Средний
quizSize: 10
materials:
  - title: Видеолекция №10 — управление маршрутизацией трафика, списки доступа ACL
    url: https://sadykov.notion.site/86038105c2d1427e9da2fa0c80fd156a
    type: видео
  - title: Практическая работа №6 — ACL
    url: https://sadykov.notion.site/13945a5a7ce94e66b3764b56d499fe32
    type: статья
  - title: nftables wiki — Quick reference
    url: https://wiki.nftables.org/wiki-nftables/index.php/Quick_reference-nftables_in_10_minutes
    type: документация
---

# Списки доступа ACL

Мы разделили сеть на VLAN и связали их маршрутизатором. Теперь нужно решить, **кому куда можно**: гостям — только в интернет, бухгалтерии — только к своему серверу, администраторам — везде. Это делают **списки управления доступом (ACL, Access Control List)** на маршрутизаторах и межсетевых экранах.

## Как работает ACL

ACL — упорядоченный список правил `permit` / `deny`. Для каждого пакета:

1. правила проверяются **сверху вниз**;
2. срабатывает **первое** совпавшее правило — дальше не смотрят;
3. в конце любого ACL стоит **неявный запрет** (`deny any`): если ничего не совпало — пакет отброшен.

Отсюда главные ошибки: общее правило выше частного («разрешить всё» перед «запретить одно») и забытый `permit` в конце, из-за которого ACL режет вообще всё.

## Стандартные и расширенные ACL (Cisco)

| | Стандартный | Расширенный |
| --- | --- | --- |
| Номера | 1–99, 1300–1999 | 100–199, 2000–2699 |
| Проверяет | только **адрес источника** | источник, получатель, протокол, порты |
| Где ставить | ближе к **получателю** | ближе к **источнику** |

```text
access-list 10 permit 192.168.10.0 0.0.0.255           ! стандартный
access-list 110 permit tcp 192.168.10.0 0.0.0.255 host 10.20.20.10 eq 80
access-list 110 permit tcp 192.168.10.0 0.0.0.255 host 10.20.20.10 eq 22
access-list 110 deny ip any host 10.20.20.10
access-list 110 permit ip any any
interface Gi0/0.10
 ip access-group 110 in                                 ! направление!
show access-lists                                       ! счётчики совпадений
```

**Обратная маска (wildcard):** 0 — бит должен совпасть, 1 — любой. `0.0.0.255` — вся /24, `0.0.0.0` (или `host`) — один адрес, `255.255.255.255` (или `any`) — любой.

**Направление:** `in` — пакеты, входящие в интерфейс; `out` — выходящие. На интерфейс — один ACL на направление и протокол. Именованные ACL (`ip access-list extended OFFICE`) удобнее: правила можно вставлять и удалять по номерам.

## Stateless и stateful

Классический ACL **без состояния** (stateless) смотрит на каждый пакет отдельно. Разрешили `192.168.10.0 → сервер:80` — нужно не забыть и ответы сервера (обратное направление), иначе соединение не установится. На Cisco для этого `established` (пакеты TCP с ACK) или **reflexive ACL**.

**Stateful**-файрвол (nftables, iptables, Cisco ASA, любой «современный» межсетевой экран) помнит соединения (conntrack): достаточно разрешить начало соединения, а ответы пропускаются правилом `ct state established,related accept`.

## То же в Linux (nftables)

Пакеты, проходящие **через** роутер, фильтрует цепочка с хуком **forward** (input — пакеты самому роутеру, output — от него):

```text
table inet filter {
  chain forward {
    type filter hook forward priority 0; policy drop;
    ct state established,related accept
    iifname "eth1" ip daddr 10.20.20.10 tcp dport { 22, 80 } accept   # офис → сервер
    iifname "eth2" ip daddr 10.20.20.10 tcp dport 80 accept           # гости → сервер, только веб
  }
}
```

`policy drop` — тот самый неявный запрет. `nft list ruleset` — все правила, `nft -a list chain inet filter forward` — с номерами (handle) для удаления.

## Практика

- [ ] Посмотреть лекцию №10 и задание практической работы №6
- [ ] Написать на бумаге расширенный ACL Cisco для задачи лаборатории и сравнить с правилами nftables
- [ ] Найти в правилах своего домашнего роутера или облака (security groups) аналог ACL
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
# роутер lab-r1: eth1 — офис (lab-pc1 10.10.10.10), eth2 — гости (lab-pc2 10.30.30.10), eth0 — серверная (lab-srv 10.20.20.10)
# на сервере слушают TCP 22, 80 и 5432
lab_acl_topo() {
  for n in r1 pc1 pc2 srv; do lab_ns $n; done
  lab_link srv eth0 10.20.20.10/24 r1 eth0 10.20.20.1/24
  lab_link pc1 eth0 10.10.10.10/24 r1 eth1 10.10.10.1/24
  lab_link pc2 eth0 10.30.30.10/24 r1 eth2 10.30.30.1/24
  ip -n lab-srv route add default via 10.20.20.1
  ip -n lab-pc1 route add default via 10.10.10.1
  ip -n lab-pc2 route add default via 10.30.30.1
  ip netns exec lab-r1 sysctl -qw net.ipv4.ip_forward=1
  cat > /opt/lab-acl-listen.py <<'EOF'
import socket, sys, threading
def serve(port):
    s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("0.0.0.0", port)); s.listen(50)
    while True:
        c, _ = s.accept(); c.close()
for p in sys.argv[1:]:
    threading.Thread(target=serve, args=(int(p),), daemon=True).start()
threading.Event().wait()
EOF
  lab_bg srv srv python3 /opt/lab-acl-listen.py 22 80 5432
  lab_wait_port srv 0.0.0.0 5432
}
# tcp_ok ns адрес порт — 0, если TCP-соединение установилось
tcp_ok() { ip netns exec "lab-$1" timeout 3 bash -c "</dev/tcp/$2/$3" 2>/dev/null; }
```

### Доступ к серверу по ролям

Роутер **`lab-r1`** соединяет офис (`10.10.10.0/24`, `lab-pc1`), гостевую сеть (`10.30.30.0/24`, `lab-pc2`) и серверную (`lab-srv`, `10.20.20.10`; на нём SSH 22, веб 80 и база 5432). Сейчас всем можно всё. Настройте на `lab-r1` фильтрацию **проходящего** трафика (nftables):

- офис → сервер: только **TCP 22 и 80**;
- гости → сервер: только **TCP 80**;
- гости → офис: **ничего**;
- офис → гости: можно;
- всё, что не разрешено, — **отбрасывать**; ответы на разрешённые соединения должны проходить.

Команды: `sudo ip netns exec lab-r1 nft …`.

```bash setup
lab_net_reset
lab_acl_topo
```

```bash check
for n in r1 pc1 pc2 srv; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
tcp_ok pc1 10.20.20.10 22 || fail "Офис не подключается к серверу по SSH (22)"
tcp_ok pc1 10.20.20.10 80 || fail "Офис не открывает веб на сервере (80)"
tcp_ok pc1 10.20.20.10 5432 && fail "Офису открыта база на сервере (5432)"
tcp_ok pc2 10.20.20.10 80 || fail "Гости не открывают веб на сервере (80)"
tcp_ok pc2 10.20.20.10 22 && fail "Гостям открыт SSH на сервере"
tcp_ok pc2 10.20.20.10 5432 && fail "Гостям открыта база на сервере"
ip netns exec lab-pc2 ping -c1 -W1 10.10.10.10 >/dev/null 2>&1 && fail "Гости видят офис"
ip netns exec lab-pc1 ping -c1 -W2 10.30.30.10 >/dev/null 2>&1 || fail "Офис не видит гостевую сеть"
ip netns exec lab-srv ping -c1 -W1 10.10.10.10 >/dev/null 2>&1 && fail "Сервер может сам открывать соединения в офис — по условию всё неразрешённое отбрасывается"
ok "офис: 22, 80; гости: 80; гости ↛ офис; остальное отброшено"
```

```text hint
1. Создать таблицу фильтрации и цепочку для проходящего через роутер трафика с политикой «отбросить».
2. Первым правилом пропустить ответы на уже установленные соединения.
3. Дальше — разрешающие правила по входящему интерфейсу (кто), адресу назначения и протоколу с портами (куда и что), отдельно для офиса и для гостей, плюс общее разрешение офису в гостевую сеть.
4. Проверить каждый пункт условия с компьютеров: и то, что разрешено, и то, что должно отбрасываться.
```

```bash solution
sudo ip netns exec lab-r1 nft -f - <<'EOF'
table inet filter {
  chain forward {
    type filter hook forward priority 0; policy drop;
    ct state established,related accept
    iifname "eth1" ip daddr 10.20.20.10 tcp dport { 22, 80 } accept
    iifname "eth2" ip daddr 10.20.20.10 tcp dport 80 accept
    iifname "eth1" oifname "eth2" accept
  }
}
EOF
sudo ip netns exec lab-r1 nft list ruleset
sudo ip netns exec lab-pc2 nc -zv -w2 10.20.20.10 80
sudo ip netns exec lab-pc2 nc -zv -w2 10.20.20.10 22 || echo "SSH гостям закрыт"
```

```text review
Эталон: цепочка `forward` с `policy drop`, `ct state established,related accept` первым правилом и разрешающие правила по интерфейсу, адресу и порту.

- Порядок важен: `established,related` первым — по нему проходит большинство пакетов, и ответы на разрешённые соединения не надо описывать отдельно (stateful).
- Тот же замысел на Cisco — расширенные ACL на подынтерфейсах офиса и гостей в направлении `in` (ближе к источнику) с `permit tcp … eq 80` и неявным `deny` в конце; ответы — через `established` или reflexive ACL.
- `policy drop` + явные разрешения (белый список) надёжнее, чем «разрешено всё, кроме…»: новая служба на сервере не окажется случайно открытой.
- `input` здесь не трогаем: он защищает сам роутер (SSH на него, ping на его адреса) — это отдельная политика.
```

## Тест

### Как обрабатываются правила ACL?
- [ ] Все правила по очереди, побеждает последнее
- [x] Сверху вниз, срабатывает первое совпавшее, дальше не проверяются
- [ ] Побеждает самое строгое
- [ ] В случайном порядке
> Поэтому частные правила ставят выше общих.

### Что происходит с пакетом, если ни одно правило ACL не совпало?
- [ ] Пропускается
- [x] Отбрасывается — в конце любого ACL неявный deny any
- [ ] Отправляется администратору
- [ ] Зависит от протокола
> Забытый permit в конце ACL режет весь остальной трафик.

### Чем расширенный ACL отличается от стандартного?
- [ ] Расширенный длиннее
- [x] Стандартный проверяет только адрес источника; расширенный — источник, получатель, протокол и порты
- [ ] Стандартный работает только на L2
- [ ] Расширенный не поддерживает wildcard
> Стандартные — номера 1–99, расширенные — 100–199.

### Где ставят стандартный ACL и где расширенный?
- [x] Стандартный — ближе к получателю, расширенный — ближе к источнику
- [ ] Оба — ближе к источнику
- [ ] Оба — на ядре сети
- [ ] Стандартный — ближе к источнику, расширенный — к получателю
> Стандартный видит только источник: поставишь у источника — заблокируешь ему всё.

### Какая обратная маска (wildcard) соответствует одному адресу?
= 0.0.0.0
= host
> На Cisco можно писать host 10.20.20.10.

### Что значит ip access-group 110 in на интерфейсе?
- [ ] ACL применяется к исходящему трафику
- [x] ACL 110 проверяет пакеты, входящие в интерфейс
- [ ] Создаёт ACL
- [ ] Включает NAT
> На интерфейс — один ACL на направление.

### Чем stateful-фильтрация отличается от stateless?
- [ ] Stateful быстрее всегда
- [x] Stateful помнит соединения и сама пропускает ответы; stateless проверяет каждый пакет отдельно, ответы нужно разрешать явно
- [ ] Stateless работает только для UDP
- [ ] Ничем
> nftables и iptables — stateful через conntrack.

### Какой хук nftables фильтрует трафик, проходящий через роутер?
- [ ] input
- [x] forward
- [ ] output
- [ ] prerouting
> input — пакеты самому роутеру, output — от него.

### Зачем правило ct state established,related accept первым в цепочке?
- [ ] Для логирования
- [x] Пропускает ответы и связанные пакеты уже разрешённых соединений — не нужно описывать обратное направление
- [ ] Включает NAT
- [ ] Блокирует новые соединения
> Большинство пакетов проходит по нему — это ещё и быстро.

### Что такое policy drop у цепочки nftables?
- [ ] Удаление цепочки
- [x] Действие по умолчанию: пакет, не совпавший ни с одним правилом, отбрасывается
- [ ] Журналирование отброшенных пакетов
- [ ] Ограничение скорости
> Аналог неявного deny в ACL Cisco.

### Какой командой Cisco посмотреть ACL и число совпадений по каждому правилу?
= show access-lists
= show ip access-lists
> Счётчики помогают понять, какое правило сработало.

### Почему белый список (запрещено всё, кроме разрешённого) надёжнее чёрного?
- [ ] Он короче
- [x] Новая служба или новый узел не окажутся открытыми случайно
- [ ] Он быстрее работает
- [ ] Так требует стандарт
> Принцип наименьших привилегий.

### Какое правило на Cisco пропускает только ответные TCP-пакеты?
- [x] permit tcp any any established
- [ ] permit tcp any any eq 80
- [ ] deny tcp any any
- [ ] permit ip any any
> established — пакеты с флагом ACK или RST.
