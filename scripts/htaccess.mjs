import { normalizeBase } from './env.mjs'

export function renderHtaccess(basePath) {
  const base = normalizeBase(basePath, '/')
  return `# VoraPod needs PHP 8.1+. On cPanel/Netsons this selects ea-php81 for this folder.
# If login still returns HTTP 500, set the domain to ea-php81 (or newer) in MultiPHP Manager.
<IfModule mime_module>
  AddHandler application/x-httpd-ea-php81 .php .php8 .phtml
</IfModule>

RewriteEngine On
RewriteBase ${base}
Options -Indexes

<Files ".env">
  Require all denied
</Files>

RewriteRule (^|/)\\.env$ - [F,L]
RewriteRule \\.sqlite$ - [F,L]

RewriteRule ^api/index\\.php$ - [L]
RewriteRule ^api(?:/.*)?$ api/index.php [QSA,L]

RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]

RewriteRule ^ index.html [L]
`
}

export function renderUserIni() {
  return `upload_max_filesize = 512M
post_max_size = 512M
max_execution_time = 300
max_input_time = 300
memory_limit = 512M
`
}
