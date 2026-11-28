---
title: BGP
slug: bgp
description: Протокол маршрутизации интернета — автономные системы и их номера, регистраторы IANA и RIR, eBGP и iBGP, соседство по TCP 179, атрибуты и выбор пути (AS-Path, next hop, local preference), next-hop-self, route reflector, фильтрация и атаки на BGP.
duration: 150
level: Продвинутый
quizSize: 10
materials:
  - title: Видеолекция №8 — протокол BGP, eBGP и iBGP
    url: https://sadykov.notion.site/27763efa7f444eecadf3babbd06a0150
    type: видео
  - title: Практическая работа №4 — BGP
    url: https://sadykov.notion.site/b8a8014fa18d4e67bed8b89934c83d53
    type: статья
  - title: FRRouting — BGP
    url: https://docs.frrouting.org/en/latest/bgp.html
    type: документация
---

# BGP

**BGP (Border Gateway Protocol)** связывает между собой сети провайдеров и компаний — это протокол, на котором держится интернет. Его задача не «кратчайший путь», а **политика**: через кого и какие сети анонсировать и принимать.

## Автономные системы

**Автономная система (AS)** — сеть под единым управлением со своей политикой маршрутизации: провайдер, крупная компания, облако. У каждой — номер **ASN**:

- публичные (например, AS15169 — Google); частные — **64512–65534** (и 4200000000–4294967294 в 4-байтовых номерах) — для внутренних нужд и лабораторий;
- номера и адреса распределяет **IANA** → **региональные регистраторы (RIR)**: RIPE NCC (Европа, Россия), ARIN, APNIC и др. → **LIR** (локальные регистраторы — провайдеры).
- Чтобы анонсировать свою сеть в интернет независимо от провайдера, нужен свой ASN и блок адресов не меньше **/24** (более мелкие префиксы большинство провайдеров отфильтрует).

## eBGP и iBGP

| | eBGP | iBGP |
| --- | --- | --- |
| Между кем | роутеры **разных** AS | роутеры **одной** AS |
| AD на Cisco | 20 | 200 |
| Next hop | меняется на себя | **не меняется** (нужен `next-hop-self` или IGP до внешнего next hop) |
| Защита от петель | по AS-Path (своя AS в пути — отбросить) | маршрут от iBGP-соседа **не передаётся** другим iBGP-соседям → нужна полная сетка или **route reflector** |

Соседство BGP — **TCP-сессия на порт 179**, соседи задаются вручную (`neighbor … remote-as …`). Состояния: Idle → Connect → Active → OpenSent → OpenConfirm → **Established**.

BGP **не обнаруживает** сети сам: в анонс попадают сети из `network` (если они есть в таблице маршрутизации) или из `redistribute`. Внутри AS для связности роутеров обычно работает IGP (OSPF), а BGP переносит внешние маршруты.

## Выбор пути

BGP выбирает лучший путь по атрибутам, по порядку (упрощённо): наибольший **weight** (Cisco, локально) → наибольший **local preference** (внутри AS, «каким выходом из AS пользоваться») → маршрут, созданный локально → **кратчайший AS-Path** → origin → наименьший **MED** (подсказка соседу, каким входом пользоваться) → eBGP лучше iBGP → ближайший IGP next hop → …

**AS-Path** — список AS, через которые прошёл анонс: `65002 65010 15169`. Длина пути — грубая метрика; удлиняя свой путь (AS-path prepend), владелец сети делает канал менее предпочтительным.

## Route reflector

В AS из 50 роутеров полная сетка iBGP — 1225 сессий. **Route reflector (RR)** — роутер, которому разрешено передавать маршруты iBGP-соседей другим iBGP-клиентам. Клиенты держат сессии только с RR.

## Фильтрация и безопасность

- Провайдер принимает от клиента **только его** префиксы (prefix-list), иначе ошибка клиента может «угнать» чужие сети — такие утечки уже клали крупные сервисы.
- Атаки и инциденты: **BGP hijacking** (анонс чужих префиксов), **route leak**. Защита — фильтры, **RPKI** (криптографическая проверка, кто вправе анонсировать префикс), лимиты числа префиксов.
- В FRR для eBGP по умолчанию действует **`bgp ebgp-requires-policy`**: без политики маршруты не принимаются и не отправляются. Для лаборатории её отключают (`no bgp ebgp-requires-policy`), в продакшене — пишут route-map.

## Настройка

```text
router bgp 65001
 bgp router-id 1.1.1.1
 neighbor 10.0.12.2 remote-as 65002      ! eBGP: AS соседа другая
 network 10.1.1.0 mask 255.255.255.0
show ip bgp summary
show ip bgp
```

FRR:

```text
r1(config)# router bgp 65001
r1(config-router)# bgp router-id 1.1.1.1
r1(config-router)# no bgp ebgp-requires-policy
r1(config-router)# neighbor 10.0.12.2 remote-as 65002
r1(config-router)# address-family ipv4 unicast
r1(config-router-af)# network 10.1.1.0/24
r1# show bgp summary
r1# show bgp ipv4 unicast
```

## Практика

- [ ] Посмотреть лекцию №8 и задание практической работы №4
- [ ] Найти свой IP в интернете и посмотреть, в какой AS он находится и какой у неё AS-Path (bgp.he.net, RIPE Stat)
- [ ] Ответить на вопросы к практической работе №4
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
# FRRouting в «роутерах» задач: свой экземпляр FRR в каждом lab-<имя>, конфиг — /etc/frr/<имя>/.
# Управление как на Cisco: sudo vtysh -N <имя>. Процессы FRR завершает lab_net_reset вместе с пространством имён.
# lab_frr имя [строки frr.conf…] — запустить zebra, staticd, ripd, ospfd и bgpd с начальным конфигом
lab_frr() {
  local r=$1; shift
  rm -rf "/etc/frr/$r" "/var/run/frr/$r"; mkdir -p "/etc/frr/$r" "/var/run/frr/$r"
  printf 'zebra=yes\nstaticd=yes\nripd=yes\nospfd=yes\nbgpd=yes\nvtysh_enable=yes\n' > "/etc/frr/$r/daemons"
  { echo "frr defaults traditional"; echo "hostname $r"; printf '%s\n' "$@"; } > "/etc/frr/$r/frr.conf"
  touch "/etc/frr/$r/vtysh.conf"
  chown -R frr:frr "/etc/frr/$r" "/var/run/frr/$r"
  ip netns exec "lab-$r" sysctl -qw net.ipv4.ip_forward=1
  ip netns exec "lab-$r" /usr/lib/frr/frrinit.sh start "$r" >/dev/null 2>&1
  for i in $(seq 40); do vtysh -N "$r" -c 'show version' >/dev/null 2>&1 && return 0; sleep 0.25; done
}
# vty имя 'команда' — выполнить команду vtysh на роутере
vty() { vtysh -N "$1" -c "$2" 2>/dev/null; }
# p2p_ospf интерфейс… — строки конфига: OSPF на канале «точка-точка» с быстрыми таймерами (соседство за секунды)
p2p_ospf() { for i in "$@"; do printf 'interface %s\n ip ospf network point-to-point\n ip ospf hello-interval 1\n ip ospf dead-interval 4\nexit\n' "$i"; done; }
can() { ip netns exec "lab-$1" ping -c1 -W1 "$2" >/dev/null 2>&1; }
# vtyc имя 'команда'… — команды конфигурации FRR (как configure terminal на Cisco)
vtyc() { local r=$1; shift; local a=(); for c in "$@"; do a+=(-c "$c"); done; vtysh -N "$r" -c "configure terminal" "${a[@]}" -c end >/dev/null 2>&1; }
# AS65001: lab-r1 + lab-pc1 (10.1.1.0/24); AS65002: lab-r2 + lab-pc2 (10.2.2.0/24), канал r1–r2 — 10.0.12.0/30
lab_two_as() {
  for n in pc1 r1 r2 pc2; do lab_ns $n; done
  lab_link pc1 eth0 10.1.1.10/24 r1 eth0 10.1.1.1/24
  lab_link r1 eth1 10.0.12.1/30 r2 eth0 10.0.12.2/30
  lab_link r2 eth1 10.2.2.1/24 pc2 eth0 10.2.2.10/24
  ip -n lab-pc1 route add default via 10.1.1.1
  ip -n lab-pc2 route add default via 10.2.2.1
  lab_frr r1; lab_frr r2
}
bgp_state() { vty "$1" 'show bgp neighbors json' | python3 -c "import json,sys; print(json.load(sys.stdin).get('$2',{}).get('bgpState',''))" 2>/dev/null; }
as_path() { vty "$1" "show bgp ipv4 unicast $2 json" | python3 -c "import json,sys; d=json.load(sys.stdin); print(' '.join(str(p.get('aspath',{}).get('string','')) for p in d.get('paths',[]) if p.get('bestpath',{}).get('overall')))" 2>/dev/null; }
```

### Соединить две автономные системы

Две компании: **AS65001** (`lab-r1`, сеть `10.1.1.0/24`) и **AS65002** (`lab-r2`, сеть `10.2.2.0/24`), между ними канал `10.0.12.0/30` (r1 — `.1`, r2 — `.2`). Настройте **eBGP** между `lab-r1` и `lab-r2`, чтобы каждая AS анонсировала свою сеть и `lab-pc1` пинговал `lab-pc2`. Router ID — `1.1.1.1` и `2.2.2.2`. Консоль: `sudo vtysh -N r1`.

```bash setup
lab_net_reset
lab_two_as
```

```bash check
for n in pc1 r1 r2 pc2; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
vty r1 'show running-config' | grep -q '^router bgp 65001' || fail "На lab-r1 нет BGP с AS 65001"
vty r2 'show running-config' | grep -q '^router bgp 65002' || fail "На lab-r2 нет BGP с AS 65002"
for r in r1 r2; do ip -n lab-$r route | grep -q 'proto static' && fail "На $r есть статические маршруты — по условию только BGP"; done
for t in $(seq 40); do [ "$(bgp_state r1 10.0.12.2)" = Established ] && ip -n lab-r1 route | grep -q '^10\.2\.2\.0/24 .*proto bgp' && break; sleep 0.5; done
[ "$(bgp_state r1 10.0.12.2)" = Established ] || fail "Сессия BGP r1–r2 не установлена (состояние: $(bgp_state r1 10.0.12.2))"
ip -n lab-r1 route | grep -q '^10\.2\.2\.0/24 .*proto bgp' || fail "lab-r1 не получил по BGP сеть 10.2.2.0/24"
ip -n lab-r2 route | grep -q '^10\.1\.1\.0/24 .*proto bgp' || fail "lab-r2 не получил по BGP сеть 10.1.1.0/24"
[ "$(as_path r1 10.2.2.0/24)" = 65002 ] || fail "AS-Path сети 10.2.2.0/24 на lab-r1: «$(as_path r1 10.2.2.0/24)»"
can pc1 10.2.2.10 || fail "lab-pc1 не пингует lab-pc2"
ok "eBGP Established, AS-Path 10.2.2.0/24 = 65002"
```

```text hint
1. На каждом роутере запустить процесс BGP со своим номером AS и идентификатором роутера.
2. Описать соседа по его адресу на общем канале и номеру его AS. В FRR без политик eBGP-маршруты не принимаются и не отправляются — для лаборатории это требование отключают.
3. В семействе адресов IPv4 объявить свою сеть. Проверить состояние сессии и полученные маршруты.
```

```bash solution
sudo vtysh -N r1 -c 'configure terminal' -c 'router bgp 65001' -c 'bgp router-id 1.1.1.1' -c 'no bgp ebgp-requires-policy' -c 'neighbor 10.0.12.2 remote-as 65002' -c 'address-family ipv4 unicast' -c 'network 10.1.1.0/24' -c 'end'
sudo vtysh -N r2 -c 'configure terminal' -c 'router bgp 65002' -c 'bgp router-id 2.2.2.2' -c 'no bgp ebgp-requires-policy' -c 'neighbor 10.0.12.1 remote-as 65001' -c 'address-family ipv4 unicast' -c 'network 10.2.2.0/24' -c 'end'
sleep 6
sudo vtysh -N r1 -c 'show bgp summary'
sudo vtysh -N r1 -c 'show bgp ipv4 unicast'
sudo ip netns exec lab-pc1 ping -c2 10.2.2.10
```

```text review
Эталон: `router bgp <свой AS>`, `neighbor <адрес> remote-as <AS соседа>`, `network <своя сеть>` в `address-family ipv4 unicast`.

- `remote-as` другой — значит eBGP. В `show bgp ipv4 unicast` у сети 10.2.2.0/24 путь `65002 i`: одна AS, origin IGP.
- `network` объявляет сеть, только если она есть в таблице маршрутизации роутера (здесь — подключённая LAN).
- `no bgp ebgp-requires-policy` — только для лаборатории. В реальной сети на eBGP-сессиях всегда есть входящий и исходящий фильтр (route-map, prefix-list): принимать от соседа только его сети и отдавать только свои.
```

### Добавить роутер внутри AS — iBGP

В AS65002 появился второй роутер **`lab-r3`** с сетью `10.3.3.0/24` (за ним `lab-pc3`, `10.3.3.10`), он подключён к `lab-r2` каналом `10.0.23.0/30` (r2 — `.1`, r3 — `.2`). eBGP между AS65001 и AS65002 уже работает. Настройте **iBGP** между `lab-r2` и `lab-r3` (Router ID r3 — `3.3.3.3`), чтобы:

- AS65001 узнала сеть `10.3.3.0/24` (с AS-Path `65002`);
- `lab-pc1` пинговал `lab-pc3`.

```bash setup
lab_net_reset
lab_two_as
lab_ns r3; lab_ns pc3
lab_link r2 eth2 10.0.23.1/30 r3 eth0 10.0.23.2/30
lab_link r3 eth1 10.3.3.1/24 pc3 eth0 10.3.3.10/24
ip -n lab-pc3 route add default via 10.3.3.1
lab_frr r3
vtyc r1 "router bgp 65001" "bgp router-id 1.1.1.1" "no bgp ebgp-requires-policy" "neighbor 10.0.12.2 remote-as 65002" "address-family ipv4 unicast" "network 10.1.1.0/24"
vtyc r2 "router bgp 65002" "bgp router-id 2.2.2.2" "no bgp ebgp-requires-policy" "neighbor 10.0.12.1 remote-as 65001" "address-family ipv4 unicast" "network 10.2.2.0/24"
```

```bash check
for n in pc1 r1 r2 r3 pc3; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
vty r3 'show running-config' | grep -q '^router bgp 65002' || fail "На lab-r3 нет BGP в AS 65002"
for r in r1 r2 r3; do ip -n lab-$r route | grep -q 'proto static' && fail "На $r есть статические маршруты — по условию только BGP"; done
for t in $(seq 40); do [ "$(bgp_state r2 10.0.23.2)" = Established ] && can pc1 10.3.3.10 && break; sleep 0.5; done
[ "$(bgp_state r2 10.0.23.2)" = Established ] || fail "Сессия iBGP r2–r3 не установлена (состояние: $(bgp_state r2 10.0.23.2))"
ip -n lab-r1 route | grep -q '^10\.3\.3\.0/24 .*proto bgp' || fail "AS65001 (lab-r1) не знает сеть 10.3.3.0/24"
[ "$(as_path r1 10.3.3.0/24)" = 65002 ] || fail "AS-Path сети 10.3.3.0/24 на lab-r1: «$(as_path r1 10.3.3.0/24)»"
ip -n lab-r3 route | grep -q '^10\.1\.1\.0/24 .*proto bgp' || fail "lab-r3 не установил в таблицу маршрут к 10.1.1.0/24"
can pc1 10.3.3.10 || fail "lab-pc1 не пингует lab-pc3"
ok "iBGP r2–r3 Established, 10.3.3.0/24 виден в AS65001"
```

```text hint
1. На третьем роутере запустить BGP с тем же номером AS, что у второго, и описать второй роутер соседом; на втором — третий соседом с тем же номером AS (это и делает соседство внутренним).
2. Третий роутер объявляет свою сеть.
3. Маршруты, полученные по eBGP, второй роутер передаёт внутреннему соседу с исходным next hop — адресом в чужой AS, до которого третий роутер не знает пути. Попросить второй роутер подставлять себя как next hop для этого соседа.
```

```bash solution
sudo vtysh -N r3 -c 'configure terminal' -c 'router bgp 65002' -c 'bgp router-id 3.3.3.3' -c 'neighbor 10.0.23.1 remote-as 65002' -c 'address-family ipv4 unicast' -c 'network 10.3.3.0/24' -c 'end'
sudo vtysh -N r2 -c 'configure terminal' -c 'router bgp 65002' -c 'neighbor 10.0.23.2 remote-as 65002' -c 'address-family ipv4 unicast' -c 'neighbor 10.0.23.2 next-hop-self' -c 'end'
sleep 6
sudo vtysh -N r3 -c 'show bgp ipv4 unicast'
sudo vtysh -N r1 -c 'show bgp ipv4 unicast'
sudo ip netns exec lab-pc1 ping -c2 10.3.3.10
```

```text review
Эталон: iBGP-сессия r2–r3 (`remote-as 65002` с обеих сторон), `network 10.3.3.0/24` на r3 и `neighbor 10.0.23.2 next-hop-self` на r2.

- Без `next-hop-self` маршрут к 10.1.1.0/24 приходит на r3 с next hop `10.0.12.1` (адрес r1 в чужой AS). r3 не знает, как до него добраться, и маршрут в `show bgp` есть, но в таблицу маршрутизации не попадает (inaccessible).
- Альтернатива `next-hop-self` — IGP (OSPF) внутри AS, который знает пути до канала с соседней AS.
- r2 передаёт маршрут r3 соседу r1 по eBGP — с next hop на себя и с AS-Path `65002`: внутренние хопы в AS-Path не видны.
- iBGP-маршрут не передаётся другим iBGP-соседям: при трёх и более роутерах в AS нужна полная сетка или route reflector.
```

## Тест

### Что такое автономная система (AS)?
- [ ] Отдельный маршрутизатор
- [x] Сеть под единым управлением со своей политикой маршрутизации и номером ASN
- [ ] Подсеть /24
- [ ] Зона OSPF
> Провайдер, крупная компания, облако.

### На каком порту и протоколе устанавливается соседство BGP?
- [ ] UDP 520
- [x] TCP 179
- [ ] IP-протокол 89
- [ ] TCP 22
> BGP опирается на надёжную доставку TCP.

### Чем eBGP отличается от iBGP?
- [x] eBGP — между разными AS, iBGP — между роутерами одной AS
- [ ] eBGP шифрован
- [ ] iBGP работает только с OSPF
- [ ] Это одно и то же
> Признак — совпадает ли remote-as с собственным AS.

### Какой диапазон номеров AS частный (2-байтовый)?
- [ ] 1–1023
- [x] 64512–65534
- [ ] 65535–70000
- [ ] 100–200
> Используется внутри организаций и в лабораториях.

### Что такое AS-Path?
- [ ] Список роутеров пути
- [x] Список автономных систем, через которые прошёл анонс маршрута
- [ ] Путь к файлу конфигурации
- [ ] Номер текущей AS
> Используется для выбора пути и защиты от петель.

### Как BGP защищается от петель между AS?
- [ ] TTL
- [x] Отбрасывает маршрут, если в его AS-Path уже есть собственный номер AS
- [ ] Split horizon
- [ ] Holddown-таймер
> Своя AS в пути — значит анонс вернулся.

### Зачем next-hop-self на iBGP-сессии?
- [ ] Для шифрования
- [x] Чтобы роутер подставлял себя как next hop для внешних маршрутов — иначе iBGP-сосед может не знать пути до next hop в чужой AS
- [ ] Чтобы ускорить установку сессии
- [ ] Для выбора DR
> Альтернатива — IGP внутри AS.

### Почему в AS с многими роутерами используют route reflector?
- [ ] Чтобы шифровать маршруты
- [x] iBGP-маршрут не передаётся другим iBGP-соседям, поэтому нужна полная сетка; RR избавляет от неё
- [ ] Чтобы связать разные AS
- [ ] Для балансировки трафика
> RR передаёт маршруты своим клиентам.

### Какой минимальный префикс стоит анонсировать в интернет, чтобы его не отфильтровали?
- [ ] /32
- [ ] /28
- [x] /24
- [ ] /8
> Более мелкие префиксы большинство провайдеров не принимает.

### Каким атрибутом внутри AS выбирают, через какого провайдера выходить наружу?
- [ ] MED
- [x] Local preference — чем больше, тем предпочтительнее
- [ ] AS-Path
- [ ] Origin
> MED — подсказка соседу, каким входом пользоваться.

### Что такое BGP hijacking?
- [ ] Перехват пароля роутера
- [x] Анонс чужих префиксов, из-за которого трафик к ним уходит не туда
- [ ] Перегрузка сессии BGP
- [ ] Отключение route reflector
> Защита — фильтрация префиксов и RPKI.

### Какое административное расстояние у eBGP и iBGP на Cisco?
- [x] eBGP — 20, iBGP — 200
- [ ] Оба — 110
- [ ] eBGP — 200, iBGP — 20
- [ ] Оба — 1
> Внешний маршрут от соседней AS считается надёжнее внутреннего.

### Какое финальное состояние сессии BGP означает, что соседи обмениваются маршрутами?
= Established
> До него: Idle, Connect, Active, OpenSent, OpenConfirm.
