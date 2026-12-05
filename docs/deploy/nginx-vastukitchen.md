# nginx settings for the CRM server (Ubuntu, nginx 1.18)

Why: the release mobile app opens many parallel requests (chat feed, complaints, activity) over cellular.
Over HTTP/1.1 and uncompressed JSON that was slow; HTTP/2 and gzip fix it. These are applied on the VPS,
not by the deploy, so keep this file in step with the server.

## `/etc/nginx/nginx.conf`, inside `http { ... }`
```nginx
gzip on;
gzip_vary on;
gzip_proxied any;
gzip_comp_level 5;
gzip_min_length 512;
gzip_types text/plain text/css application/json application/javascript text/xml application/xml image/svg+xml;
```

## `/etc/nginx/sites-enabled/vastukitchen`, both `443` server blocks (`crm.` and `api.`)
```nginx
listen 443 ssl http2; # managed by Certbot
listen [::]:443 ssl http2;
```
nginx 1.18 has no `http2 on;` directive (that needs 1.25.1 or newer): put `http2` on the `listen` line.

## Check
```bash
sudo nginx -t && sudo systemctl reload nginx
curl -sI --http2 https://api.vaastukitchen.com/api/health | head -1        # HTTP/2 200
curl -s -D - -o /dev/null -H 'Accept-Encoding: gzip' -H "Authorization: Bearer $T" \
  "https://api.vaastukitchen.com/api/complaints?page=1&pageSize=20" | grep -i content-encoding   # gzip
```
