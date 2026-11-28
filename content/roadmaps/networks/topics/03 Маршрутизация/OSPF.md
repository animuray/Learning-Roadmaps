---
title: OSPF
slug: ospf
description: Протокол состояния каналов OSPF — соседство и hello, LSA и база LSDB, алгоритм Дейкстры, стоимость, зоны и магистральная зона 0, DR и BDR, типы маршрутов, редистрибуция и совместная работа с RIP.
duration: 150
level: Средний
quizSize: 10
materials:
  - title: Видеолекция №7 — протоколы RIP и OSPF
    url: https://sadykov.notion.site/ba1f93d1f9b64ef3a1298e5ad55ad539
    type: видео
  - title: Практическая работа №3 — Dynamic Routing
    url: https://sadykov.notion.site/3efe4aa833864b5db778099db095f399
    type: статья
  - title: FRRouting — OSPFv2
    url: https://docs.frrouting.org/en/latest/ospfd.html
    type: документация
---

# OSPF

**OSPF (Open Shortest Path First)** — главный открытый протокол маршрутизации внутри организации. В отличие от RIP, каждый роутер знает **карту всей сети** (или своей зоны) и сам считает кратчайшие пути алгоритмом **Дейкстры**.

## Как работает

1. **Соседство.** Роутеры рассылают **hello** (multicast `224.0.0.5`, IP-протокол **89**) каждые **10 секунд**; сосед считается пропавшим через **40 секунд** без hello (dead interval). Чтобы стать соседями, у них должны совпадать подсеть, зона, таймеры hello/dead, тип сети, MTU и аутентификация.
2. **Обмен LSA.** Каждый роутер описывает свои каналы в **LSA (Link State Advertisement)** и рассылает их по зоне. Все LSA образуют **LSDB** — базу состояния каналов; у всех роутеров зоны она одинаковая.
3. **SPF.** Каждый роутер запускает **алгоритм Дейкстры** (SPF) по LSDB и строит дерево кратчайших путей с собой в корне. Отсюда — маршруты.
4. При изменении (упал канал) рассылается только изменённый LSA — сходимость за секунды.

Состояния соседа: Down → Init → 2-Way → ExStart → Exchange → Loading → **Full**.

## Метрика — стоимость (cost)

Стоимость интерфейса = **опорная полоса / скорость интерфейса**. Опорная полоса по умолчанию 100 Мбит/с, поэтому 100 Мбит/с, 1 и 10 Гбит/с получают одинаковую стоимость 1 — на современных сетях её увеличивают: `auto-cost reference-bandwidth 100000`. Стоимость пути — сумма стоимостей **исходящих** интерфейсов по пути. Её можно задать вручную: `ip ospf cost 100` — так управляют тем, какой путь основной, а какой резервный.

Административное расстояние OSPF — **110**.

## DR и BDR

В сети с множественным доступом (Ethernet-сегмент с несколькими роутерами) каждый с каждым обменивался бы LSA. Поэтому выбираются **DR (Designated Router)** и **BDR (Backup DR)**: остальные (DROther) устанавливают Full-соседство только с ними. Выбор — по наибольшему приоритету интерфейса, затем по наибольшему Router ID. На канале «точка-точка» (`ip ospf network point-to-point`) DR не выбирается — соседство поднимается быстрее.

**Router ID** — 32-битный идентификатор роутера: задаётся вручную, иначе — наибольший адрес loopback или интерфейса.

## Зоны

Большую сеть делят на **зоны (areas)**, чтобы LSDB и пересчёты оставались небольшими:

- **Area 0 (backbone)** — магистральная зона; все остальные зоны подключаются к ней.
- **ABR (Area Border Router)** — роутер на границе зон, суммирует маршруты между ними (`area 1 range …`).
- **ASBR** — роутер, приносящий в OSPF внешние маршруты (из RIP, BGP, статические) — **редистрибуция**.
- Тупиковые зоны: **stub**, **totally stubby**, **NSSA** — меньше внешних маршрутов внутри зоны.

Типы маршрутов на Cisco: **O** — внутри зоны, **O IA** — из другой зоны, **O E1 / O E2** — внешние (E2 — стоимость только внешняя, E1 — внешняя плюс внутренняя).

## Редистрибуция

Когда в сети работают два протокола (например, старый сегмент на RIP и новый на OSPF), на граничном роутере маршруты одного **перераспределяют** в другой: `redistribute rip` в OSPF и `redistribute ospf` в RIP (с метрикой). Ошибки редистрибуции — источник петель, поэтому её делают в одной точке и фильтруют.

## Настройка

```text
router ospf 1
 router-id 1.1.1.1
 network 10.0.12.0 0.0.0.3 area 0     ! обратная маска!
 network 10.1.1.0 0.0.0.255 area 0
 passive-interface Gi0/0
interface Gi0/1
 ip ospf cost 100
show ip ospf neighbor
show ip route ospf
```

FRR:

```text
r1(config)# router ospf
r1(config-router)# ospf router-id 1.1.1.1
r1(config-router)# network 10.0.12.0/30 area 0
r1(config-router)# network 10.1.1.0/24 area 0
r1(config)# interface eth1
r1(config-if)# ip ospf cost 100
r1# show ip ospf neighbor
r1# show ip route ospf
```

## Практика

- [ ] Посмотреть лекцию №7
- [ ] Ответить на вопросы к практической работе №3 про OSPF: DR/BDR, LSDB, метрики, типы маршрутов
- [ ] Посчитать вручную кратчайший путь алгоритмом Дейкстры для схемы из 5 роутеров со стоимостями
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
# ромб: lab-pc1 — lab-r1, r1 — r2 и r1 — r3, r2 — r4 и r3 — r4, lab-r4 — lab-pc2
# каналы «точка-точка» с быстрыми таймерами OSPF уже настроены на интерфейсах
lab_diamond() {
  for n in pc1 r1 r2 r3 r4 pc2; do lab_ns $n; done
  lab_link pc1 eth0 10.1.1.10/24 r1 eth0 10.1.1.1/24
  lab_link r1 eth1 10.0.12.1/30 r2 eth0 10.0.12.2/30
  lab_link r1 eth2 10.0.13.1/30 r3 eth0 10.0.13.2/30
  lab_link r2 eth1 10.0.24.1/30 r4 eth0 10.0.24.2/30
  lab_link r3 eth1 10.0.34.1/30 r4 eth1 10.0.34.2/30
  lab_link r4 eth2 10.4.4.1/24 pc2 eth0 10.4.4.10/24
  ip -n lab-pc1 route add default via 10.1.1.1
  ip -n lab-pc2 route add default via 10.4.4.1
  lab_frr r1 "$(p2p_ospf eth1 eth2)"
  lab_frr r2 "$(p2p_ospf eth0 eth1)"
  lab_frr r3 "$(p2p_ospf eth0 eth1)"
  lab_frr r4 "$(p2p_ospf eth0 eth1)"
}
full_count() { vty "$1" 'show ip ospf neighbor' | grep -c 'Full'; }
via() { ip -n "lab-$1" route get "$2" 2>/dev/null | grep -o 'via [0-9.]*' | cut -d' ' -f2; }
```

### Поднять OSPF

Четыре роутера соединены ромбом: `lab-r1` связан с `lab-r2` и `lab-r3`, оба они — с `lab-r4`. За `lab-r1` — `lab-pc1` (`10.1.1.10`), за `lab-r4` — `lab-pc2` (`10.4.4.10`). Маршрутов нет. Настройте **OSPF в зоне 0** на всех роутерах, чтобы `lab-pc1` и `lab-pc2` пинговали друг друга, а у каждого роутера было соседство (Full) со всеми, с кем у него есть канал.

Сети: `10.1.1.0/24` (LAN r1), `10.0.12.0/30`, `10.0.13.0/30`, `10.0.24.0/30`, `10.0.34.0/30`, `10.4.4.0/24` (LAN r4). Задайте Router ID `1.1.1.1`…`4.4.4.4`. Консоль: `sudo vtysh -N r1`.

```bash setup
lab_net_reset
lab_diamond
```

```bash check
for n in pc1 r1 r2 r3 r4 pc2; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
for i in 1 2 3 4; do
  vty r$i 'show running-config' | grep -q '^router ospf' || fail "На r$i не настроен OSPF"
  vty r$i 'show ip ospf' | grep -q "Router ID: $i.$i.$i.$i" || fail "Router ID r$i не $i.$i.$i.$i"
  ip -n lab-r$i route | grep -q 'proto static' && fail "На r$i есть статические маршруты — по условию только OSPF"
done
for t in $(seq 30); do [ "$(full_count r1)" = 2 ] && [ "$(full_count r4)" = 2 ] && can pc1 10.4.4.10 && break; sleep 0.5; done
for i in 1 2 3 4; do [ "$(full_count r$i)" = 2 ] || fail "У r$i соседей в состоянии Full: $(full_count r$i) из 2"; done
ip -n lab-r1 route | grep -q '^10\.4\.4\.0/24 .*proto ospf' || fail "lab-r1 не выучил по OSPF сеть 10.4.4.0/24"
can pc1 10.4.4.10 || fail "lab-pc1 не пингует lab-pc2"
ok "OSPF area 0: все соседства Full, lab-pc1 ↔ lab-pc2"
```

```text hint
1. На каждом роутере включить процесс OSPF и задать идентификатор роутера.
2. Включить OSPF в зоне 0 для всех подключённых к роутеру сетей (включая LAN, иначе соседи о ней не узнают).
3. Проверить список соседей на каждом роутере и маршруты OSPF на крайних.
```

```bash solution
sudo vtysh -N r1 -c 'configure terminal' -c 'router ospf' -c 'ospf router-id 1.1.1.1' -c 'network 10.1.1.0/24 area 0' -c 'network 10.0.12.0/30 area 0' -c 'network 10.0.13.0/30 area 0' -c 'end'
sudo vtysh -N r2 -c 'configure terminal' -c 'router ospf' -c 'ospf router-id 2.2.2.2' -c 'network 10.0.12.0/30 area 0' -c 'network 10.0.24.0/30 area 0' -c 'end'
sudo vtysh -N r3 -c 'configure terminal' -c 'router ospf' -c 'ospf router-id 3.3.3.3' -c 'network 10.0.13.0/30 area 0' -c 'network 10.0.34.0/30 area 0' -c 'end'
sudo vtysh -N r4 -c 'configure terminal' -c 'router ospf' -c 'ospf router-id 4.4.4.4' -c 'network 10.0.24.0/30 area 0' -c 'network 10.0.34.0/30 area 0' -c 'network 10.4.4.0/24 area 0' -c 'end'
sleep 8
sudo vtysh -N r1 -c 'show ip ospf neighbor'
sudo vtysh -N r1 -c 'show ip route ospf'
```

```text review
Эталон: на каждом роутере `router ospf`, `ospf router-id N.N.N.N` и `network <сеть> area 0` для всех подключённых сетей.

- В `show ip route ospf` на `lab-r1` у сети 10.4.4.0/24 **два next hop** — через r2 и через r3: пути равной стоимости, OSPF использует оба (ECMP).
- Соседство не поднимается, если не совпадают зона, подсеть, таймеры hello/dead, тип сети или MTU — первым делом сверяют их (`show ip ospf interface`).
- На Cisco `network` пишется с **обратной маской**: `network 10.0.12.0 0.0.0.3 area 0`.
```

### Сделать путь через r3 резервным

OSPF в ромбе уже работает и делит трафик между путями через `lab-r2` и `lab-r3` поровну. Канал через `lab-r3` медленный, поэтому сделайте его **резервным**: трафик между `lab-pc1` и `lab-pc2` **в обе стороны** должен идти через `lab-r2`, а через `lab-r3` — только если путь через `lab-r2` пропадёт. Меняйте только **стоимость (cost)** интерфейсов; проверка ненадолго отключит канал r1–r2.

```bash setup
lab_net_reset
lab_diamond
vtyc r1 "router ospf" "ospf router-id 1.1.1.1" "network 10.1.1.0/24 area 0" "network 10.0.12.0/30 area 0" "network 10.0.13.0/30 area 0"
vtyc r2 "router ospf" "ospf router-id 2.2.2.2" "network 10.0.12.0/30 area 0" "network 10.0.24.0/30 area 0"
vtyc r3 "router ospf" "ospf router-id 3.3.3.3" "network 10.0.13.0/30 area 0" "network 10.0.34.0/30 area 0"
vtyc r4 "router ospf" "ospf router-id 4.4.4.4" "network 10.0.24.0/30 area 0" "network 10.0.34.0/30 area 0" "network 10.4.4.0/24 area 0"
```

```bash check
for n in pc1 r1 r2 r3 r4 pc2; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
for i in 1 2 3 4; do ip -n lab-r$i route | grep -q 'proto static' && fail "На r$i есть статические маршруты — меняйте только стоимость OSPF"; done
for t in $(seq 20); do [ "$(via r1 10.4.4.10)" = 10.0.12.2 ] && [ "$(via r4 10.1.1.10)" = 10.0.24.1 ] && break; sleep 0.5; done
[ "$(via r1 10.4.4.10)" = 10.0.12.2 ] || fail "lab-r1 отправляет трафик к lab-pc2 не только через lab-r2"
ip -n lab-r1 route show 10.4.4.0/24 | grep -q '10\.0\.13\.2' && fail "У lab-r1 путь через lab-r3 всё ещё равноценный"
[ "$(via r4 10.1.1.10)" = 10.0.24.1 ] || fail "lab-r4 отправляет трафик к lab-pc1 не только через lab-r2"
ip -n lab-r4 route show 10.1.1.0/24 | grep -q '10\.0\.34\.1' && fail "У lab-r4 путь через lab-r3 всё ещё равноценный"
can pc1 10.4.4.10 || fail "lab-pc1 не пингует lab-pc2"
ip -n lab-r2 link set eth0 down
ok_failover=0
for t in $(seq 30); do [ "$(via r1 10.4.4.10)" = 10.0.13.2 ] && can pc1 10.4.4.10 && { ok_failover=1; break; }; sleep 0.5; done
ip -n lab-r2 link set eth0 up
[ $ok_failover = 1 ] || fail "При обрыве канала r1–r2 трафик не переключился на lab-r3"
ok "основной путь — через lab-r2, при обрыве — через lab-r3"
```

```text hint
1. Посмотреть таблицу маршрутов OSPF на крайних роутерах: сейчас у удалённой LAN два равноценных пути.
2. Стоимость пути складывается из стоимостей исходящих интерфейсов. Увеличить стоимость так, чтобы путь через третий роутер стал дороже в обоих направлениях.
3. Проще всего — поднять стоимость интерфейсов, ведущих в «медленный» роутер, на обоих крайних роутерах (или на обоих интерфейсах самого медленного роутера).
```

```bash solution
sudo vtysh -N r1 -c 'configure terminal' -c 'interface eth2' -c 'ip ospf cost 100' -c 'end'
sudo vtysh -N r4 -c 'configure terminal' -c 'interface eth1' -c 'ip ospf cost 100' -c 'end'
sleep 4
sudo vtysh -N r1 -c 'show ip route 10.4.4.0/24'
sudo ip netns exec lab-r1 ip route get 10.4.4.10
```

```text review
Эталон: `ip ospf cost 100` на `eth2` у `lab-r1` (в сторону r3) и на `eth1` у `lab-r4` (тоже в сторону r3).

- Стоимость считается по **исходящим** интерфейсам: путь r1→r4 через r3 = cost(r1:eth2) + cost(r3:eth1). Поэтому для обоих направлений правят интерфейсы на обоих концах.
- Другой вариант — поднять стоимость обоих интерфейсов самого `lab-r3`: результат тот же, и «медленный» роутер описан в одном месте.
- В проверке канал r1–r2 опускали: через несколько секунд (dead interval) OSPF перестроился через `lab-r3` — резерв работает сам, без вмешательства.
```

## Тест

### К какому типу протоколов относится OSPF?
- [ ] Дистанционно-векторный
- [x] Протокол состояния каналов (link-state), IGP
- [ ] Path-vector, EGP
- [ ] Протокол канального уровня
> Каждый роутер знает топологию своей зоны.

### Каким алгоритмом OSPF считает кратчайшие пути?
= Дейкстры
= алгоритм Дейкстры
= SPF
= Dijkstra
> Shortest Path First по базе LSDB.

### Что такое LSDB?
- [ ] Таблица MAC-адресов
- [x] База состояния каналов: все LSA зоны, одинаковая у всех её роутеров
- [ ] Список соседей
- [ ] Журнал ошибок OSPF
> По ней каждый роутер запускает SPF.

### Какой hello-интервал и dead-интервал у OSPF на Ethernet по умолчанию?
- [x] 10 и 40 секунд
- [ ] 30 и 180 секунд
- [ ] 1 и 3 секунды
- [ ] 5 и 15 секунд
> У соседей они должны совпадать.

### Как вычисляется метрика (cost) OSPF по умолчанию?
- [ ] Число хопов
- [x] Опорная полоса (100 Мбит/с) делённая на скорость интерфейса; стоимость пути — сумма по исходящим интерфейсам
- [ ] Задержка в миллисекундах
- [ ] Всегда 1
> На быстрых сетях опорную полосу увеличивают (auto-cost reference-bandwidth).

### Зачем в OSPF выбираются DR и BDR?
- [ ] Для балансировки трафика
- [x] Чтобы в сегменте с несколькими роутерами не обмениваться LSA каждому с каждым
- [ ] Для связи зон
- [ ] Для редистрибуции
> На каналах точка-точка DR не нужен.

### Как называется магистральная зона OSPF?
= 0
= area 0
= зона 0
= backbone
> Все остальные зоны подключаются к ней.

### Что такое ABR?
- [ ] Роутер, приносящий внешние маршруты
- [x] Роутер на границе зон OSPF
- [ ] Резервный DR
- [ ] Роутер в тупиковой зоне
> Внешние маршруты приносит ASBR.

### Какой multicast-адрес используют все OSPF-роутеры?
- [x] 224.0.0.5
- [ ] 224.0.0.9
- [ ] 255.255.255.255
- [ ] 224.0.0.10
> 224.0.0.6 — для DR/BDR; 224.0.0.9 — RIPv2.

### Чем маршрут O E2 отличается от O E1?
- [ ] E2 — внутренний
- [x] У E2 стоимость — только внешняя метрика, у E1 к ней добавляется стоимость пути внутри OSPF
- [ ] E1 — от RIP, E2 — от BGP
- [ ] Ничем
> По умолчанию редистрибуированные маршруты — E2.

### Что такое редистрибуция?
- [ ] Перезапуск OSPF
- [x] Передача маршрутов одного протокола (или статических) в другой протокол
- [ ] Деление сети на зоны
- [ ] Выбор DR
> Например, `redistribute rip` в OSPF на граничном роутере.

### Почему два роутера могут не стать соседями OSPF?
- [ ] Разные модели роутеров
- [x] Не совпадают подсеть, зона, таймеры hello/dead, тип сети, MTU или аутентификация
- [ ] Разный Router ID
- [ ] Разные пароли администратора
> Router ID, наоборот, должен быть разным.

### Какое административное расстояние у OSPF?
- [ ] 1
- [x] 110
- [ ] 120
- [ ] 20
> Ниже, чем у RIP, поэтому маршрут OSPF предпочтительнее.
