---
title: Петли и протокол STP
slug: petli-i-stp
description: Почему петля в сети L2 кладёт всю сеть — широковещательный шторм и нестабильная таблица MAC; как Spanning Tree Protocol строит дерево без петель — выбор корневого моста, роли и состояния портов, RSTP, MSTP, PVST, PortFast и BPDU Guard, агрегация каналов.
duration: 120
level: Средний
quizSize: 10
materials:
  - title: Видеолекция №4 — защита от петель, STP, RSTP, MSTP и PVST
    url: https://sadykov.notion.site/ba9813b2de7d4bcf96e9835800507b38
    type: видео
  - title: Бонусный материал — атаки на L2, в том числе спуфинг STP
    url: https://sadykov.notion.site/5dec6379a7994a71ae8c64df095d989d
    type: видео
---

# Петли и протокол STP

Для надёжности коммутаторы соединяют с запасом: если один кабель оборвётся, трафик пойдёт по другому. Но два пути между коммутаторами на L2 — это **петля**, и без защиты она кладёт сеть за секунды.

## Что происходит в петле

- **Широковещательный шторм (broadcast storm).** Broadcast-кадр коммутатор рассылает во все порты. По кругу кадр возвращается и рассылается снова — бесконечно: в кадре Ethernet нет TTL. Канал и процессоры коммутаторов забиваются на 100 %.
- **Нестабильная таблица MAC.** Один и тот же MAC приходит то с одного порта, то с другого — коммутатор постоянно переучивается («MAC flapping»).
- **Дубли кадров** у получателя.

## Spanning Tree Protocol (STP, 802.1D)

STP оставляет из всех связей **дерево** — по одному пути до каждого коммутатора, а лишние порты **блокирует**. При обрыве рабочего пути заблокированный порт включается.

Коммутаторы обмениваются служебными кадрами **BPDU** (каждые 2 секунды, hello time).

1. **Выбор корневого моста (root bridge).** Побеждает наименьший **Bridge ID** = приоритет (по умолчанию 32768, шаг 4096) + MAC-адрес. Корнем назначают мощный коммутатор ядра, снижая ему приоритет — иначе корнем станет самый старый коммутатор с наименьшим MAC.
2. **Корневой порт (root port)** на каждом некорневом коммутаторе — порт с наименьшей **стоимостью пути** до корня (стоимость зависит от скорости: 1 Гбит/с — 4 в классическом STP, 20000 в RSTP).
3. **Назначенный порт (designated)** — на каждом сегменте один порт, ведущий к корню.
4. Остальные порты — **заблокированные (blocking / alternate)**.

Состояния порта в STP: **blocking → listening → learning → forwarding** (+ disabled). Переход в рабочее состояние занимает **30–50 секунд** (forward delay 15 с × 2 + max age 20 с).

## Эволюция: RSTP, MSTP, PVST

| Протокол | Стандарт | Главное |
| --- | --- | --- |
| STP | 802.1D | одно дерево, сходимость 30–50 с |
| **RSTP** | 802.1w | сходимость за секунды; состояния discarding / learning / forwarding; роли alternate и backup |
| **PVST+ / Rapid-PVST+** | Cisco | отдельное дерево на **каждый VLAN** — разные VLAN можно пустить по разным путям |
| **MSTP** | 802.1s | несколько VLAN группируются в **instance**, по дереву на группу: гибче STP, экономнее PVST |

## PortFast, BPDU Guard и другие защиты

- **PortFast** — порт к компьютеру сразу переходит в forwarding, без ожидания 30 секунд (компьютер не создаёт петель).
- **BPDU Guard** — если на порту с PortFast пришёл BPDU (кто-то подключил коммутатор), порт отключается (err-disabled). Защищает от петель и от атаки «я — новый корень».
- **Root Guard** — запрещает соседу стать корнем.
- **Storm control** — ограничение broadcast-трафика на порту.

```text
spanning-tree mode rapid-pvst
spanning-tree vlan 10 priority 4096
interface Gi0/5
 spanning-tree portfast
 spanning-tree bpduguard enable
show spanning-tree vlan 10
```

## Агрегация каналов и зеркалирование

- **Агрегация (EtherChannel, LACP 802.3ad)** — несколько кабелей между коммутаторами объединяются в один логический канал: полоса складывается, STP видит одну связь и ничего не блокирует. В Linux — `bond`.
- **Зеркалирование (SPAN, port mirroring)** — копия трафика порта на другой порт для анализатора (Wireshark, IDS).

## STP в Linux

```bash
ip link add br0 type bridge stp_state 1           # мост с STP
ip link set br0 type bridge priority 4096          # приоритет моста
cat /sys/class/net/br0/bridge/root_id                 # корень дерева (bridge_id — свой ID, root_port — корневой порт)
bridge link                                        # состояние портов: forwarding / blocking
```

## Практика

- [ ] Посмотреть лекцию №4
- [ ] На бумаге: три коммутатора в треугольнике, MAC известны — определить корень, корневые порты и заблокированный порт
- [ ] Пройти лабораторию

## Лаборатория

Коммутаторы в этой лаборатории — мосты Linux **в основной сети стенда** (`labsw1`, `labsw2`, `labsw3`): ядро Linux поддерживает STP моста только там, а не в отдельных пространствах имён. Команды: `sudo ip -d link show labsw1`, `bridge link`, `sudo ip link set labsw1 type bridge …`.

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
# коммутаторы labsw1..3 в треугольнике с STP; кабель swA–swB — порты labsAtoB и labsBtoA
lab_stp_triangle() {
  for s in 1 2 3; do
    ip link add labsw$s type bridge stp_state 1 forward_delay 400 hello_time 100 max_age 600
    ip link set labsw$s up
  done
  for pair in 1:2 2:3 1:3; do
    a=${pair%:*}; b=${pair#*:}
    ip link add labs${a}to$b type veth peer name labs${b}to$a
    ip link set labs${a}to$b master labsw$a; ip link set labs${b}to$a master labsw$b
    ip link set labs${a}to$b up; ip link set labs${b}to$a up
  done
}
# root_of N — Bridge ID корня, каким его видит labswN; id_of N — собственный Bridge ID
root_of() { cat "/sys/class/net/labsw$1/bridge/root_id" 2>/dev/null; }
id_of() { cat "/sys/class/net/labsw$1/bridge/bridge_id" 2>/dev/null; }
state_of() { bridge link show dev "$1" | grep -o 'state [a-z]*' | cut -d' ' -f2; }
```

### Назначить корневой мост

Три коммутатора **`labsw1`**, **`labsw2`**, **`labsw3`** соединены в треугольник, на всех включён STP с настройками по умолчанию — корнем стал случайный коммутатор (у кого меньше MAC). Сделайте корнем дерева **`labsw1`** — коммутатор ядра, изменив его **приоритет**. Связи и MAC-адреса не трогайте.

```bash setup
lab_net_reset
lab_stp_triangle
```

```bash check
for s in 1 2 3; do ip link show labsw$s >/dev/null 2>&1 || fail "Коммутатора labsw$s нет — нажмите «Начать задачу» заново"; done
p=$(ip -d link show labsw1 | grep -o ' priority [0-9]*' | head -1 | awk '{print $2}')
[ "${p:-32768}" -lt 32768 ] || fail "Приоритет labsw1 — ${p:-32768}"
for i in $(seq 30); do
  r=$(id_of 1); [ "$(root_of 1)" = "$r" ] && [ "$(root_of 2)" = "$r" ] && [ "$(root_of 3)" = "$r" ] && break; sleep 0.5
done
[ "$(root_of 1)" = "$(id_of 1)" ] || fail "labsw1 не считает себя корнем: корень — $(root_of 1)"
for s in 2 3; do [ "$(root_of $s)" = "$(id_of 1)" ] || fail "labsw$s считает корнем $(root_of $s)"; done
ok "корень дерева — labsw1 ($(id_of 1))"
```

```text hint
1. Посмотреть параметры каждого моста (они есть в каталоге моста в /sys/class/net): свой идентификатор и идентификатор корня.
2. Корнем становится мост с наименьшим идентификатором, а первая его часть — приоритет. Уменьшить приоритет первого коммутатора (кратно 4096).
3. Подождать несколько секунд, пока коммутаторы обменяются служебными кадрами, и проверить корень на всех трёх.
```

```bash solution
for s in 1 2 3; do echo "labsw$s: свой $(cat /sys/class/net/labsw$s/bridge/bridge_id), корень $(cat /sys/class/net/labsw$s/bridge/root_id)"; done
sudo ip link set labsw1 type bridge priority 4096
sleep 6
for s in 1 2 3; do echo "labsw$s: корень $(cat /sys/class/net/labsw$s/bridge/root_id)"; done
```

```text review
Эталон: `ip link set labsw1 type bridge priority 4096`.

- Bridge ID = приоритет + MAC. При равных приоритетах побеждает наименьший MAC — обычно самый старый коммутатор в шкафу, а не мощный коммутатор ядра. Поэтому корень всегда назначают явно.
- На Cisco: `spanning-tree vlan 10 priority 4096` или `spanning-tree vlan 10 root primary`; второй коммутатор ядра — `root secondary` (8192), он станет корнем при отказе первого.
- В `/sys/class/net/labsw1/bridge/root_id` Bridge ID записан как `1000.<MAC>`: приоритет 4096 в шестнадцатеричном виде. Там же `root_port` и `root_path_cost`; на Cisco это `show spanning-tree`.
```

### Найти заблокированный порт

В том же треугольнике корнем уже назначен `labsw1`. STP заблокировал ровно один порт, чтобы разорвать петлю. Найдите его и запишите в файл **`~/net/blocked.txt`** имя порта, например `labs2to1`.

```bash setup
lab_net_reset
lab_stp_triangle
ip link set labsw1 type bridge priority 4096
for i in $(seq 60); do
  b=""; for p in labs1to2 labs2to1 labs2to3 labs3to2 labs1to3 labs3to1; do [ "$(state_of $p)" = blocking ] && b=$p; done
  [ -n "$b" ] && [ "$(root_of 2)" = "$(id_of 1)" ] && [ "$(root_of 3)" = "$(id_of 1)" ] && break; sleep 0.5
done
echo "$b" > /var/lib/lab/stp-blocked
mkdir -p /home/student/net && rm -f /home/student/net/blocked.txt && chown student:student /home/student/net
```

```bash check
[ -s /var/lib/lab/stp-blocked ] || fail "Задача не начата — нажмите «Начать задачу»"
[ -f /home/student/net/blocked.txt ] || fail "Нет файла ~/net/blocked.txt"
[ "$(tr -d '[:space:]' < /home/student/net/blocked.txt)" = "$(cat /var/lib/lab/stp-blocked)" ] || fail "Это не заблокированный порт"
ok "заблокирован $(cat /var/lib/lab/stp-blocked)"
```

```text hint
1. Посмотреть состояние портов мостов: у работающих — состояние пересылки, у одного — блокировки.
2. Записать имя этого порта в файл.
```

```bash solution
bridge link | grep labs
p=$(bridge link | awk '/state blocking/ {sub(/@.*/, "", $2); sub(/:$/, "", $2); print $2}' | grep '^labs' | head -1)
mkdir -p ~/net && echo "$p" > ~/net/blocked.txt && cat ~/net/blocked.txt
```

```text review
Логика STP в треугольнике с корнем `labsw1`:

- на `labsw2` и `labsw3` корневые порты — те, что смотрят на `labsw1` (прямой путь к корню дешевле, чем через соседа);
- оба порта `labsw1` — назначенные (корень всегда пересылает);
- на сегменте `labsw2 — labsw3` назначенным становится порт коммутатора с меньшим Bridge ID, а порт второго — **блокируется**.

Блокируется порт на коммутаторе с **большим** Bridge ID — то есть с большим MAC при равных приоритетах. Хотите управлять тем, какая связь резервная, — задавайте приоритеты или стоимость портов (`bridge link set dev labs2to3 cost 100`).
```

## Тест

### Почему петля на L2 приводит к широковещательному шторму?
- [ ] Коммутаторы удваивают скорость
- [x] Broadcast рассылается во все порты, возвращается по кругу и множится бесконечно: в кадре Ethernet нет TTL
- [ ] Маршрутизаторы зацикливают пакеты
- [ ] Из-за коллизий
> В IP-пакете TTL есть, в кадре Ethernet — нет.

### Как STP выбирает корневой мост?
- [ ] По наибольшему числу портов
- [x] По наименьшему Bridge ID: сначала приоритет, при равенстве — MAC-адрес
- [ ] По наибольшей скорости
- [ ] Случайно
> Приоритет по умолчанию 32768, меняется с шагом 4096.

### Какой приоритет моста STP по умолчанию?
= 32768
> Чтобы стать корнем, его уменьшают: 4096, 0.

### Что такое корневой порт (root port)?
- [ ] Порт корневого моста
- [x] Порт некорневого коммутатора с наименьшей стоимостью пути до корня
- [ ] Порт к маршрутизатору
- [ ] Порт управления
> На каждом некорневом коммутаторе ровно один корневой порт.

### Перечислите состояния порта классического STP по порядку.
- [x] blocking → listening → learning → forwarding
- [ ] learning → listening → forwarding → blocking
- [ ] discarding → learning → forwarding
- [ ] down → up
> В RSTP состояний три: discarding, learning, forwarding.

### Чем RSTP лучше классического STP?
- [ ] Шифрует BPDU
- [x] Перестраивает дерево за секунды, а не за 30–50 секунд
- [ ] Не блокирует порты
- [ ] Работает на L3
> Стандарт 802.1w.

### Чем PVST+ отличается от обычного STP?
- [ ] PVST работает только на маршрутизаторах
- [x] Строит отдельное дерево для каждого VLAN, и VLAN можно распределить по разным путям
- [ ] Не использует BPDU
- [ ] Это открытый стандарт IEEE
> PVST+ — протокол Cisco; открытая альтернатива с группировкой VLAN — MSTP.

### Что делает MSTP?
- [ ] Одно дерево на все VLAN
- [x] Группирует VLAN в экземпляры и строит по дереву на группу
- [ ] Дерево на каждый порт
- [ ] Отключает STP
> Компромисс между одним деревом и деревом на каждый VLAN.

### Для чего PortFast?
- [ ] Ускоряет передачу данных
- [x] Порт к конечному устройству сразу переходит в forwarding без ожидания
- [ ] Блокирует BPDU
- [ ] Объединяет порты
> Компьютер получает сеть сразу, а не через 30 секунд.

### Что делает BPDU Guard?
- [ ] Ускоряет сходимость
- [x] Отключает порт, если на него пришёл BPDU — то есть кто-то подключил коммутатор
- [ ] Шифрует BPDU
- [ ] Назначает корень
> Защищает порты доступа от петель и атак на STP.

### Как называются служебные кадры STP?
= BPDU
> Bridge Protocol Data Unit, отправляются каждые 2 секунды (hello time).

### Зачем агрегация каналов (LACP, EtherChannel)?
- [ ] Для зеркалирования
- [x] Объединить несколько кабелей в один логический канал: больше полоса, STP ничего не блокирует
- [ ] Для разделения VLAN
- [ ] Для защиты от ARP-spoofing
> Стандарт 802.3ad / 802.1AX.

### На каком коммутаторе STP заблокирует порт на сегменте между двумя некорневыми коммутаторами?
- [ ] На том, у кого меньше Bridge ID
- [x] На том, у кого больше Bridge ID
- [ ] На обоих
- [ ] Ни на одном
> Назначенным становится порт коммутатора с лучшим (меньшим) идентификатором.
