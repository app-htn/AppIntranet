<?php
declare(strict_types=1);
ini_set('display_errors', '0');
require __DIR__ . '/bootstrap.php';
$config = require __DIR__ . '/config.php';
htn_no_cache();
header('Content-Type: application/json; charset=utf-8');
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    http_response_code(405);
    echo '{"error":"Metodo nao permitido"}';
    exit;
}
// No headers containing secrets, IPs, paths, cookies or account data are exposed.
echo json_encode([
    'version' => '34.5.4',
    'tls' => htn_tls_state($config),
    'php_curl' => function_exists('curl_init'),
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
