#!/usr/bin/env bash
# Sign a zipaligned release APK. Never print credentials or store them in the checkout.
set -euo pipefail
umask 077
input=${1:-android/app/build/outputs/apk/release/app-release-unsigned.apk}
output=${2:-dist/ShowAIMyLocation.apk}
tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/35.0.0"
test ! -e "$output" || { echo "Output already exists" >&2; exit 1; }
mkdir -p "$(dirname "$output")"
"$tools/zipalign" -c -P 16 4 "$input"
work=$(mktemp -d)
trap 'rm -f "$work/signing.p12" && rmdir "$work"' EXIT

if [[ -n ${ANDROID_KEYSTORE_BASE64:-} ]]; then
  printf %s "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$work/signing.p12"
  key="$work/signing.p12"
elif [[ -n ${ANDROID_KEYSTORE_PATH:-} ]]; then
  key=$ANDROID_KEYSTORE_PATH
elif [[ ${ALLOW_EPHEMERAL_SIGNING:-0} == 1 && -z ${ANDROID_KEY_ALIAS:-} && -z ${ANDROID_KEYSTORE_PASSWORD:-} && -z ${ANDROID_KEY_PASSWORD:-} ]]; then
  echo 'Using an ephemeral signing key. Future APKs signed with other keys require uninstalling this one.' >&2
  key="$work/signing.p12"
  export ANDROID_KEYSTORE_PASSWORD
  ANDROID_KEYSTORE_PASSWORD=$(openssl rand -hex 32)
  ANDROID_KEY_ALIAS=temporary
  keytool -genkeypair -keystore "$key" -storetype PKCS12 -alias "$ANDROID_KEY_ALIAS" \
    -storepass:env ANDROID_KEYSTORE_PASSWORD -keyalg RSA -keysize 3072 -validity 10000 \
    -dname 'CN=ShowAIMyLocation Contributors' -noprompt
else
  echo 'Configure an Android keystore or explicitly opt in to ephemeral signing.' >&2
  exit 1
fi

: "${ANDROID_KEYSTORE_PASSWORD:?Missing keystore password}" "${ANDROID_KEY_ALIAS:?Missing key alias}"
export ANDROID_KEY_PASSWORD=${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}
"$tools/apksigner" sign --ks "$key" --ks-key-alias "$ANDROID_KEY_ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
  --v4-signing-enabled false --out "$output" "$input"
"$tools/apksigner" verify --verbose "$output"
