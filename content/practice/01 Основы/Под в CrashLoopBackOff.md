---
title: "Под в CrashLoopBackOff"
slug: k8s-crashloop
order: 7
severity: high
minutes: 15
difficulty: Средне
tags: [kubernetes, configmap, kubectl logs]
summary: "После переезда настроек в ConfigMap под API падает сразу после старта. Kubernetes перезапускает его с растущей паузой."
---

# Под в CrashLoopBackOff

**Алерт `KubePodCrashLooping`, 13:10.** Под `api` в namespace `inc-shop` перезапускается: статус `CrashLoopBackOff`.

Команда переносит настройки приложений из манифестов в ConfigMap. Сегодня перенесли API: переменные окружения убрали из Deployment, создали ConfigMap `api-config` и подключили его целиком. Сразу после выкладки под ушёл в CrashLoopBackOff.

**Что известно**

- Кластер k3s на этом сервере, `kubectl` настроен. Namespace `inc-shop`, Deployment `api`.
- Настройки приложения должны жить в ConfigMap `api-config`. Образ и команду запуска не трогаем.

## Лаборатория

```bash lib
K="kubectl -n inc-shop"
```

### Поднять под API

Deployment `api` в `inc-shop` готов (под Ready и не перезапускается), приложение получает настройки из ConfigMap `api-config`.

```bash setup
kubectl create namespace inc-shop >/dev/null 2>&1
$K delete deployment api --ignore-not-found --wait=true >/dev/null 2>&1
$K delete configmap api-config --ignore-not-found >/dev/null 2>&1
$K apply -f - >/dev/null <<'EOF'
apiVersion: v1
kind: ConfigMap
metadata:
  name: api-config
data:
  DB_HSOT: postgres.inc-shop.svc
  DB_NAME: shop
  LOG_LEVEL: info
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 1
  selector:
    matchLabels: {app: api}
  template:
    metadata:
      labels: {app: api}
    spec:
      terminationGracePeriodSeconds: 1
      containers:
        - name: api
          image: python:3.12-slim
          imagePullPolicy: IfNotPresent
          envFrom:
            - configMapRef: {name: api-config}
          command: ["python3", "-u", "-c"]
          args:
            - |
              import os, sys
              from http.server import BaseHTTPRequestHandler, HTTPServer
              for k in ("DB_HOST", "DB_NAME"):
                  if not os.environ.get(k):
                      print(f"FATAL: required setting {k} is not set", file=sys.stderr); sys.exit(1)
              print(f"api started, db={os.environ['DB_HOST']}/{os.environ['DB_NAME']}")
              class H(BaseHTTPRequestHandler):
                  def do_GET(self):
                      self.send_response(200); self.end_headers(); self.wfile.write(b"api ok\n")
              HTTPServer(("", 8080), H).serve_forever()
          readinessProbe:
            httpGet: {path: /, port: 8080}
            periodSeconds: 2
EOF
for i in $(seq 30); do $K get pods -l app=api -o jsonpath='{.items[*].status.containerStatuses[*].restartCount}' 2>/dev/null | grep -q '[1-9]' && break; sleep 2; done
true
```

```bash check
$K get deployment api >/dev/null 2>&1 || fail "Deployment api в inc-shop нет — нажмите «Начать задачу» заново"
img=$($K get deployment api -o jsonpath='{.spec.template.spec.containers[0].image}')
[ "$img" = python:3.12-slim ] || fail "Образ приложения изменён"
$K get deployment api -o jsonpath='{.spec.template.spec.containers[0].args[0]}' | grep -q 'required setting' || fail "Команда запуска приложения изменена"
$K get deployment api -o jsonpath='{.spec.template.spec.containers[0].env[*].name}' | grep -q DB_ && fail "Настройки DB_* заданы прямо в Deployment, а не в ConfigMap"
[ -n "$($K get configmap api-config -o jsonpath='{.data.DB_HOST}' 2>/dev/null)" ] || fail "В ConfigMap api-config нет настройки DB_HOST"
$K rollout status deployment/api --timeout=40s >/dev/null 2>&1 || fail "Deployment api не готов: под не проходит проверку готовности"
pod=$($K get pods -l app=api --field-selector=status.phase=Running -o go-template='{{range .items}}{{if not .metadata.deletionTimestamp}}{{.metadata.name}}{{"\n"}}{{end}}{{end}}' | head -1)
[ -n "$pod" ] || fail "Нет работающего пода api"
[ "$($K get pod "$pod" -o jsonpath='{.status.containerStatuses[0].ready}')" = true ] || fail "Под $pod не Ready"
sleep 3
[ "$($K get pod "$pod" -o jsonpath='{.status.containerStatuses[0].restartCount}')" = 0 ] || fail "Под $pod перезапускается"
[ -n "$($K exec "$pod" -- printenv DB_HOST 2>/dev/null)" ] || fail "Приложение в поде не видит DB_HOST"
ok "под $pod Ready, DB_HOST=$($K exec "$pod" -- printenv DB_HOST)"
```

```text hint
1. Посмотреть поды в namespace и описание падающего: код завершения и события.
2. Прочитать логи упавшего контейнера — у пода в CrashLoopBackOff есть логи предыдущего запуска.
3. Сравнить, какие настройки ждёт приложение и какие ключи на самом деле есть в ConfigMap. Исправить ConfigMap. Переменные из ConfigMap попадают в контейнер только при создании пода — значит, поды нужно пересоздать.
```

```bash solution
kubectl -n inc-shop get pods
kubectl -n inc-shop describe pod -l app=api | grep -A4 'Last State'
kubectl -n inc-shop logs deploy/api --previous || kubectl -n inc-shop logs deploy/api
kubectl -n inc-shop get configmap api-config -o yaml
kubectl -n inc-shop patch configmap api-config --type=json -p '[{"op":"remove","path":"/data/DB_HSOT"},{"op":"add","path":"/data/DB_HOST","value":"postgres.inc-shop.svc"}]'
kubectl -n inc-shop rollout restart deployment/api
kubectl -n inc-shop rollout status deployment/api --timeout=60s
kubectl -n inc-shop get pods
```

```text review
Причина: в ConfigMap ключ записан с опечаткой — `DB_HSOT` вместо `DB_HOST`. Приложение при старте проверяет обязательные настройки и выходит с кодом 1: `FATAL: required setting DB_HOST is not set`. Kubernetes перезапускает контейнер с паузой 10 с, 20 с, 40 с… до 5 минут — это и есть CrashLoopBackOff.

- Порядок разбора: `kubectl get pods` → `kubectl describe pod` (Last State, Exit Code, Events) → `kubectl logs --previous` (логи прошлого, упавшего запуска; без `--previous` у только что перезапущенного контейнера лог может быть пуст).
- Exit Code 1 — ошибка приложения, 137 — убит (часто OOMKilled), 127/128 — не найдена команда или образ запущен не с той точкой входа.
- `envFrom` и `env.valueFrom.configMapKeyRef` читаются **один раз при создании пода**. Поменять ConfigMap мало — нужен `kubectl rollout restart`. ConfigMap, смонтированный томом, обновляется в поде сам (с задержкой до минуты), но приложение должно перечитать файл.
- `envFrom` молча пропускает лишние и опечатанные ключи. С `env` + `configMapKeyRef` (без `optional: true`) под не создастся вовсе, а в событиях будет понятная ошибка `couldn't find key DB_HOST` — так опечатка видна сразу.
- Чтобы опечатки не доезжали до кластера: Kustomize `configMapGenerator` (имя ConfigMap с хешем — изменение само пересоздаёт поды) и проверка манифестов в CI.
```
