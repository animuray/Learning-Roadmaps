---
title: VLAN и 802.1Q
slug: vlan-i-8021q
description: Виртуальные локальные сети — зачем делить сеть, стандарт IEEE 802.1Q и структура тега, тегированный и нетегированный трафик, access и trunk порты, native VLAN, VTP, GVRP и MVRP, Q-in-Q.
duration: 120
level: Средний
quizSize: 10
materials:
  - title: Видеолекция №3 — стандарт 802.1Q, разделение сети на VLAN
    url: https://sadykov.notion.site/7008f99bc7704bab9c9397f2e05653a6
    type: видео
  - title: Практическая работа №1 — VLAN, DHCP (задание и топология)
    url: https://sadykov.notion.site/5583d88172684261b069f3b0fee08f63
    type: статья
  - title: xgu.ru — VLAN
    url: http://xgu.ru/wiki/VLAN
    type: статья
---

# VLAN и 802.1Q

**VLAN (Virtual LAN)** — логически отдельная сеть внутри общего коммутатора. Устройства разных VLAN не видят друг друга на L2, будто подключены к разным коммутаторам: у каждого VLAN свой **широковещательный домен**.

Зачем:

- **безопасность** — бухгалтерия, гости и серверы в разных сегментах, доступ между ними — только через маршрутизатор с правилами;
- **меньше broadcast-трафика** — широковещательные кадры не выходят за пределы VLAN;
- **гибкость** — сотрудник переехал на другой этаж, а VLAN у порта тот же.

## Стандарт IEEE 802.1Q

Чтобы по одному кабелю шли кадры разных VLAN, в кадр Ethernet вставляется **тег** 4 байта:

```
| MAC получателя | MAC отправителя | TPID 0x8100 | PCP | DEI | VID | EtherType | Данные | FCS |
                                      16 бит     3 бит  1 бит 12 бит
```

- **TPID** `0x8100` — признак, что дальше тег;
- **PCP** (3 бита) — приоритет кадра (QoS, 802.1p): 0–7;
- **DEI** (1 бит) — кадр можно отбросить первым при перегрузке;
- **VID** (12 бит) — номер VLAN: **1–4094** (0 и 4095 зарезервированы). VLAN 1 — по умолчанию, во многих устройствах служебные 1002–1005.

**802.1ad (Q-in-Q)** — два тега подряд: провайдер «оборачивает» VLAN клиента своим.

## Порты: access и trunk

| Режим | Кадры | Куда подключают |
| --- | --- | --- |
| **access** | **без тега**, принадлежат одному VLAN | компьютеры, принтеры, серверы |
| **trunk** | **с тегами** многих VLAN | другие коммутаторы, маршрутизаторы, гипервизоры |

**Native VLAN** на транке — VLAN, кадры которого идут **без тега** (по умолчанию 1). Несовпадение native VLAN на концах транка смешивает трафик разных VLAN — его меняют на неиспользуемый.

Cisco:

```text
vlan 10
 name ACCOUNTING
interface Gi0/1
 switchport mode access
 switchport access vlan 10
interface Gi0/24
 switchport trunk encapsulation dot1q
 switchport mode trunk
 switchport trunk allowed vlan 10,20,70
show vlan brief
show interfaces trunk
```

Linux-мост с фильтрацией VLAN:

```bash
ip link add br0 type bridge vlan_filtering 1
bridge vlan del dev eth1 vid 1                  # убрать VLAN по умолчанию
bridge vlan add dev eth1 vid 10 pvid untagged   # access-порт VLAN 10
bridge vlan add dev eth9 vid 10                 # транк: VLAN 10 с тегом
bridge vlan add dev eth9 vid 20
bridge vlan show
```

`pvid` — в какой VLAN попадает кадр, пришедший без тега; `untagged` — отправлять кадры этого VLAN из порта без тега.

## VTP, GVRP, MVRP

Создавать одни и те же VLAN на десятках коммутаторов вручную долго. **VTP** (VLAN Trunking Protocol, Cisco) распространяет список VLAN по транкам:

- роли: **server** (меняет базу), **client** (принимает), **transparent** (не участвует, но пропускает);
- **VTP v3** — защищает от случайной перезаписи: изменения вносит только **primary server**;
- **VTP pruning** — не пускать по транку трафик VLAN, которых нет на соседе.

Открытые аналоги: **GVRP** и его замена **MVRP** (IEEE 802.1ak) — поддерживаются у HP/Aruba, Juniper, MikroTik.

Опасность VTP: коммутатор с бóльшим номером ревизии, подключённый к сети, может стереть все VLAN. Поэтому новые коммутаторы ставят в transparent или используют VTP v3.

## Практика

- [ ] Посмотреть лекцию №3 и задание практической работы №1
- [ ] На схеме практической работы №1 подписать, какие порты access, какие trunk, и какие VLAN где
- [ ] Поймать тегированный кадр: `tcpdump -e -n -i <транк> vlan` и найти в выводе `vlan 10`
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
# lab_vsw имя — коммутатор: мост br0 с фильтрацией VLAN
lab_vsw() { ip -n "lab-$1" link add br0 type bridge vlan_filtering 1; ip -n "lab-$1" link set br0 up; }
# vlan_of ns порт — VLAN доступа (pvid) порта
vlan_of() { bridge -n "lab-$1" -j vlan show dev "$2" 2>/dev/null | python3 -c 'import json,sys; d=json.load(sys.stdin); print(next((v["vlan"] for p in d for v in p.get("vlans",[]) if "PVID" in v.get("flags",[])), ""))'; }
can() { ip netns exec "lab-$1" ping -c1 -W1 "$2" >/dev/null 2>&1; }
```

### Отделы в разных VLAN

К коммутатору **`lab-sw`** подключены четыре компьютера одной IP-сети `10.50.0.0/24`: `lab-pc1` (.1) и `lab-pc2` (.2) — бухгалтерия, `lab-pc3` (.3) и `lab-pc4` (.4) — гости. Сейчас все видят всех. Настройте порты коммутатора (`port1`…`port4`, номер порта = номер компьютера):

- бухгалтерия — в **VLAN 10**, гости — в **VLAN 20** (порты доступа, без тегов);
- внутри отдела компьютеры видят друг друга, между отделами связи нет.

Команды: `sudo ip netns exec lab-sw bridge vlan …` или `sudo bridge -n lab-sw vlan …`.

```bash setup
lab_net_reset
lab_ns sw; lab_vsw sw
for i in 1 2 3 4; do lab_ns pc$i; lab_link sw port$i - pc$i eth0 10.50.0.$i/24; ip -n lab-sw link set port$i master br0; done
```

```bash check
for n in sw pc1 pc2 pc3 pc4; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
for p in 1 2; do [ "$(vlan_of sw port$p)" = 10 ] || fail "port$p не в VLAN 10 (сейчас: $(vlan_of sw port$p))"; done
for p in 3 4; do [ "$(vlan_of sw port$p)" = 20 ] || fail "port$p не в VLAN 20 (сейчас: $(vlan_of sw port$p))"; done
can pc1 10.50.0.2 || fail "lab-pc1 не видит lab-pc2"
can pc3 10.50.0.4 || fail "lab-pc3 не видит lab-pc4"
can pc1 10.50.0.3 && fail "Бухгалтерия (lab-pc1) видит гостя lab-pc3"
can pc2 10.50.0.4 && fail "Бухгалтерия (lab-pc2) видит гостя lab-pc4"
ok "VLAN 10: pc1, pc2; VLAN 20: pc3, pc4 — отделы изолированы"
```

```text hint
1. Посмотреть таблицу VLAN на портах коммутатора: сейчас все в VLAN по умолчанию.
2. На каждом порту убрать VLAN по умолчанию и добавить нужный VLAN как порт доступа — кадры без тега попадают в этот VLAN и уходят из порта без тега.
3. Проверить ping внутри отдела и между отделами.
```

```bash solution
for p in port1 port2; do sudo bridge -n lab-sw vlan del dev $p vid 1; sudo bridge -n lab-sw vlan add dev $p vid 10 pvid untagged; done
for p in port3 port4; do sudo bridge -n lab-sw vlan del dev $p vid 1; sudo bridge -n lab-sw vlan add dev $p vid 20 pvid untagged; done
sudo bridge -n lab-sw vlan show
sudo ip netns exec lab-pc1 ping -c1 10.50.0.2
sudo ip netns exec lab-pc1 ping -c1 -W1 10.50.0.3 || echo "изоляция работает"
```

```text review
Эталон: на портах доступа `bridge vlan del … vid 1` и `bridge vlan add … vid N pvid untagged`.

- Одна IP-сеть, но разные VLAN — связи нет: ARP-запрос (broadcast) не выходит за пределы своего VLAN. Разделение на L2 сильнее, чем «разные маски».
- Если забыть убрать VLAN 1, порт останется ещё и в нём — так появляются «дыры» между сегментами.
- Cisco: `switchport mode access` + `switchport access vlan 10` на каждом порту, проверка — `show vlan brief`.
```

### Транк между коммутаторами

Бухгалтерия и гости есть на двух этажах. Коммутаторы **`lab-sw1`** и **`lab-sw2`** соединены кабелем (порт `uplink` у каждого). Порты доступа уже настроены: на каждом этаже `access10` — VLAN 10, `access20` — VLAN 20. Компьютеры: `lab-pc1` (.1, VLAN 10) и `lab-pc3` (.3, VLAN 20) на первом этаже, `lab-pc2` (.2, VLAN 10) и `lab-pc4` (.4, VLAN 20) на втором, сеть `10.51.0.0/24`.

Настройте соединение коммутаторов как **транк**, чтобы между этажами ходили оба VLAN **с тегами**, а изоляция VLAN сохранилась.

```bash setup
lab_net_reset
lab_ns sw1; lab_vsw sw1; lab_ns sw2; lab_vsw sw2
lab_link sw1 uplink - sw2 uplink -
ip -n lab-sw1 link set uplink master br0; ip -n lab-sw2 link set uplink master br0
access() { # sw порт pc адрес vlan
  lab_ns $3; lab_link $1 $2 - $3 eth0 10.51.0.$4/24; ip -n lab-$1 link set $2 master br0
  bridge -n lab-$1 vlan del dev $2 vid 1; bridge -n lab-$1 vlan add dev $2 vid $5 pvid untagged
}
access sw1 access10 pc1 1 10; access sw1 access20 pc3 3 20
access sw2 access10 pc2 2 10; access sw2 access20 pc4 4 20
```

```bash check
for n in sw1 sw2 pc1 pc2 pc3 pc4; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
for s in sw1 sw2; do
  j=$(bridge -n lab-$s -j vlan show dev uplink)
  for v in 10 20; do
    echo "$j" | python3 -c "import json,sys; v=[x for p in json.load(sys.stdin) for x in p.get('vlans',[]) if x['vlan']==$v]; sys.exit(0 if v and 'Egress Untagged' not in v[0].get('flags',[]) else 1)" \
      || fail "На $s порт uplink не передаёт VLAN $v с тегом"
  done
done
can pc1 10.51.0.2 || fail "VLAN 10: lab-pc1 не видит lab-pc2 на другом этаже"
can pc3 10.51.0.4 || fail "VLAN 20: lab-pc3 не видит lab-pc4 на другом этаже"
can pc1 10.51.0.4 && fail "lab-pc1 (VLAN 10) видит lab-pc4 (VLAN 20)"
ok "транк передаёт VLAN 10 и 20 с тегами"
```

```text hint
1. Посмотреть, какие VLAN разрешены на порту, соединяющем коммутаторы, на обоих этажах.
2. На транковом порту каждого коммутатора разрешить оба VLAN, не делая их «без тега» и не назначая основным для порта.
3. Проверить связь внутри VLAN между этажами и изоляцию между VLAN.
```

```bash solution
for s in sw1 sw2; do
  sudo bridge -n lab-$s vlan add dev uplink vid 10
  sudo bridge -n lab-$s vlan add dev uplink vid 20
done
sudo bridge -n lab-sw1 vlan show dev uplink
sudo ip netns exec lab-pc1 ping -c1 10.51.0.2
sudo ip netns exec lab-pc3 ping -c1 10.51.0.4
```

```text review
Эталон: `bridge vlan add dev uplink vid 10` и `vid 20` на обоих коммутаторах — без `pvid untagged`, значит с тегом.

- По транку кадры идут с тегом 802.1Q, и второй коммутатор по VID понимает, в какой VLAN их отдать. Посмотреть теги: `tcpdump -e -n -i uplink` внутри коммутатора — в выводе `vlan 10`.
- VLAN 1 на транке остался как native (без тега) — так и на Cisco по умолчанию. Хорошая практика — сменить native VLAN на неиспользуемый и разрешать на транке только нужные VLAN (`switchport trunk allowed vlan 10,20`).
- Если бы на транке VLAN 10 был «без тега», а VLAN 20 тоже «без тега» на другом конце, трафик VLAN смешался бы — классическая ошибка native VLAN mismatch.
```

## Тест

### Что такое VLAN?
- [ ] Беспроводная сеть
- [x] Логически отдельная сеть внутри коммутатора со своим широковещательным доменом
- [ ] Виртуальная машина с сетью
- [ ] Туннель VPN
> Устройства разных VLAN не видят друг друга на L2.

### Какой стандарт описывает VLAN?
= 802.1Q
= IEEE 802.1Q
> 802.1ad — двойной тег Q-in-Q.

### Сколько бит в поле VID тега 802.1Q и сколько VLAN можно использовать?
- [ ] 8 бит, 256 VLAN
- [x] 12 бит, VLAN 1–4094
- [ ] 16 бит, 65535 VLAN
- [ ] 10 бит, 1000 VLAN
> Значения 0 и 4095 зарезервированы.

### Какой размер тега 802.1Q?
- [ ] 2 байта
- [x] 4 байта
- [ ] 8 байт
- [ ] 12 бит
> TPID (2 байта) + PCP, DEI, VID (2 байта).

### Чем порт доступа (access) отличается от транкового (trunk)?
- [ ] Access быстрее
- [x] Access передаёт кадры одного VLAN без тегов, trunk — кадры многих VLAN с тегами
- [ ] Trunk только для оптики
- [ ] Access нужен маршрутизаторам
> Компьютеры подключают в access, коммутаторы между собой — транком.

### Что такое native VLAN?
- [ ] VLAN с номером 0
- [x] VLAN, кадры которого идут по транку без тега
- [ ] VLAN для управления коммутатором
- [ ] Первый созданный VLAN
> По умолчанию VLAN 1; на обоих концах транка должен совпадать.

### Для чего поле PCP в теге 802.1Q?
- [ ] Номер VLAN
- [x] Приоритет кадра (QoS) от 0 до 7
- [ ] Контрольная сумма
- [ ] Признак последнего кадра
> Например, голос получает высокий приоритет.

### Два компьютера в одной IP-подсети, но в разных VLAN. Будут ли они пинговать друг друга?
- [ ] Да, подсеть одна
- [x] Нет — их ARP-запросы не выходят за пределы своего VLAN
- [ ] Только если включён STP
- [ ] Только по IPv6
> Между VLAN нужен маршрутизатор.

### Что делает VTP?
- [ ] Защищает от петель
- [x] Распространяет список VLAN между коммутаторами Cisco по транкам
- [ ] Шифрует трафик VLAN
- [ ] Раздаёт IP-адреса
> Роли server, client, transparent; в v3 изменения вносит только primary server.

### Что такое VTP pruning?
- [ ] Удаление всех VLAN
- [x] Отсечение по транку трафика тех VLAN, которых нет у соседа
- [ ] Сжатие кадров
- [ ] Перевод порта в access
> Экономит полосу транков.

### Открытый стандартный аналог VTP?
- [ ] CDP
- [x] GVRP / MVRP
- [ ] STP
- [ ] LACP
> MVRP (802.1ak) пришёл на смену GVRP.

### Как в Linux посмотреть VLAN на портах моста?
= bridge vlan show
= bridge vlan
> Флаги PVID и Egress Untagged показывают порт доступа.

### Что такое Q-in-Q (802.1ad)?
- [ ] Шифрование VLAN
- [x] Двойной тег: внешний (провайдера) и внутренний (клиента)
- [ ] Транк из двух кабелей
- [ ] VLAN поверх Wi-Fi
> Провайдер передаёт VLAN клиентов внутри своего VLAN.
