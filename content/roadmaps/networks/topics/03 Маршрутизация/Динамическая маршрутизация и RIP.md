---
title: Динамическая маршрутизация и RIP
slug: dinamicheskaya-marshrutizaciya-i-rip
description: Зачем протоколы маршрутизации, их классификация (IGP и EGP, дистанционно-векторные и состояния каналов), протокол RIP — версии, метрика в хопах, таймеры, split horizon, poison reverse, пассивные интерфейсы и атаки на RIP.
duration: 120
level: Средний
quizSize: 10
materials:
  - title: Видеолекция №6 — динамическая маршрутизация, протокол RIP
    url: https://sadykov.notion.site/2800c94ab4194b9980beca0fd31cabee
    type: видео
  - title: Практическая работа №3 — Dynamic Routing
    url: https://sadykov.notion.site/3efe4aa833864b5db778099db095f399
    type: статья
  - title: FRRouting — RIP
    url: https://docs.frrouting.org/en/latest/ripd.html
    type: документация
---

# Динамическая маршрутизация и RIP

Статические маршруты хороши для пяти роутеров. Когда их сотни, а каналы иногда падают, маршрутизаторы должны **сами** рассказывать друг другу о сетях и обходить аварии. Это делают **протоколы динамической маршрутизации**.

## Классификация

| Признак | Варианты |
| --- | --- |
| Где работает | **IGP** — внутри одной организации (RIP, OSPF, IS-IS, EIGRP); **EGP** — между организациями (BGP) |
| Как считает путь | **дистанционно-векторные** (RIP, EIGRP): «сеть X в N шагах от меня», знают только соседей; **состояния каналов** (OSPF, IS-IS): каждый знает карту всей сети и сам считает кратчайший путь; **path-vector** (BGP): путь — список автономных систем |
| Маски | классовые (RIPv1) и бесклассовые (RIPv2, OSPF, BGP) |

## RIP (Routing Information Protocol)

- **Метрика — число хопов** (маршрутизаторов до сети). Максимум **15**, значение **16 = недостижимо**. Поэтому RIP годится только для небольших сетей.
- Каждые **30 секунд** роутер отправляет соседям **всю** свою таблицу (UDP 520).
- **RIPv1** — классовый, broadcast, без масок и аутентификации. **RIPv2** — бесклассовый (передаёт маску), multicast `224.0.0.9`, поддерживает аутентификацию. **RIPng** — для IPv6.
- Административное расстояние — **120**.

**Таймеры** (Cisco, по умолчанию): update — 30 с; **invalid** — 180 с (маршрут без обновлений помечается недостижимым); **holddown** — 180 с (не верить «улучшениям» сразу после пропажи маршрута); **flush** — 240 с (удалить из таблицы). Сходимость — минуты: главный минус RIP.

### Защита от петель

Дистанционно-векторные протоколы страдают от **счёта до бесконечности**: роутеры передают друг другу устаревшие сведения о пропавшей сети, увеличивая метрику, пока она не дорастёт до 16.

- **Split horizon (расщепление горизонта)** — не анонсировать сеть обратно в тот интерфейс, откуда о ней узнали.
- **Poison reverse (отравленный маршрут)** — анонсировать её обратно, но с метрикой 16: «через меня туда не ходи».
- **Triggered updates** — при изменении отправлять обновление сразу, не дожидаясь 30 секунд.
- **Holddown** — временно игнорировать сведения о только что пропавшем маршруте.

### Почему RIP почти не используют

Ограничение 15 хопов, медленная сходимость, вся таблица каждые 30 секунд, метрика не учитывает скорость каналов (два хопа по 10 Гбит/с «хуже» одного по 1 Мбит/с). На смену пришёл OSPF. RIP знают для экзамена и встречают в старых и маленьких сетях.

### Атаки и защита

Без аутентификации любой узел в сегменте может прислать RIP-обновление и перенаправить трафик через себя. Защита: **пассивные интерфейсы** в сторону пользователей (не отправлять туда обновлений и не принимать их), аутентификация RIPv2 (MD5).

## Настройка

```text
router rip
 version 2
 network 10.0.0.0             ! на Cisco — классовая сеть
 passive-interface Gi0/0      ! в сторону пользователей
 no auto-summary
show ip route rip              ! маршруты с буквой R
show ip protocols
```

FRR (в лабораториях, `sudo vtysh -N r1`):

```text
r1# configure terminal
r1(config)# router rip
r1(config-router)# version 2
r1(config-router)# network 10.0.12.0/30
r1(config-router)# network 10.1.1.0/24
r1(config-router)# passive-interface eth0
r1(config-router)# end
r1# show ip rip
r1# show ip rip status
```

## Практика

- [ ] Посмотреть лекцию №6 и задание практической работы №3
- [ ] Ответить письменно на вопросы к практической работе №3 про RIP
- [ ] На бумаге: цепочка из 17 роутеров с RIP — какие сети недостижимы и почему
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
# цепочка lab-pc1 — lab-r1 — lab-r2 — lab-r3 — lab-pc2, на роутерах FRR без маршрутизации
lab_chain() {
  for n in pc1 r1 r2 r3 pc2; do lab_ns $n; done
  lab_link pc1 eth0 10.1.1.10/24 r1 eth0 10.1.1.1/24
  lab_link r1 eth1 10.0.12.1/30 r2 eth0 10.0.12.2/30
  lab_link r2 eth1 10.0.23.1/30 r3 eth0 10.0.23.2/30
  lab_link r3 eth1 10.3.3.1/24 pc2 eth0 10.3.3.10/24
  ip -n lab-pc1 route add default via 10.1.1.1
  ip -n lab-pc2 route add default via 10.3.3.1
  for r in r1 r2 r3; do lab_frr $r; done
}
```

### Включить RIP

Цепочка `lab-pc1 (10.1.1.10) — lab-r1 — lab-r2 — lab-r3 — lab-pc2 (10.3.3.10)` без маршрутов. Настройте на всех трёх роутерах **RIP версии 2** (не статические маршруты), чтобы `lab-pc1` и `lab-pc2` пинговали друг друга.

Сети: LAN `lab-r1` — `10.1.1.0/24` (`eth0`), канал r1–r2 — `10.0.12.0/30`, канал r2–r3 — `10.0.23.0/30`, LAN `lab-r3` — `10.3.3.0/24` (`eth1`). Консоль: `sudo vtysh -N r1`.

```bash setup
lab_net_reset
lab_chain
```

```bash check
for n in pc1 r1 r2 r3 pc2; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
for r in r1 r2 r3; do
  vty $r 'show running-config' | grep -q '^router rip' || fail "На $r не настроен RIP"
  vty $r 'show running-config' | grep -qE '^ *version 2' || fail "На $r RIP не версии 2"
  ip -n lab-$r route | grep -q 'proto static' && fail "На $r есть статические маршруты — по условию только RIP"
done
for i in $(seq 40); do can pc1 10.3.3.10 && break; sleep 0.5; done
ip -n lab-r1 route | grep -q '^10\.3\.3\.0/24 .*proto rip' || fail "lab-r1 не выучил по RIP сеть 10.3.3.0/24"
ip -n lab-r3 route | grep -q '^10\.1\.1\.0/24 .*proto rip' || fail "lab-r3 не выучил по RIP сеть 10.1.1.0/24"
can pc1 10.3.3.10 || fail "lab-pc1 не пингует lab-pc2"
ok "RIPv2: lab-r1 и lab-r3 знают сети друг друга, $(vty r1 'show ip route 10.3.3.0/24' | grep -o 'metric [0-9]*' | head -1)"
```

```text hint
1. На каждом роутере включить процесс RIP и выбрать вторую версию.
2. Перечислить сети, подключённые к этому роутеру: по ним роутер будет и рассылать обновления, и анонсировать сами эти сети.
3. Подождать несколько секунд и посмотреть маршруты, выученные по RIP, на крайних роутерах.
```

```bash solution
sudo vtysh -N r1 -c 'configure terminal' -c 'router rip' -c 'version 2' -c 'network 10.1.1.0/24' -c 'network 10.0.12.0/30' -c 'end'
sudo vtysh -N r2 -c 'configure terminal' -c 'router rip' -c 'version 2' -c 'network 10.0.12.0/30' -c 'network 10.0.23.0/30' -c 'end'
sudo vtysh -N r3 -c 'configure terminal' -c 'router rip' -c 'version 2' -c 'network 10.0.23.0/30' -c 'network 10.3.3.0/24' -c 'end'
sleep 8
sudo vtysh -N r1 -c 'show ip rip'
sudo ip netns exec lab-pc1 ping -c2 10.3.3.10
```

```text review
Эталон: `router rip`, `version 2` и `network <сеть>` для каждой подключённой сети на каждом роутере.

- `network` в RIP значит две вещи: «включи RIP на интерфейсах в этой сети» и «анонсируй её соседям». Забыли LAN — соседи о ней не узнают.
- В `show ip rip` у сети 10.3.3.0/24 на `lab-r1` метрика 3: два роутера до неё + 1. Буква R в `show ip route` — маршрут RIP.
- Метрика RIP — только хопы: путь через 15 роутеров уже последний возможный.
```

### Не отправлять обновления пользователям

RIP на цепочке уже работает. Но сейчас `lab-r1` и `lab-r3` рассылают RIP-обновления и в сторону компьютеров — любой компьютер в LAN может прочитать таблицу маршрутов или прислать поддельный маршрут. Запретите RIP на интерфейсах в сторону LAN (`eth0` у `lab-r1`, `eth1` у `lab-r3`), **не убирая** сами LAN из анонсов — соседи должны по-прежнему знать эти сети.

```bash setup
lab_net_reset
lab_chain
vtyc r1 "router rip" "version 2" "network 10.1.1.0/24" "network 10.0.12.0/30"
vtyc r2 "router rip" "version 2" "network 10.0.12.0/30" "network 10.0.23.0/30"
vtyc r3 "router rip" "version 2" "network 10.0.23.0/30" "network 10.3.3.0/24"
```

```bash check
for n in pc1 r1 r2 r3 pc2; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
vty r1 'show running-config' | grep -qE '^ *passive-interface eth0' || fail "На lab-r1 RIP по-прежнему работает в сторону LAN"
vty r3 'show running-config' | grep -qE '^ *passive-interface eth1' || fail "На lab-r3 RIP по-прежнему работает в сторону LAN"
vty r1 'show running-config' | grep -qE '^ *passive-interface eth1' && fail "На lab-r1 RIP выключен и в сторону lab-r2"
for i in $(seq 40); do can pc1 10.3.3.10 && break; sleep 0.5; done
ip -n lab-r1 route | grep -q '^10\.3\.3\.0/24 .*proto rip' || fail "lab-r1 больше не знает сеть 10.3.3.0/24"
ip -n lab-r3 route | grep -q '^10\.1\.1\.0/24 .*proto rip' || fail "lab-r3 больше не знает сеть 10.1.1.0/24"
can pc1 10.3.3.10 || fail "lab-pc1 не пингует lab-pc2"
ok "обновления RIP не уходят в LAN, сети по-прежнему анонсируются"
```

```text hint
1. В настройках процесса RIP есть режим интерфейса «только слушать сеть, но не рассылать обновления».
2. Включить его на роутерах для интерфейсов в сторону компьютеров и убедиться, что маршруты к LAN у соседей остались.
```

```bash solution
sudo vtysh -N r1 -c 'configure terminal' -c 'router rip' -c 'passive-interface eth0' -c 'end'
sudo vtysh -N r3 -c 'configure terminal' -c 'router rip' -c 'passive-interface eth1' -c 'end'
sudo vtysh -N r1 -c 'show ip rip status' | grep -A2 -i passive
sudo ip netns exec lab-pc1 ping -c2 10.3.3.10
```

```text review
Эталон: `passive-interface eth0` на `lab-r1` и `passive-interface eth1` на `lab-r3`.

- Пассивный интерфейс в RIP не отправляет обновления (в FRR и не принимает), но его сеть по-прежнему анонсируется через остальные интерфейсы.
- Удалить `network 10.1.1.0/24` — неверно: сеть пропадёт из анонсов, `lab-r3` её не узнает.
- Тот же приём есть в OSPF (`passive-interface`) — на интерфейсах к пользователям его включают всегда. Дополнительно RIPv2 и OSPF поддерживают аутентификацию соседей.
```

## Тест

### Что используется как метрика в RIP?
- [ ] Пропускная способность канала
- [x] Число хопов (маршрутизаторов) до сети
- [ ] Задержка
- [ ] Стоимость, заданная администратором
> Поэтому RIP не учитывает скорость каналов.

### Какое значение метрики в RIP означает «сеть недостижима»?
= 16
> Максимальная рабочая метрика — 15 хопов.

### Как часто RIP рассылает обновления по умолчанию?
- [ ] Каждую секунду
- [x] Каждые 30 секунд
- [ ] Каждые 10 минут
- [ ] Только при изменениях
> Плюс triggered updates при изменениях.

### Чем RIPv2 отличается от RIPv1?
- [ ] v2 использует OSPF
- [x] v2 бесклассовый (передаёт маску), рассылает multicast 224.0.0.9 и поддерживает аутентификацию
- [ ] v2 работает только в IPv6
- [ ] Ничем
> RIPv1 — классовый, broadcast.

### К какому типу протоколов относится RIP?
- [x] Дистанционно-векторный IGP
- [ ] Протокол состояния каналов
- [ ] EGP
- [ ] Path-vector
> Каждый роутер знает только то, что сказали соседи.

### Что такое split horizon?
- [ ] Деление сети на зоны
- [x] Не анонсировать маршрут обратно в интерфейс, через который о нём узнали
- [ ] Отправлять обновления только соседям с меньшим ID
- [ ] Деление трафика между двумя путями
> Защищает от петель маршрутизации.

### Что такое poison reverse?
- [ ] Атака на RIP
- [x] Анонсировать маршрут обратно с метрикой 16 — «через меня недостижимо»
- [ ] Удаление маршрута из таблицы
- [ ] Шифрование обновлений
> Ускоряет отказ от плохих маршрутов.

### Какое административное расстояние у RIP на Cisco?
- [ ] 1
- [ ] 110
- [x] 120
- [ ] 200
> Маршрут OSPF (110) к той же сети победит маршрут RIP.

### Почему RIP почти не используют в современных сетях?
- [ ] Он платный
- [x] Ограничение 15 хопов, медленная сходимость, метрика без учёта скорости каналов
- [ ] Он не поддерживает IPv4
- [ ] Он работает только с Cisco
> Ему на смену пришёл OSPF.

### Через сколько секунд по умолчанию маршрут RIP без обновлений становится недействительным (invalid)?
- [ ] 30
- [x] 180
- [ ] 240
- [ ] 60
> Удаляется из таблицы через 240 секунд (flush).

### Что делает passive-interface в RIP?
- [ ] Удаляет сеть интерфейса из анонсов
- [x] Не отправляет обновления в этот интерфейс, но сеть продолжает анонсироваться соседям
- [ ] Выключает интерфейс
- [ ] Включает аутентификацию
> Ставится на интерфейсы в сторону пользователей.

### На каком порту и протоколе работает RIP?
- [ ] TCP 179
- [x] UDP 520
- [ ] IP 89
- [ ] UDP 67
> TCP 179 — BGP, протокол 89 — OSPF.

### Что значит «счёт до бесконечности»?
- [ ] Бесконечный TTL
- [x] После пропажи сети роутеры пересылают друг другу устаревшие сведения о ней, наращивая метрику до 16
- [ ] Переполнение таблицы маршрутов
- [ ] Ошибка в расчёте маски
> Борются split horizon, poison reverse, holddown и triggered updates.
