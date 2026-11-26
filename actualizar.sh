#!/bin/bash
# Reconstruye y reinicia ConectaUTS. Uso:  bash actualizar.sh
set -e
cd "$(dirname "$0")"

for var in OPENROUTER_API_KEY SUPABASE_URL SUPABASE_SERVICE_KEY FLASK_SECRET_KEY ADMIN_PASSWORD; do
  if ! grep -q "^${var}=." .env 2>/dev/null; then
    echo "ERROR: falta ${var} en el archivo .env (revisa la guía)."
    exit 1
  fi
done

PASS=$(grep "^ADMIN_PASSWORD=" .env | cut -d= -f2-)
if [ ${#PASS} -lt 8 ]; then
  echo "ERROR: ADMIN_PASSWORD debe tener al menos 8 caracteres."
  exit 1
fi

echo ">> Construyendo la imagen..."
sudo docker build -t flask-chat .

echo ">> Reiniciando el contenedor..."
sudo docker rm -f flask-chat >/dev/null 2>&1 || true
sudo docker run -d --name flask-chat --restart unless-stopped --env-file .env -p 5000:5000 flask-chat >/dev/null

echo ">> Esperando a que arranque..."
for i in $(seq 1 15); do
  if RES=$(curl -s --max-time 3 http://localhost:5000/health); then break; fi
  sleep 2
done
echo "Estado: ${RES:-sin respuesta}"
echo "(debe decir \"ai\":true, \"db\":true y \"admins\":true)"
IP=$(curl -s --max-time 2 http://checkip.amazonaws.com || true)
echo ">> Listo. Abre http://${IP:-IP_PUBLICA_DE_TU_EC2}:5000"
