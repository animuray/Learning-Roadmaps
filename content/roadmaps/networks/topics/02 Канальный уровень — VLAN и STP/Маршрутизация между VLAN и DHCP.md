---
title: Маршрутизация между VLAN и DHCP
slug: inter-vlan-i-dhcp
description: Как связать VLAN между собой — router-on-a-stick и sub-interface, коммутатор L3 и SVI; как устройства получают адреса — DHCP, процесс DORA, параметры, пулы, аренда, DHCP relay и атаки на DHCP.
duration: 120
level: Средний
quizSize: 10
materials:
  - title: Практическая работа №1 — VLAN, DHCP (задание, топология, вопросы)
    url: https://sadykov.notion.site/5583d88172684261b069f3b0fee08f63
    type: статья
  - title: Видеолекция №1 — протоколы канального уровня, ARP и DHCP
    url: https://sadykov.notion.site/33a6f9547dc14462b949254d5af9baf3
    type: видео
  - title: Бонус — атака на DHCP-сервер (DHCP starvation)
    url: https://sadykov.notion.site/5dec6379a7994a71ae8c64df095d989d
    type: видео
---

# Маршрутизация между VLAN и DHCP

VLAN изолирует сегменты на L2. Чтобы бухгалтерия всё-таки могла ходить на серверы, а гости — в интернет, нужен **маршрутизатор** — и правила, кому куда можно. А чтобы не настраивать адрес на каждом компьютере вручную, нужен **DHCP**.

## Inter-VLAN routing

Каждый VLAN — своя IP-подсеть со своим шлюзом:

| VLAN | Подсеть | Шлюз |
| --- | --- | --- |
| 10 | 192.168.10.0/24 | 192.168.10.1 |
| 20 | 192.168.20.0/24 | 192.168.20.1 |

Способы связать VLAN:

1. **Отдельный порт маршрутизатора на каждый VLAN** — просто, но портов не хватит.
2. **Router-on-a-stick** — один транковый кабель до маршрутизатора, на нём **sub-interface** (подынтерфейс) на каждый VLAN. Трафик между VLAN дважды проходит по одному кабелю.
3. **Коммутатор L3** — маршрутизирует сам, интерфейсы VLAN (**SVI**, `interface vlan 10`). Самый быстрый вариант в офисах.

Cisco, router-on-a-stick:

```text
interface Gi0/0.10
 encapsulation dot1Q 10
 ip address 192.168.10.1 255.255.255.0
interface Gi0/0.20
 encapsulation dot1Q 20
 ip address 192.168.20.1 255.255.255.0
interface Gi0/0
 no shutdown
```

Linux:

```bash
ip link add link eth0 name eth0.10 type vlan id 10
ip addr add 192.168.10.1/24 dev eth0.10
ip link set eth0.10 up
sysctl -w net.ipv4.ip_forward=1     # Linux по умолчанию не пересылает пакеты между интерфейсами
```

## DHCP

**DHCP (Dynamic Host Configuration Protocol)** раздаёт настройки сети: адрес, маску, шлюз, DNS. Работает поверх UDP: сервер — порт **67**, клиент — **68**.

Процесс **DORA**:

1. **Discover** — клиент (ещё без адреса) шлёт **broadcast**: «есть DHCP-серверы?»;
2. **Offer** — сервер предлагает адрес;
3. **Request** — клиент просит этот адрес (broadcast — чтобы другие серверы узнали, что их предложения отклонены);
4. **Ack** — сервер подтверждает и выдаёт **аренду (lease)**.

Другие сообщения: **NAK** (отказ), **Decline** (адрес уже занят — клиент проверил ARP-ом), **Release** (клиент досрочно освобождает адрес), **Inform**. Продление: на половине срока аренды клиент шлёт Request серверу напрямую.

Что передаёт DHCP (опции): маска (1), шлюз (3), DNS (6), имя домена (15), срок аренды (51), адрес сервера (54), NTP (42), TFTP-сервер для загрузки по сети (66/67), статические маршруты (121) и другие.

**Пул (scope)** — диапазон раздаваемых адресов, например `.10–.100`; адреса шлюза и серверов в пул не входят. **Резервирование** — постоянный адрес для конкретного MAC.

**DHCP Relay (ip helper-address)**: broadcast не проходит через маршрутизатор, поэтому на шлюзе каждого VLAN включают ретранслятор — он пересылает запросы на центральный DHCP-сервер.

```text
ip dhcp excluded-address 192.168.10.1 192.168.10.9
ip dhcp pool VLAN10
 network 192.168.10.0 255.255.255.0
 default-router 192.168.10.1
 dns-server 8.8.8.8
show ip dhcp binding
```

Linux: сервер — `dnsmasq` или `isc-dhcp-server`/Kea, клиент — `dhclient`, `systemd-networkd`, `udhcpc`.

**Атаки:** *DHCP starvation* — злоумышленник забирает все адреса пула поддельными MAC; *rogue DHCP* — поддельный сервер раздаёт свой шлюз и перехватывает трафик. Защита — **DHCP Snooping** на коммутаторах.

## Практика

- [ ] Посмотреть задание практической работы №1 и сопоставить пункты с темами VLAN и DHCP
- [ ] Поймать DORA своего компьютера: `sudo tcpdump -n -i eth0 port 67 or port 68` и переподключить сеть
- [ ] Найти в настройках домашнего роутера DHCP-пул и срок аренды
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
lab_vsw() { ip -n "lab-$1" link add br0 type bridge vlan_filtering 1; ip -n "lab-$1" link set br0 up; }
can() { ip netns exec "lab-$1" ping -c1 -W1 "$2" >/dev/null 2>&1; }
# офис: коммутатор lab-sw, роутер lab-r1 на порту trunk, lab-pc1 — VLAN 10, lab-pc2 — VLAN 20
lab_office() {
  lab_ns sw; lab_vsw sw; lab_ns r1
  lab_link sw trunk - r1 eth0 -
  ip -n lab-sw link set trunk master br0
  ip netns exec lab-r1 sysctl -qw net.ipv4.ip_forward=1
  local i=1
  for v in 10 20; do
    lab_ns pc$i; lab_link sw access$v - pc$i eth0 192.168.$v.11/24
    ip -n lab-sw link set access$v master br0
    bridge -n lab-sw vlan del dev access$v vid 1; bridge -n lab-sw vlan add dev access$v vid $v pvid untagged
    ip -n lab-pc$i route add default via 192.168.$v.1
    i=$((i + 1))
  done
}
```

### Маршрутизатор на палочке

В офисе коммутатор **`lab-sw`** и маршрутизатор **`lab-r1`**, соединённые одним кабелем (на коммутаторе порт `trunk`, на роутере `eth0`). `lab-pc1` (`192.168.10.11`) — в VLAN 10, `lab-pc2` (`192.168.20.11`) — в VLAN 20. Шлюзы у компьютеров уже прописаны: `192.168.10.1` и `192.168.20.1`.

Настройте **router-on-a-stick**: транк на коммутаторе и подынтерфейсы на роутере, чтобы `lab-pc1` и `lab-pc2` пинговали друг друга.

```bash setup
lab_net_reset
lab_office
```

```bash check
for n in sw r1 pc1 pc2; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
for v in 10 20; do
  ip -n lab-r1 -d -o link show 2>/dev/null | grep -q "vlan protocol 802.1Q id $v " || fail "На lab-r1 нет подынтерфейса для VLAN $v"
done
ip -n lab-r1 -br addr | grep -q '192\.168\.10\.1/24' || fail "На lab-r1 нет шлюза 192.168.10.1/24"
ip -n lab-r1 -br addr | grep -q '192\.168\.20\.1/24' || fail "На lab-r1 нет шлюза 192.168.20.1/24"
can pc1 192.168.10.1 || fail "lab-pc1 не видит свой шлюз 192.168.10.1"
can pc2 192.168.20.1 || fail "lab-pc2 не видит свой шлюз 192.168.20.1"
can pc1 192.168.20.11 || fail "lab-pc1 (VLAN 10) не пингует lab-pc2 (VLAN 20)"
ok "VLAN 10 ↔ VLAN 20 через lab-r1"
```

```text hint
1. На коммутаторе: порт к роутеру должен передавать оба VLAN с тегами.
2. На роутере: на физическом интерфейсе создать по подынтерфейсу на каждый VLAN (тип — VLAN с нужным номером), назначить им адреса шлюзов и включить их вместе с физическим интерфейсом.
3. Пересылка пакетов между интерфейсами на роутере уже разрешена — проверьте связь шлюзов, потом между компьютерами.
```

```bash solution
sudo bridge -n lab-sw vlan add dev trunk vid 10
sudo bridge -n lab-sw vlan add dev trunk vid 20
for v in 10 20; do
  sudo ip -n lab-r1 link add link eth0 name eth0.$v type vlan id $v
  sudo ip -n lab-r1 addr add 192.168.$v.1/24 dev eth0.$v
  sudo ip -n lab-r1 link set eth0.$v up
done
sudo ip -n lab-r1 link set eth0 up
sudo ip netns exec lab-pc1 ping -c2 192.168.20.11
```

```text review
Эталон: транк `vid 10` и `vid 20` на порту коммутатора, подынтерфейсы `eth0.10` и `eth0.20` на роутере с адресами шлюзов.

- Кадр из VLAN 10 приходит на роутер с тегом 10, попадает в `eth0.10`, роутер находит маршрут в 192.168.20.0/24 (подсеть `eth0.20`) и отправляет обратно в тот же кабель уже с тегом 20.
- На Cisco то же: `interface Gi0/0.10`, `encapsulation dot1Q 10`, `ip address …` (практическая работа №1, пункт 5).
- На роутере Linux нужна пересылка `net.ipv4.ip_forward=1` (в задаче уже включена) — частая причина «шлюз пингуется, а соседний VLAN — нет».
```

### DHCP для VLAN 10

Офис из прошлой задачи уже настроен. Новый компьютер **`lab-pc3`** подключён в VLAN 10 и адреса не имеет. Поднимите на роутере **`lab-r1`** DHCP-сервер для VLAN 10: пул **`192.168.10.100–192.168.10.150`**, шлюз `192.168.10.1`. Получите адрес на `lab-pc3` по DHCP и проверьте, что он видит `lab-pc2` в VLAN 20.

Сервер на роутере — `dnsmasq` (запустите его в пространстве имён роутера, например `sudo ip netns exec lab-r1 dnsmasq …`), клиент на компьютере — `dhclient`.

```bash setup
lab_net_reset
lab_office
bridge -n lab-sw vlan add dev trunk vid 10; bridge -n lab-sw vlan add dev trunk vid 20
for v in 10 20; do
  ip -n lab-r1 link add link eth0 name eth0.$v type vlan id $v
  ip -n lab-r1 addr add 192.168.$v.1/24 dev eth0.$v; ip -n lab-r1 link set eth0.$v up
done
lab_ns pc3; lab_link sw access10b - pc3 eth0 -
# свой resolv.conf у компьютера: dhclient не должен трогать настройки DNS самого стенда
mkdir -p /etc/netns/lab-pc3 && : > /etc/netns/lab-pc3/resolv.conf
ip -n lab-sw link set access10b master br0
bridge -n lab-sw vlan del dev access10b vid 1; bridge -n lab-sw vlan add dev access10b vid 10 pvid untagged
```

```bash check
for n in sw r1 pc3; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
ip netns pids lab-r1 | xargs -r ps -o comm= -p 2>/dev/null | grep -qE 'dnsmasq|dhcpd|kea' || fail "На lab-r1 не работает DHCP-сервер"
a=$(ip -n lab-pc3 -4 -o addr show eth0 | awk '{print $4}' | head -1)
[ -n "$a" ] || fail "У lab-pc3 нет адреса"
last=$(echo "${a%/*}" | cut -d. -f4)
echo "$a" | grep -q '^192\.168\.10\.[0-9]*/24$' && [ "$last" -ge 100 ] && [ "$last" -le 150 ] || fail "Адрес lab-pc3 ($a) не из пула 192.168.10.100–150"
ip -n lab-pc3 route | grep -q '^default via 192\.168\.10\.1' || fail "lab-pc3 не получил шлюз 192.168.10.1"
can pc3 192.168.20.11 || fail "lab-pc3 не видит lab-pc2 в VLAN 20"
ok "lab-pc3 получил $a и шлюз по DHCP"
```

```text hint
1. Запустить в пространстве имён роутера DHCP-сервер, привязанный к подынтерфейсу VLAN 10: диапазон адресов с маской, опция «шлюз», DNS-функцию можно отключить.
2. На компьютере запустить DHCP-клиент для его интерфейса и посмотреть полученный адрес и маршрут по умолчанию.
3. Проверить связь с компьютером другого VLAN.
```

```bash solution
sudo ip netns exec lab-r1 dnsmasq --port=0 --interface=eth0.10 --bind-interfaces \
  --dhcp-range=192.168.10.100,192.168.10.150,255.255.255.0,1h \
  --dhcp-option=option:router,192.168.10.1 \
  --dhcp-leasefile=/tmp/lab-r1.leases --pid-file=/tmp/lab-r1-dnsmasq.pid
sudo ip netns exec lab-pc3 dhclient -1 -v eth0 2>&1 | grep -E 'DHCP|bound'
sudo ip netns exec lab-pc3 ip -br addr show eth0
sudo ip netns exec lab-pc3 ping -c2 192.168.20.11
```

```text review
Эталон: `dnsmasq --interface=eth0.10 --dhcp-range=…,1h --dhcp-option=option:router,192.168.10.1` на роутере и `dhclient eth0` на компьютере.

- В выводе `dhclient -v` видны все четыре шага: DHCPDISCOVER → DHCPOFFER → DHCPREQUEST → DHCPACK.
- `--port=0` выключает DNS-часть dnsmasq — здесь нужен только DHCP.
- Если сервер в другой сети, на шлюзе VLAN включают **DHCP relay** (`ip helper-address` на Cisco, `dhcp-relay` / `dnsmasq --dhcp-relay` в Linux): broadcast через маршрутизатор не проходит.
- Аренды сервер хранит в файле (`--dhcp-leasefile`); на Cisco — `show ip dhcp binding`.
```

## Тест

### Зачем нужен маршрутизатор между VLAN?
- [ ] Чтобы объединить VLAN в один широковещательный домен
- [x] Каждый VLAN — отдельная подсеть; трафик между подсетями проходит только через L3-устройство
- [ ] Для работы STP
- [ ] Чтобы раздавать MAC-адреса
> Inter-VLAN routing выполняют маршрутизатор или коммутатор L3.

### Что такое router-on-a-stick?
- [ ] Маршрутизатор без портов
- [x] Один транковый канал до маршрутизатора и подынтерфейс на каждый VLAN
- [ ] Беспроводной маршрутизатор
- [ ] Маршрутизация через коммутатор L2
> Экономит порты, но весь трафик между VLAN идёт по одному кабелю.

### Какая команда Cisco привязывает подынтерфейс к VLAN 10?
= encapsulation dot1Q 10
= encapsulation dot1q 10
> Выполняется в режиме `interface Gi0/0.10`.

### Что такое SVI?
- [ ] Порт доступа
- [x] Виртуальный L3-интерфейс VLAN на коммутаторе L3 (interface vlan 10)
- [ ] Служба VTP
- [ ] Тип кабеля
> Через SVI коммутатор L3 маршрутизирует между VLAN без внешнего роутера.

### Расшифруйте четыре шага получения адреса по DHCP.
- [x] Discover, Offer, Request, Ack
- [ ] Discover, Open, Request, Accept
- [ ] Dial, Offer, Reply, Ack
- [ ] Data, Offer, Route, ARP
> DORA.

### Какие порты UDP использует DHCP?
- [ ] 53 и 54
- [x] 67 — сервер, 68 — клиент
- [ ] 80 и 443
- [ ] 161 и 162
> Клиент без адреса шлёт broadcast на порт 67.

### Почему DHCP Discover — широковещательный?
- [ ] Так быстрее
- [x] У клиента ещё нет адреса и он не знает адрес сервера
- [ ] Чтобы обойти NAT
- [ ] Так требует VLAN
> Поэтому DHCP не проходит через маршрутизатор без relay.

### Что делает DHCP relay (ip helper-address)?
- [ ] Раздаёт адреса сам
- [x] Пересылает DHCP-запросы из сегмента на DHCP-сервер в другой сети
- [ ] Блокирует поддельные DHCP-серверы
- [ ] Продлевает аренду
> Позволяет держать один сервер на много VLAN.

### Как клиент может досрочно вернуть адрес DHCP?
- [ ] Перезагрузить коммутатор
- [x] Отправить DHCPRELEASE (в Linux — dhclient -r)
- [ ] Отправить DHCPDISCOVER
- [ ] Никак
> Со стороны сервера аренду можно удалить из таблицы привязок (clear ip dhcp binding).

### Какая опция DHCP задаёт шлюз по умолчанию?
- [ ] 1
- [x] 3 (Router)
- [ ] 6
- [ ] 51
> 1 — маска, 6 — DNS, 51 — срок аренды.

### Что такое атака DHCP starvation?
- [ ] Подмена шлюза
- [x] Злоумышленник забирает все адреса пула запросами с поддельных MAC
- [ ] Перегрузка ARP-таблицы
- [ ] Спуфинг STP
> После неё легитимные клиенты не получают адреса, а атакующий поднимает свой DHCP-сервер. Защита — DHCP Snooping и port security.

### Какая настройка нужна Linux, чтобы он маршрутизировал между интерфейсами?
= net.ipv4.ip_forward=1
= sysctl -w net.ipv4.ip_forward=1
= ip_forward
> По умолчанию Linux не пересылает чужие пакеты.

### Что делает клиент, когда прошла половина срока аренды?
- [ ] Ничего, ждёт окончания
- [x] Отправляет серверу DHCPREQUEST, чтобы продлить аренду
- [ ] Шлёт Discover заново
- [ ] Освобождает адрес
> Если сервер молчит, на 87,5 % срока клиент ищет любой сервер broadcast-ом.
