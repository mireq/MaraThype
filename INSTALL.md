# Deploy Zen Type

## Build and upload

Restore `public/books/` before building. Set `VITE_GOOGLE_CLIENT_ID` to Flask’s `GOOGLE_CLIENT_ID` for Drive sync.
Deploy Flask before publishing the frontend. Sessions expire six months after sign-in or the last successful token renewal.

```sh
set -e
npm ci
npm run build
rsync -az dist/ deploy@zen-type.com:/var/www/zen-type.com/web/static_assets/
```

## Flask

```sh
rsync -az backend/{wsgi.py,requirements.txt,schema.sql} deploy@zen-type.com:/var/www/zen-type.com/web/app/
```

On the server:

```sh
cd /var/www/zen-type.com/web/app
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
sudo -u zentype psql -d zentype -v ON_ERROR_STOP=1 -f schema.sql
.venv/bin/python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'
touch settings.env
chmod 600 settings.env
vi settings.env
```

Use the generated `SECRET_KEY` once. Keep it across deploys. Register the redirect URI in Google Cloud.

```ini
DATABASE_URL=postgresql:///zentype
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=https://zen-type.com/api/oauth/callback
SECRET_KEY=...
```

## systemd

`/etc/systemd/system/zen-type.service`

```ini
[Unit]
Description=Zen Type Flask API
After=network.target postgresql.service

[Service]
User=zentype
WorkingDirectory=/var/www/zen-type.com/web/app
EnvironmentFile=/var/www/zen-type.com/web/app/settings.env
ExecStart=/var/www/zen-type.com/web/app/.venv/bin/gunicorn --workers 1 --worker-class gthread --threads 8 --bind 127.0.0.1:8000 wsgi:app
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now zen-type.service
```

On upgrade, install requirements and rerun `schema.sql` before restarting. Run `sudo systemctl daemon-reload` after unit changes.

```sh
sudo systemctl restart zen-type.service
```

`/etc/cron.d/zen-type` (local PostgreSQL)

```cron
15 3 * * * zentype /usr/bin/psql -d zentype -v ON_ERROR_STOP=1 -qc 'DELETE FROM drive_sessions WHERE expires_at <= now()'
```

## Nginx

Check that every subdomain supports HTTPS before enabling `includeSubDomains`. Otherwise omit that directive.

Inside the HTTPS server block:

```nginx
root /var/www/zen-type.com/web/static_assets;
index index.html;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

location / {
    try_files $uri $uri/ =404;
}

location ^~ /api/ {
    access_log off;
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

```sh
sudo nginx -t && sudo systemctl reload nginx
```
