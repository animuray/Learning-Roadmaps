---
title: "HTTP 200, но белый экран"
slug: white-screen
order: 13
severity: medium
minutes: 15
difficulty: Средне
tags: [nginx, mime, curl]
summary: "Мониторинг зелёный — главная отвечает 200. А пользователи видят пустую белую страницу. Ошибка не на сервере приложения, а в том, как отдаётся статика."
---

# HTTP 200, но белый экран

**Обращения в поддержку, 12:30.** «Сайт открывается, но страница пустая». Мониторинг при этом зелёный: главная отвечает `200 OK` за 20 мс.

Утром админ «поправил кодировку» в конфиге фронтенда: русские буквы на странице отображались кракозябрами. Кодировка теперь правильная, но после этого и появился белый экран. Разработчик фронтенда прислал скриншот консоли браузера:

```text
Refused to execute script from 'https://shop.inc.lab/assets/app.js' because its MIME type
('application/octet-stream') is not executable, and strict MIME type checking is enabled.
Refused to apply style from 'https://shop.inc.lab/assets/app.css' because its MIME type
('application/octet-stream') is not a supported stylesheet MIME type.
```

**Что известно**

- Фронтенд — статика, nginx на `127.0.0.1:9240`, конфиг `/etc/nginx/sites-enabled/inc-front.conf`, файлы в `/srv/inc-front`.
- Заголовок безопасности `X-Content-Type-Options: nosniff` — требование службы безопасности, он должен остаться.

## Лаборатория

```bash lib
inc_nginx() { systemctl enable -q nginx 2>/dev/null; nginx -t -q 2>/dev/null || return 1; systemctl is-active -q nginx && systemctl reload nginx || systemctl restart nginx; }
```

### Вернуть страницу

Страница, скрипты и стили отдаются с правильными типами содержимого, русский текст — в UTF-8, заголовок `nosniff` на месте.

```bash setup
rm -rf /srv/inc-front && mkdir -p /srv/inc-front/assets
cat > /srv/inc-front/index.html <<'EOF'
<!doctype html>
<html lang="ru"><head><link rel="stylesheet" href="/assets/app.css"><title>Магазин</title></head>
<body><div id="app"></div><script src="/assets/app.js"></script></body></html>
EOF
echo 'document.getElementById("app").textContent = "Каталог загружен";' > /srv/inc-front/assets/app.js
echo 'body { font-family: sans-serif; }' > /srv/inc-front/assets/app.css
cat > /etc/nginx/sites-enabled/inc-front.conf <<'EOF'
server {
    listen 127.0.0.1:9240;
    server_name shop.inc.lab;
    root /srv/inc-front;
    add_header X-Content-Type-Options nosniff always;

    # кракозябры на главной: явно задаём тип и кодировку для html
    types {
        text/html html;
    }
    charset utf-8;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
EOF
inc_nginx
```

```bash check
nginx -t -q 2>/dev/null || fail "Конфигурация nginx с ошибками"
[ "$(systemctl is-active nginx)" = active ] || fail "nginx не работает"
ct() { curl -s -o /dev/null -w '%{content_type}' --max-time 3 "127.0.0.1:9240$1"; }
h=$(ct /); [[ "$h" == text/html* ]] || fail "Главная отдаётся как «$h»"
[[ "${h,,}" == *charset=utf-8* ]] || fail "У главной не указана кодировка UTF-8 («$h»)"
j=$(ct /assets/app.js); [[ "$j" =~ ^(application|text)/javascript ]] || fail "Скрипт отдаётся как «$j»"
c=$(ct /assets/app.css); [[ "$c" == text/css* ]] || fail "Стили отдаются как «$c»"
curl -sI --max-time 3 127.0.0.1:9240/assets/app.js | grep -qi '^x-content-type-options: *nosniff' || fail "Заголовок X-Content-Type-Options: nosniff пропал"
ok "html: $h; js: $j; css: $c"
```

```text hint
1. Запросить скрипт и стили и посмотреть заголовки ответа, а не тело: какой тип содержимого сообщает сервер.
2. Разобраться, откуда nginx берёт тип по расширению файла и что происходит, когда в блоке сервера задают свой список типов.
3. Убрать то, что ломает типы, сохранив кодировку и заголовок безопасности. Проверить конфиг и применить.
```

```bash solution
curl -sI 127.0.0.1:9240/ | grep -i -E 'content-type|nosniff'
curl -sI 127.0.0.1:9240/assets/app.js | grep -i content-type
cat /etc/nginx/sites-enabled/inc-front.conf
grep -n mime.types /etc/nginx/nginx.conf
sudo sed -i '/# кракозябры/,/^    }$/d' /etc/nginx/sites-enabled/inc-front.conf
cat /etc/nginx/sites-enabled/inc-front.conf
sudo nginx -t && sudo systemctl reload nginx
curl -sI 127.0.0.1:9240/assets/app.js | grep -i content-type
curl -sI 127.0.0.1:9240/ | grep -i content-type
```

```text review
Причина: блок `types { text/html html; }` внутри `server` **заменяет**, а не дополняет таблицу типов из `/etc/nginx/mime.types`, подключённую в `http`. Теперь nginx знает только `.html`. Всё остальное получает `default_type` — `application/octet-stream`. С заголовком `nosniff` браузер обязан отказаться выполнять такой скрипт и применять такие стили. Страница приходит с кодом 200, но остаётся пустой.

- Кодировку задаёт директива `charset utf-8;` — её было достаточно. Блок `types` для этого не нужен.
- Диагностика «200, но не работает» — по **заголовкам**: `curl -sI url | grep -i content-type` для каждого ресурса, а в браузере — вкладка Network и консоль.
- `nosniff` убирать нельзя: без него браузер «угадывает» тип, и загруженный пользователем файл с картинкой внутри может выполниться как скрипт (XSS).
- Мониторинг должен проверять не только код ответа главной, но и содержимое: что ключевые ресурсы отдаются с нужным типом, а страница содержит ожидаемый текст. Для SPA — синтетический тест в настоящем браузере (Playwright, blackbox с проверкой тела).
- Если свои типы всё же нужны, их добавляют в `http`-блок или в `location` вместе с `include mime.types;`.
```

```text notes
nosniff[^\n]*(sed|d$)|sed[^\n]*nosniff => Заголовок nosniff трогали — по условию он должен остаться: он защищает от выполнения файлов не того типа.
```
