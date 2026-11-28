---
title: Коммутация, MAC-адреса и ARP
slug: kommutaciya-mac-i-arp
description: Как коммутатор учит MAC-адреса и пересылает кадры, таблица MAC-адресов (CAM), unicast, broadcast и multicast, широковещательный домен, протокол ARP, CDP и LLDP.
duration: 90
level: Основы
quizSize: 10
materials:
  - title: Видеолекция №1 и презентация — адресация L2, CAM-таблицы, ARP
    url: https://sadykov.notion.site/33a6f9547dc14462b949254d5af9baf3
    type: видео
  - title: Практическая работа №1 и вопросы к ней (CAM table, broadcast, Ethernet)
    url: https://sadykov.notion.site/114a7f51deb249239e25bca6799904cd
    type: статья
---

# Коммутация, MAC-адреса и ARP

## Как работает коммутатор

Коммутатор (switch) хранит **таблицу MAC-адресов** (на Cisco — *CAM table*): «MAC-адрес → порт → VLAN». Для каждого кадра он делает три вещи:

1. **Учится (learning):** запоминает MAC **отправителя** и порт, с которого пришёл кадр.
2. **Пересылает (forwarding):** ищет MAC **получателя** в таблице и отправляет кадр только в нужный порт.
3. **Затапливает (flooding):** если получателя в таблице нет, а также для broadcast — отправляет кадр во **все порты, кроме входного**.

Записи стареют: на Cisco через 300 секунд без трафика (`mac address-table aging-time`).

```text
Switch# show mac address-table
Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
  10    5254.00ab.cdef    DYNAMIC     Gi0/2
```

В Linux коммутатор — это **мост (bridge)**:

```bash
ip link add br0 type bridge          # создать «коммутатор»
ip link set eth1 master br0          # подключить порт
bridge fdb show br br0               # таблица MAC-адресов (forwarding database)
bridge link                          # порты моста и их состояние
```

## Типы кадров

| Тип | MAC получателя | Кому доставляется |
| --- | --- | --- |
| Unicast | конкретный адрес | одному получателю |
| Broadcast | `ff:ff:ff:ff:ff:ff` | всем в широковещательном домене |
| Multicast | `01:00:5e:…` (IPv4) | подписанной группе |

## Широковещательный домен

**Широковещательный домен** — все устройства, которые получат broadcast-кадр. Коммутатор **не разделяет** широковещательные домены: все его порты (в одном VLAN) — один домен. Разделяют их **маршрутизатор** и **VLAN**.

Много broadcast-трафика (ARP, DHCP, анонсы служб) нагружает все устройства сегмента — поэтому большие сети делят на VLAN.

Атаки на L2, которые стоит знать: **переполнение таблицы MAC** (коммутатор начинает работать как hub, и трафик можно перехватить), **подмена MAC**, **ARP-spoofing** (MITM).

## ARP

**ARP (Address Resolution Protocol)** находит MAC-адрес по IP-адресу в своей сети:

1. Хост A хочет отправить пакет на `192.168.1.20`, но не знает его MAC.
2. A шлёт **broadcast** «Кто имеет 192.168.1.20? Ответьте 192.168.1.10».
3. Хост B отвечает **unicast**-ом: «192.168.1.20 — это `52:54:00:…`».
4. A кладёт ответ в **ARP-кэш** и отправляет кадр.

Если получатель в **другой** сети, хост ищет по ARP MAC-адрес **шлюза**, а не конечного узла.

```bash
ip neigh            # ARP-кэш: REACHABLE, STALE, FAILED
arping -I eth0 192.168.1.20
```

На Cisco: `show arp`, `show ip arp`.

## CDP и LLDP

**CDP** (Cisco Discovery Protocol) и открытый **LLDP** — устройства периодически рассказывают соседям о себе: имя, модель, порт, адрес управления. Помогает рисовать схему сети: `show cdp neighbors`, в Linux — `lldpctl` (пакет `lldpd`).

## Практика

- [ ] Посмотреть ARP-кэш своего компьютера (`ip neigh`) и найти там MAC шлюза
- [ ] Очистить запись (`sudo ip neigh flush dev eth0`) и поймать ARP-запрос в `tcpdump -n arp`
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
lab_br() { ip -n "lab-$1" link add br0 type bridge; ip -n "lab-$1" link set br0 up; }
```

### Подключить третий компьютер

Коммутатор **`lab-sw`** — Linux-мост `br0`. К нему кабелями подключены `lab-pc1`, `lab-pc2` и `lab-pc3` (сеть `10.30.0.0/24`, адреса `.1`, `.2`, `.3`), но `lab-pc3` ни с кем не связывается. Почините коммутатор так, чтобы все три компьютера пинговали друг друга.

Команды на коммутаторе: `sudo ip netns exec lab-sw <команда>`.

```bash setup
lab_net_reset
lab_ns sw; lab_br sw
for i in 1 2 3; do lab_ns pc$i; lab_link sw port$i - pc$i eth0 10.30.0.$i/24; done
ip -n lab-sw link set port1 master br0
ip -n lab-sw link set port2 master br0
```

```bash check
for n in sw pc1 pc2 pc3; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
for a in 1 2 3; do for b in 1 2 3; do
  [ $a = $b ] && continue
  ip netns exec lab-pc$a ping -c1 -W2 10.30.0.$b >/dev/null || fail "lab-pc$a не пингует lab-pc$b (10.30.0.$b)"
done; done
for p in port1 port2 port3; do ip -n lab-sw -o link show $p | grep -q 'master br0' || fail "Порт $p не в коммутаторе br0"; done
ok "все три компьютера в одном коммутаторе"
```

```text hint
1. Посмотреть, какие порты входят в мост коммутатора, а какие — нет.
2. Порт, к которому подключён третий компьютер, нужно сделать частью моста.
```

```bash solution
sudo ip netns exec lab-sw bridge link
sudo ip netns exec lab-sw ip link set port3 master br0
sudo ip netns exec lab-pc3 ping -c2 10.30.0.1
```

```text review
Причина: порт `port3` не был подключён к мосту `br0` — кабель «воткнут», но кадры с него коммутатор не обрабатывал.

- `bridge link` показывает порты моста и их состояние (forwarding, blocking, disabled).
- На Cisco аналогичная ошибка — порт в выключенном состоянии (`shutdown`) или не в том VLAN: `show interfaces status`.
```

### Найти порт по MAC-адресу

К коммутатору **`lab-sw`** подключены четыре компьютера `lab-pc1`…`lab-pc4`, но кто в какой порт — неизвестно (кабели перепутаны). Выясните, в какой порт коммутатора подключён **`lab-pc2`**, и запишите имя порта (например, `port3`) в файл **`~/net/pc2-port.txt`**.

```bash setup
lab_net_reset
lab_ns sw; lab_br sw
ports=$(printf 'port1\nport2\nport3\nport4\n' | shuf)
i=1
for p in $ports; do
  lab_ns pc$i; lab_link sw $p - pc$i eth0 10.31.0.$i/24
  ip -n lab-sw link set $p master br0
  [ $i = 2 ] && echo $p > /var/lib/lab/pc2-port
  i=$((i + 1))
done
for i in 1 2 3 4; do ip netns exec lab-pc$i ping -c1 -W1 -b 10.31.0.255 >/dev/null 2>&1; done
mkdir -p /home/student/net && rm -f /home/student/net/pc2-port.txt && chown student:student /home/student/net
```

```bash check
[ -f /var/lib/lab/pc2-port ] || fail "Задача не начата — нажмите «Начать задачу»"
[ -f /home/student/net/pc2-port.txt ] || fail "Нет файла ~/net/pc2-port.txt"
[ "$(tr -d '[:space:]' < /home/student/net/pc2-port.txt)" = "$(cat /var/lib/lab/pc2-port)" ] || fail "В файле не тот порт"
ok "lab-pc2 подключён в $(cat /var/lib/lab/pc2-port)"
```

```text hint
1. Узнать MAC-адрес сетевого интерфейса нужного компьютера.
2. Посмотреть таблицу MAC-адресов коммутатора: напротив адреса указан порт. Если адреса там нет — пусть компьютер отправит любой кадр (коммутатор учит адреса отправителей).
3. Записать имя порта в файл.
```

```bash solution
mac=$(sudo ip netns exec lab-pc2 cat /sys/class/net/eth0/address)
sudo ip netns exec lab-pc2 ping -c1 -W1 10.31.0.1 >/dev/null || true
sudo ip netns exec lab-sw bridge fdb show br br0 | grep -i "$mac"
port=$(sudo ip netns exec lab-sw bridge fdb show br br0 | grep -i "^$mac " | awk '{print $3}' | head -1)
mkdir -p ~/net && echo "$port" > ~/net/pc2-port.txt
cat ~/net/pc2-port.txt
```

```text review
Эталон: MAC из `/sys/class/net/eth0/address` (или `ip link`) → `bridge fdb show br br0` → порт в строке с этим MAC.

- Так же ищут устройство в реальной сети: `show mac address-table address 5254.00ab.cdef` на Cisco покажет порт; если там транк — идут на следующий коммутатор.
- Коммутатор узнаёт MAC только когда устройство что-то отправило. «Молчащего» устройства в таблице нет — его можно «разбудить» ping-ом.
- Записи с флагом `permanent` в выводе — собственные адреса моста, их пропускайте.
```

## Тест

### Что делает коммутатор, получив кадр на неизвестный MAC-адрес?
- [ ] Отбрасывает его
- [x] Рассылает во все порты, кроме входного (flooding)
- [ ] Отправляет маршрутизатору
- [ ] Отправляет обратно
> Когда получатель ответит, коммутатор выучит его порт.

### По какому адресу коммутатор пополняет таблицу MAC-адресов?
- [x] По MAC-адресу отправителя входящего кадра
- [ ] По MAC-адресу получателя
- [ ] По IP-адресу
- [ ] По номеру VLAN
> Запоминается связка «MAC отправителя — порт, с которого пришёл кадр».

### Какой MAC-адрес у широковещательного кадра?
= ff:ff:ff:ff:ff:ff
= FF:FF:FF:FF:FF:FF
= ffff.ffff.ffff
> Его получают все устройства широковещательного домена.

### Разделяет ли коммутатор широковещательные домены?
- [ ] Да, каждый порт — отдельный домен
- [x] Нет — все порты одного VLAN составляют один широковещательный домен
- [ ] Только по оптике
- [ ] Только при включённом STP
> Домены разделяют маршрутизатор и VLAN; коммутатор разделяет только домены коллизий.

### Для чего нужен протокол ARP?
- [ ] Выдаёт IP-адреса
- [x] Находит MAC-адрес по известному IP-адресу в своей сети
- [ ] Находит IP по имени
- [ ] Строит маршруты
> ARP-запрос — broadcast, ответ — unicast.

### Получатель в другой сети. Чей MAC-адрес хост узнаёт по ARP?
- [ ] Получателя
- [x] Шлюза по умолчанию
- [ ] Коммутатора
- [ ] DNS-сервера
> Кадр идёт до шлюза, а пакет внутри — до конечного получателя.

### Как в Linux посмотреть ARP-кэш?
= ip neigh
= ip neighbor
= arp -n
> Состояния REACHABLE, STALE, FAILED.

### Как посмотреть таблицу MAC-адресов Linux-моста br0?
= bridge fdb show br br0
= bridge fdb show
> На Cisco — `show mac address-table`.

### Что произойдёт при переполнении таблицы MAC-адресов коммутатора (атака MAC flooding)?
- [ ] Коммутатор перезагрузится
- [x] Он начнёт рассылать кадры во все порты, как концентратор, и трафик можно перехватить
- [ ] Все порты отключатся
- [ ] Ничего, таблица бесконечна
> Защита — port security: ограничение числа MAC на порту.

### Что такое ARP-spoofing?
- [ ] Ускорение ARP
- [x] Атакующий отвечает на ARP-запросы своим MAC и встаёт посередине (MITM)
- [ ] Удаление ARP-кэша
- [ ] Шифрование ARP
> Защита — Dynamic ARP Inspection, статические записи для шлюзов.

### Чем CDP отличается от LLDP?
- [ ] CDP работает на L3
- [x] CDP — протокол Cisco, LLDP — открытый стандарт с той же задачей: рассказать соседям о себе
- [ ] LLDP шифрует трафик
- [ ] Это одно и то же
> Оба помогают узнать, кто подключён к порту.

### Через сколько секунд по умолчанию Cisco удаляет неактивную запись из таблицы MAC-адресов?
- [ ] 30
- [ ] 60
- [x] 300
- [ ] 3600
> Настраивается командой `mac address-table aging-time`.
