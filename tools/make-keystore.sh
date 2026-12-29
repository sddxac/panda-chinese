#!/bin/bash
# Generate the PandaChinese release signing keystore (run once).
#
#   keystore/panda-chinese.keystore   alias: pandachinese
#
# Password: taken from $PANDA_KEYSTORE_PASS if set; otherwise a random
# password is generated and stored in keystore/keystore-password.txt
# (chmod 600) so future rebuilds (e.g. swapping in real audio) keep
# working with one command. The whole keystore/ directory is
# gitignored. The password is never printed, logged or committed.
#
# BACK UP BOTH FILES somewhere safe (password manager / offline copy):
# losing the keystore or its password means future APKs cannot be
# installed as updates over this one.
set -euo pipefail
cd "$(dirname "$0")/.."

KS_DIR="$PWD/keystore"
KS="$KS_DIR/panda-chinese.keystore"
PASS_FILE="$KS_DIR/keystore-password.txt"
ALIAS="pandachinese"

if [ -f "$KS" ]; then
  echo "Keystore already exists: $KS (refusing to overwrite signing identity)"
  exit 0
fi

# Locate a JDK (same toolchain convention as build-apk.sh).
if [ -n "${PANDA_TOOLCHAIN:-}" ]; then TC="$PANDA_TOOLCHAIN";
elif [ -d "$PWD/toolchain/jdk" ]; then TC="$PWD/toolchain";
else TC="$PWD/../kids-tv-learning/toolchain"; fi
export JAVA_HOME="$TC/jdk"
export PATH="$JAVA_HOME/bin:$PATH"

mkdir -p "$KS_DIR"
chmod 700 "$KS_DIR"

if [ -n "${PANDA_KEYSTORE_PASS:-}" ]; then
  echo "Using password from PANDA_KEYSTORE_PASS environment variable (no password file written)."
else
  PANDA_KEYSTORE_PASS="$(python3 -c 'import secrets,string; print("".join(secrets.choice(string.ascii_letters+string.digits) for _ in range(32)))')"
  export PANDA_KEYSTORE_PASS
  (umask 077 && printf '%s' "$PANDA_KEYSTORE_PASS" > "$PASS_FILE")
  chmod 600 "$PASS_FILE"
  echo "Generated a random keystore password -> $PASS_FILE (chmod 600, gitignored)."
fi

keytool -genkeypair -keystore "$KS" -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass:env PANDA_KEYSTORE_PASS -keypass:env PANDA_KEYSTORE_PASS \
  -dname "CN=PandaChinese, O=PandaChinese, C=GB" >/dev/null
chmod 600 "$KS"
unset PANDA_KEYSTORE_PASS

echo "Keystore created: $KS (alias: $ALIAS)"
echo "IMPORTANT: back up the keystore file AND its password now."
