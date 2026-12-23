#!/bin/sh
# Starts Coturn with settings taken from the environment.
set -eu
: "${TURN_SHARED_SECRET:?TURN_SHARED_SECRET must be set}"

own_ip="${TURN_RELAY_IP:-$(hostname -i | awk '{print $1}')}"
set -- -c "${TURN_CONFIG:-/etc/coturn/turnserver.conf}" --static-auth-secret="$TURN_SHARED_SECRET" --realm="${TURN_REALM:-helloji}" --listening-port="${TURN_PORT:-3478}" \
  --min-port="${TURN_MIN_PORT:-49160}" --max-port="${TURN_MAX_PORT:-49360}" --relay-ip="$own_ip" --allowed-peer-ip="$own_ip"

# Both people use this same relay, so it has to be allowed to talk to its own address and nothing else private.
if [ -n "${TURN_EXTERNAL_IP:-}" ]; then set -- "$@" --external-ip="$TURN_EXTERNAL_IP/$own_ip" --allowed-peer-ip="$TURN_EXTERNAL_IP"; fi
if [ -n "${TURN_TLS_CERT:-}" ]; then set -- "$@" --tls-listening-port="${TURN_TLS_PORT:-5349}" --cert="$TURN_TLS_CERT" --pkey="$TURN_TLS_KEY" --no-tlsv1 --no-tlsv1_1; else set -- "$@" --no-tls --no-dtls; fi
# Coturn drops root after opening its ports and key.
if [ "$(id -u)" = 0 ]; then set -- "$@" --proc-user=nobody --proc-group=nogroup; fi
if [ "${TURN_METRICS:-false}" = "true" ]; then set -- "$@" --prometheus; fi
if [ "${own_ip#127.}" != "$own_ip" ]; then set -- "$@" --allow-loopback-peers --listening-ip="$own_ip"; fi # Local tests only.
exec turnserver "$@"
