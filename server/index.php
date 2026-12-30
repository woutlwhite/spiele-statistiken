<?php
/* Verhindert, dass der Webserver den Inhalt dieses Ordners auflistet. */
http_response_code(404);
header('Content-Type: text/html; charset=utf-8');
echo '<!doctype html><title>404 Not Found</title><h1>Not Found</h1>';
