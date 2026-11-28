---
title: "Service не видит поды"
slug: k8s-service-endpoints
order: 6
severity: high
minutes: 20
difficulty: Средне
tags: [kubernetes, service, endpoints, labels]
summary: "Поды витрины Running и Ready, а Service отвечает «connection refused». После рефакторинга манифестов связь между ними потерялась."
---

# Service не видит поды

**Алерт `StorefrontProbeFailed`, 14:40.** Проверка витрины через Service `storefront` в namespace `inc-web` не проходит.

Команда навела порядок в манифестах: привела метки к единому стилю и перевела контейнер на стандартный порт nginx. Поды после выкладки `Running` и `1/1 Ready`, в логах nginx ни одного запроса. Изнутри кластера `curl storefront` отвечает `Connection refused`.

**Что известно**

- Namespace `inc-web`: Deployment `storefront` (nginx) и Service `storefront` (порт `80`).
- Deployment выкатывается через CI — его не трогаем. Чинить нужно Service.

## Лаборатория

```bash lib
K="kubectl -n inc-web"
```

### Связать Service с подами

Service `storefront` направляет трафик на поды витрины: запрос на его адрес и порт 80 возвращает страницу. Deployment не изменён.

```bash setup
kubectl create namespace inc-web >/dev/null 2>&1
$K delete deployment storefront --ignore-not-found --wait=true >/dev/null 2>&1
$K delete service storefront --ignore-not-found >/dev/null 2>&1
$K delete configmap storefront-html --ignore-not-found >/dev/null 2>&1
$K apply -f - >/dev/null <<'EOF'
apiVersion: v1
kind: ConfigMap
metadata:
  name: storefront-html
data:
  index.html: "storefront ok\n"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: storefront
  labels: {app.kubernetes.io/name: storefront}
spec:
  replicas: 2
  selector:
    matchLabels: {app.kubernetes.io/name: storefront}
  template:
    metadata:
      labels: {app.kubernetes.io/name: storefront, app.kubernetes.io/part-of: shop}
    spec:
      terminationGracePeriodSeconds: 1
      containers:
        - name: nginx
          image: nginx:1.27-alpine
          imagePullPolicy: IfNotPresent
          ports:
            - {name: http, containerPort: 80}
          volumeMounts:
            - {name: html, mountPath: /usr/share/nginx/html}
          readinessProbe:
            httpGet: {path: /, port: 80}
            periodSeconds: 2
      volumes:
        - name: html
          configMap: {name: storefront-html}
---
apiVersion: v1
kind: Service
metadata:
  name: storefront
spec:
  selector:
    app: storefront
  ports:
    - port: 80
      targetPort: 8080
EOF
$K rollout status deployment/storefront --timeout=90s >/dev/null 2>&1
$K get deployment storefront -o jsonpath='{.metadata.generation}' > /var/lib/lab/inc-storefront.gen
true
```

```bash check
$K get deployment storefront >/dev/null 2>&1 || fail "Deployment storefront в inc-web нет — нажмите «Начать задачу» заново"
[ "$($K get deployment storefront -o jsonpath='{.metadata.generation}')" = "$(cat /var/lib/lab/inc-storefront.gen)" ] || fail "Deployment storefront изменён — его выкатывает CI"
$K get service storefront >/dev/null 2>&1 || fail "Service storefront нет"
eps=$($K get endpointslices -l kubernetes.io/service-name=storefront -o jsonpath='{.items[*].endpoints[*].addresses[*]}' 2>/dev/null)
[ -n "$eps" ] || fail "У Service storefront нет ни одного пода в endpoints"
[ "$(echo $eps | wc -w)" -ge 2 ] || fail "Service видит не все поды витрины: $eps"
for ip in $eps; do
  $K get pods -o jsonpath='{.items[*].status.podIP}' | tr ' ' '\n' | grep -qx "$ip" || fail "В endpoints Service адрес $ip — это не под витрины"
done
ip=$($K get service storefront -o jsonpath='{.spec.clusterIP}')
port=$($K get service storefront -o jsonpath='{.spec.ports[0].port}')
[ "$port" = 80 ] || fail "Service слушает порт $port, а должен 80"
r=$(curl -s --max-time 5 "http://$ip:80/")
[ "$r" = "storefront ok" ] || fail "Запрос на $ip:80 не доходит до витрины: $(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://$ip:80/)"
ok "Service storefront ($ip:80) → поды: $eps"
```

```text hint
1. Посмотреть, есть ли у Service адреса подов (endpoints). Пусто — значит, селектор Service не совпадает с метками подов. Сравнить их.
2. Когда адреса появятся, проверить, на какой порт контейнера Service отправляет трафик и какой порт контейнер слушает на самом деле.
3. Исправить селектор и целевой порт в Service (по имени порта или по номеру) и проверить запросом на адрес Service.
```

```bash solution
kubectl -n inc-web get pods --show-labels
kubectl -n inc-web get endpoints storefront
kubectl -n inc-web get service storefront -o yaml | sed -n '/spec:/,/type:/p'
kubectl -n inc-web patch service storefront --type=json -p '[{"op":"replace","path":"/spec/selector","value":{"app.kubernetes.io/name":"storefront"}}]'
kubectl -n inc-web get endpoints storefront
ip=$(kubectl -n inc-web get service storefront -o jsonpath='{.spec.clusterIP}')
curl -s --max-time 3 http://$ip/ || echo "connection refused"
kubectl -n inc-web get deploy storefront -o jsonpath='{.spec.template.spec.containers[0].ports}'; echo
kubectl -n inc-web patch service storefront --type=json -p '[{"op":"replace","path":"/spec/ports/0/targetPort","value":"http"}]'
curl -s --max-time 3 http://$ip/
```

```text review
Две поломки, вторая видна только после первой:

1. **Селектор.** В Service остался `app: storefront`, а поды теперь помечены `app.kubernetes.io/name: storefront`. Селектор не находит ни одного пода: endpoints пусты, kube-proxy отклоняет соединения — `Connection refused`.
2. **Целевой порт.** `targetPort: 8080`, а nginx в контейнере слушает 80. После исправления селектора endpoints появляются, но соединение на `podIP:8080` отвергается.

- Первый шаг для «Service не работает» — `kubectl get endpoints <svc>` (или `endpointslices`). Пусто — проблема в селекторе или подах не Ready. Адреса есть, но не отвечает — порт или само приложение.
- `targetPort: http` (по **имени** порта контейнера) переживёт смену номера порта в Deployment. Номер нужно менять в двух местах.
- Рефакторинг меток — опасная операция: селектор Deployment менять нельзя вовсе (`spec.selector` неизменяем), а Service, NetworkPolicy, PodDisruptionBudget и ServiceMonitor ссылаются на метки и молча перестают работать. Меняйте их в одном релизе — Helm-чарт или Kustomize с общими `commonLabels`.
- Быстрая проверка в обход Service: `kubectl port-forward pod/<pod> 8080:80` или `curl podIP:port` с узла.
```

```text notes
kubectl[^\n]*(edit|patch|apply|set|label)[^\n]*deploy => Меняли Deployment — по условию его выкатывает CI, чинить нужно Service.
```
