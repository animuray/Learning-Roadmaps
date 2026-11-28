---
title: NAT и удалённый доступ
slug: nat-i-udalennyj-dostup
description: Белые и серые адреса, зачем нужен NAT, виды NAT — статический, динамический, PAT и маскарадинг, проброс портов (DNAT), таблица трансляций, NAT на Cisco (inside и outside) и в Linux (nftables), безопасное управление устройствами по SSH.
duration: 120
level: Средний
quizSize: 10
materials:
  - title: Видеолекция №9 — NAT и управление устройствами по SSH
    url: https://sadykov.notion.site/3af39d79388c4e04bfc52e0ccd765c29
    type: видео
  - title: Практическая работа №5 — SSH, NAT
    url: https://sadykov.notion.site/ef3525eb874c4e6a8a3d68081fd3b666
    type: статья
  - title: nftables wiki — Performing NAT
    url: https://wiki.nftables.org/wiki-nftables/index.php/Performing_Network_Address_Translation_(NAT)
    type: документация
---

# NAT и удалённый доступ

## Белые и серые адреса

Адресов IPv4 всего ~4,3 млрд — меньше, чем устройств. Поэтому внутри сетей используют **частные («серые») адреса RFC 1918**: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` — они не маршрутизируются в интернете. **Публичные («белые»)** адреса уникальны во всём интернете и выдаются провайдером.

Чтобы устройства с серыми адресами ходили в интернет, на границе работает **NAT (Network Address Translation)** — замена адресов (и портов) в заголовках пакетов.

## Виды NAT

| Вид | Что делает | Пример |
| --- | --- | --- |
| **Static NAT** | один серый ↔ один белый адрес, постоянно | сервер с публичным адресом |
| **Dynamic NAT** | серые адреса получают белые из пула на время | редко используется |
| **PAT / NAT overload / masquerade** | много серых → **один** белый, различаются **портами** | домашний роутер, офис |
| **DNAT / проброс портов** | входящий трафик на белый адрес:порт → внутренний сервер | веб-сервер за роутером |

**Как работает PAT:** компьютер `192.168.1.10:51000` идёт на `8.8.8.8:53`. Роутер меняет источник на `203.0.113.1:62001`, запоминает связку в **таблице трансляций** (conntrack) и при ответе возвращает адрес и порт обратно. Снаружи вся сеть выглядит одним адресом.

Побочные эффекты NAT: снаружи нельзя «постучаться» внутрь без проброса портов; ломаются протоколы, передающие адреса внутри данных (FTP, SIP — нужны ALG-модули); провайдерский **CGNAT** (`100.64.0.0/10`) — двойной NAT, и белого адреса у клиента вовсе нет. IPv6 решает проблему адресов без NAT.

## NAT на Cisco

```text
interface Gi0/0
 ip nat inside              ! LAN
interface Gi0/1
 ip nat outside             ! в сторону провайдера
access-list 1 permit 192.168.1.0 0.0.0.255
ip nat inside source list 1 interface Gi0/1 overload        ! PAT
ip nat inside source static tcp 192.168.1.10 80 203.0.113.1 8080   ! проброс порта
show ip nat translations
```

`ip nat inside/outside` помечает интерфейсы: трансляция выполняется при переходе пакета между inside и outside.

## NAT в Linux (nftables)

```bash
sysctl -w net.ipv4.ip_forward=1
nft add table ip nat
nft 'add chain ip nat postrouting { type nat hook postrouting priority 100; }'
nft add rule ip nat postrouting oifname "eth1" ip saddr 192.168.1.0/24 masquerade
nft 'add chain ip nat prerouting { type nat hook prerouting priority -100; }'
nft add rule ip nat prerouting iifname "eth1" tcp dport 8080 dnat to 192.168.1.10:80
conntrack -L                # таблица трансляций (пакет conntrack)
```

**SNAT/маскарадинг** — в цепочке **postrouting** (после решения о маршруте меняем источник), **DNAT** — в **prerouting** (до маршрутизации меняем получателя). В старом синтаксисе: `iptables -t nat -A POSTROUTING -o eth1 -j MASQUERADE`.

## Управление устройствами по SSH

Telnet передаёт пароли открытым текстом — сетевым оборудованием управляют по **SSH**:

```text
hostname R1
ip domain-name lab.local
crypto key generate rsa modulus 2048
ip ssh version 2
username admin privilege 15 secret <пароль>
line vty 0 4
 transport input ssh
 login local
```

Доступ к управлению ограничивают ACL на `line vty` и выделенным management VLAN (VLAN 70 в практической работе №1). На Linux — ключи вместо паролей, запрет входа root (подробно — в DevOps-курсе, тема SSH).

## Практика

- [ ] Посмотреть лекцию №9 и задание практической работы №5
- [ ] Выяснить свой белый адрес (`curl ifconfig.me`) и сравнить с адресом на роутере: есть ли CGNAT
- [ ] Найти в настройках домашнего роутера проброс портов (port forwarding / virtual server)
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
# офис: lab-pc1 (192.168.1.10) — lab-r1 — «интернет»: lab-isp (203.0.113.254) — lab-web (198.51.100.10)
lab_nat_topo() {
  for n in pc1 r1 isp web; do lab_ns $n; done
  lab_link pc1 eth0 192.168.1.10/24 r1 eth0 192.168.1.1/24
  lab_link r1 eth1 203.0.113.1/24 isp eth0 203.0.113.254/24
  lab_link isp eth1 198.51.100.1/24 web eth0 198.51.100.10/24
  ip -n lab-pc1 route add default via 192.168.1.1
  ip -n lab-r1 route add default via 203.0.113.254
  ip -n lab-web route add default via 198.51.100.1
  ip netns exec lab-r1 sysctl -qw net.ipv4.ip_forward=1
  ip netns exec lab-isp sysctl -qw net.ipv4.ip_forward=1
  mkdir -p /srv/lab-nat-web /srv/lab-nat-pc1
  echo "internet site" > /srv/lab-nat-web/index.html
  echo "office web" > /srv/lab-nat-pc1/index.html
  cat > /opt/lab-nat-http.py <<'EOF'
import http.server, sys, functools
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *a):
        open(sys.argv[3], "a").write(self.client_address[0] + "\n")
http.server.ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1])), functools.partial(H, directory=sys.argv[2])).serve_forever()
EOF
  : > /var/lib/lab/nat-web.log; : > /var/lib/lab/nat-pc1.log
  lab_bg web web python3 /opt/lab-nat-http.py 80 /srv/lab-nat-web /var/lib/lab/nat-web.log
  lab_bg pc1web pc1 python3 /opt/lab-nat-http.py 80 /srv/lab-nat-pc1 /var/lib/lab/nat-pc1.log
  lab_wait_port web 0.0.0.0 80
}
```

### Выпустить офис в интернет

Офисная сеть `192.168.1.0/24` (`lab-pc1` — `192.168.1.10`) выходит в «интернет» через роутер **`lab-r1`** (внешний адрес `203.0.113.1` на `eth1`). Сайт в интернете — `http://198.51.100.10/`. Сейчас `lab-pc1` до него не достучаться: провайдер (`lab-isp`) ничего не знает о серых адресах офиса.

Настройте на `lab-r1` **NAT с маскарадингом** (PAT) для офисной сети, чтобы `lab-pc1` открывал сайт, а сайт видел клиента с адресом `203.0.113.1`. Провайдера не трогайте. Команды: `sudo ip netns exec lab-r1 nft …`.

```bash setup
lab_net_reset
lab_nat_topo
```

```bash check
for n in pc1 r1 isp web; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
ip -n lab-isp route | grep -q '192\.168\.' && fail "У провайдера lab-isp появился маршрут в серую сеть офиса"
: > /var/lib/lab/nat-web.log
r=$(ip netns exec lab-pc1 curl -s --max-time 4 http://198.51.100.10/)
[ "$r" = "internet site" ] || fail "lab-pc1 не открывает http://198.51.100.10/"
sleep 0.3
[ "$(tail -1 /var/lib/lab/nat-web.log)" = 203.0.113.1 ] || fail "Сайт видит клиента с адресом $(tail -1 /var/lib/lab/nat-web.log), а не с внешним адресом роутера"
ok "офис выходит в интернет через 203.0.113.1"
```

```text hint
1. Создать на роутере таблицу NAT и цепочку, которая срабатывает после решения о маршрутизации (на выходе из роутера).
2. Добавить правило: пакеты из офисной сети, уходящие через внешний интерфейс, получают адрес источника внешнего интерфейса.
3. Проверить с компьютера загрузку сайта и посмотреть таблицу трансляций на роутере.
```

```bash solution
sudo ip netns exec lab-r1 nft add table ip nat
sudo ip netns exec lab-r1 nft 'add chain ip nat postrouting { type nat hook postrouting priority 100; }'
sudo ip netns exec lab-r1 nft add rule ip nat postrouting oifname "eth1" ip saddr 192.168.1.0/24 masquerade
sudo ip netns exec lab-pc1 curl -s http://198.51.100.10/
sudo ip netns exec lab-r1 conntrack -L 2>/dev/null | head -3 || true
```

```text review
Эталон: таблица `ip nat`, цепочка `postrouting` (hook postrouting) и правило `oifname "eth1" ip saddr 192.168.1.0/24 masquerade`.

- **masquerade** берёт адрес исходящего интерфейса сам — удобно, если внешний адрес выдаётся по DHCP. При постоянном адресе можно `snat to 203.0.113.1` — чуть быстрее.
- Ответ сайта приходит на 203.0.113.1, conntrack находит запись трансляции и возвращает адрес получателя 192.168.1.10 — без отдельного правила.
- Добавить провайдеру маршрут в 192.168.1.0/24 — не решение: в интернете серые адреса не маршрутизируются.
- Cisco: `ip nat inside` / `ip nat outside` на интерфейсах и `ip nat inside source list 1 interface Gi0/1 overload`.
```

### Пробросить порт

Офис уже выходит в интернет через NAT. На `lab-pc1` работает внутренний веб-сервер (порт 80). Сделайте так, чтобы из интернета он открывался по адресу **`http://203.0.113.1:8080/`** — проброс порта 8080 роутера на порт 80 `lab-pc1`. Проверка откроет этот адрес с сайта `lab-web`.

```bash setup
lab_net_reset
lab_nat_topo
ip netns exec lab-r1 nft -f - <<'EOF'
table ip nat {
  chain postrouting {
    type nat hook postrouting priority 100;
    oifname "eth1" ip saddr 192.168.1.0/24 masquerade
  }
}
EOF
lab_wait_port pc1 0.0.0.0 80
```

```bash check
for n in pc1 r1 isp web; do ip netns list | grep -q "^lab-$n" || fail "Устройства lab-$n нет — нажмите «Начать задачу» заново"; done
r=$(ip netns exec lab-web curl -s --max-time 4 http://203.0.113.1:8080/)
[ "$r" = "office web" ] || fail "http://203.0.113.1:8080/ из интернета не открывает веб-сервер lab-pc1"
ip netns exec lab-web curl -s --max-time 3 http://203.0.113.1:80/ | grep -q "office web" && fail "Веб-сервер офиса открыт из интернета и на порту 80 — проброшен лишний порт"
r=$(ip netns exec lab-pc1 curl -s --max-time 4 http://198.51.100.10/)
[ "$r" = "internet site" ] || fail "Офис перестал выходить в интернет"
ok "203.0.113.1:8080 → 192.168.1.10:80"
```

```text hint
1. Нужна цепочка NAT, которая срабатывает до маршрутизации (на входе в роутер).
2. Правило: пакеты, пришедшие на внешний интерфейс на порт 8080 по TCP, получают адрес и порт назначения внутреннего сервера.
3. Проверить извне по внешнему адресу роутера и порту 8080.
```

```bash solution
sudo ip netns exec lab-r1 nft 'add chain ip nat prerouting { type nat hook prerouting priority -100; }'
sudo ip netns exec lab-r1 nft add rule ip nat prerouting iifname "eth1" tcp dport 8080 dnat to 192.168.1.10:80
sudo ip netns exec lab-r1 nft list table ip nat
sudo ip netns exec lab-web curl -s http://203.0.113.1:8080/
```

```text review
Эталон: цепочка `prerouting` (hook prerouting) и правило `iifname "eth1" tcp dport 8080 dnat to 192.168.1.10:80`.

- DNAT меняет адрес получателя **до** маршрутизации — поэтому роутер дальше просто отправляет пакет во внутреннюю сеть.
- Ответ сервера возвращается тем же путём, conntrack меняет источник обратно на 203.0.113.1:8080.
- Ограничение `iifname "eth1"` важно: без него правило сработает и для пакетов из офиса на этот адрес.
- Каждый проброшенный порт — дыра в периметре: открывайте только нужное, по возможности — только с нужных адресов, а для администрирования используйте VPN.
```

## Тест

### Какие диапазоны адресов называют «серыми» (RFC 1918)?
- [x] 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
- [ ] 100.64.0.0/10 и 169.254.0.0/16
- [ ] 127.0.0.0/8
- [ ] Любые адреса класса C
> 100.64.0.0/10 — CGNAT провайдеров, тоже не маршрутизируется в интернете.

### Что такое NAT?
- [ ] Протокол маршрутизации
- [x] Замена IP-адресов (и портов) в заголовках пакетов на границе сети
- [ ] Шифрование трафика
- [ ] Раздача адресов
> Позволяет многим устройствам выходить в интернет через один белый адрес.

### Чем PAT (NAT overload) отличается от статического NAT?
- [ ] PAT медленнее
- [x] PAT транслирует много внутренних адресов в один внешний, различая их по портам
- [ ] Статический NAT работает только для UDP
- [ ] Ничем
> Так работает любой домашний роутер.

### В какой цепочке nftables выполняется маскарадинг (SNAT)?
- [ ] prerouting
- [x] postrouting
- [ ] input
- [ ] output
> Источник меняют после решения о маршруте.

### В какой цепочке выполняется проброс порта (DNAT)?
- [x] prerouting
- [ ] postrouting
- [ ] forward
- [ ] input
> Получателя меняют до маршрутизации.

### Зачем на Cisco команды ip nat inside и ip nat outside?
- [ ] Включают маршрутизацию
- [x] Помечают внутренние и внешние интерфейсы — трансляция выполняется при переходе пакета между ними
- [ ] Задают ACL
- [ ] Включают DHCP
> Без пометок правила NAT не сработают.

### Как в Linux посмотреть таблицу трансляций NAT?
= conntrack -L
= conntrack
> Пакет conntrack; на Cisco — show ip nat translations.

### Почему из интернета нельзя подключиться к компьютеру за NAT без проброса порта?
- [ ] Компьютер выключен
- [x] Для входящего соединения у роутера нет записи трансляции — он не знает, кому из внутренних узлов отдать пакет
- [ ] Блокирует DNS
- [ ] Порты TCP закрыты по умолчанию
> Нужно правило DNAT.

### Чем masquerade отличается от snat to <адрес>?
- [x] masquerade сам берёт адрес исходящего интерфейса — удобно при динамическом внешнем адресе
- [ ] masquerade меняет порты, snat нет
- [ ] snat работает только для UDP
- [ ] Ничем
> snat с фиксированным адресом немного быстрее.

### Что такое CGNAT?
- [ ] NAT на Cisco
- [x] NAT на стороне провайдера: клиент получает адрес из 100.64.0.0/10, а не белый
- [ ] NAT для IPv6
- [ ] Шифрованный NAT
> Двойной NAT: проброс портов у себя на роутере не поможет.

### Почему для управления сетевыми устройствами используют SSH, а не Telnet?
- [ ] SSH быстрее
- [x] Telnet передаёт логин, пароль и команды открытым текстом
- [ ] Telnet не поддерживается Cisco
- [ ] SSH не требует пароля
> На Cisco: transport input ssh на line vty.

### Что нужно включить на Cisco перед использованием SSH?
- [ ] DHCP
- [x] Имя устройства и домен, RSA-ключи (crypto key generate rsa), локального пользователя
- [ ] OSPF
- [ ] VTP
> И ip ssh version 2, transport input ssh.

### Чем опасен широкий проброс портов?
- [ ] Ничем
- [x] Каждый проброшенный порт открывает внутренний сервис всему интернету
- [ ] Замедляет NAT
- [ ] Ломает DHCP
> Открывайте только нужное; для администрирования — VPN.
