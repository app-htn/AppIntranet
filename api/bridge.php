<?php
declare(strict_types=1);
ini_set('display_errors', '0');
require __DIR__ . '/bootstrap.php';
$config = require __DIR__ . '/config.php';
htn_no_cache();
if (!$config['enabled']) htn_fail(503, 'gateway-config', 'A integração está desativada.');
$tls = htn_tls_state($config);
if (!$tls['https']) {
    $message = ($tls['forwarded_proto'] === 'https' || $tls['cloudflare_visitor'] === 'https')
        ? 'O túnel informou HTTPS, mas o PHP não confirmou o proxy. Abra api/status.php para verificar a conexão.'
        : 'O PHP não recebeu a confirmação HTTPS. Abra api/status.php para verificar o Tunnel.';
    htn_fail(403, 'gateway-https', $message);
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') htn_fail(405, 'gateway-method', 'Método não permitido.');
if (!function_exists('curl_init')) htn_fail(503, 'gateway-config', 'Ative a extensão cURL no PHP do servidor.');
try { htn_start_session(); } catch (Throwable $e) { htn_fail(503, 'gateway-config', 'Não foi possível iniciar a sessão no servidor.'); }

$csrf = (string)($_SERVER['HTTP_X_HTN_CSRF'] ?? '');
if ($csrf === '' || !hash_equals($_SESSION['htn_csrf'], $csrf)) htn_fail(403, 'gateway-csrf', 'Recarregue a página para renovar a sessão.');
if ((string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site') htn_fail(403, 'gateway-csrf', 'Origem não autorizada.');
if (stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== 0) htn_fail(415, 'gateway-request', 'Formato não permitido.');

$limit = (int)$config['max_request_bytes'];
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > $limit) htn_fail(413, 'gateway-request', 'Arquivo acima do limite permitido.');
$raw = file_get_contents('php://input', false, null, 0, $limit + 1);
if ($raw === false || strlen($raw) > $limit) htn_fail(413, 'gateway-request', 'Requisição acima do limite permitido.');
$message = json_decode($raw, true, 32);
if (!is_array($message)) htn_fail(400, 'gateway-request', 'Requisição inválida.');
unset($raw);

// Logout does not contact any upstream endpoint.
if (($message['action'] ?? '') === 'logout') {
    $token = (string)($message['token'] ?? '');
    if (isset($_SESSION['htn_token_hash']) && $token !== '' && hash_equals($_SESSION['htn_token_hash'], hash('sha256', $token))) {
        unset($_SESSION['htn_token_hash']);
    }
    session_write_close();
    http_response_code(204);
    exit;
}

try {
    [$origin, $path, $url, $hasQuery] = htn_target((string)($message['url'] ?? ''));
} catch (Throwable $e) { htn_fail(400, 'gateway-request', 'Endereço ou rota inválida.'); }
$method = strtoupper((string)($message['method'] ?? 'GET'));
$login = in_array($origin, $config['login_origins'], true)
    && in_array($path, ['/auth', '/usuario_foto/auth'], true)
    && $method === 'POST' && !$hasQuery;
if (!$login && (!in_array($origin, $config['api_origins'], true) || !htn_route_allowed($method, $path))) {
    htn_fail(403, 'gateway-route', 'Origem ou rota não habilitada pela configuração do servidor PHP.');
}

$headers = $message['headers'] ?? [];
if (!is_array($headers)) htn_fail(400, 'gateway-request', 'Cabeçalhos inválidos.');
$headers = array_change_key_case($headers, CASE_LOWER);
$incomingAuth = $headers['authorization'] ?? '';
$token = is_string($incomingAuth) && preg_match('/^Bearer ([A-Za-z0-9._~+\/-]+=*)$/Di', $incomingAuth, $m) ? $m[1] : '';
if (!$login) {
    if ($token === '' || !isset($_SESSION['htn_token_hash']) || !hash_equals($_SESSION['htn_token_hash'], hash('sha256', $token))) {
        htn_fail(401, 'gateway-session', 'Sessão PHP expirada. Entre novamente na Intranet.');
    }
    // Do not allow a browser's token/header to choose another server.
}
$body = $message['body'] ?? null;
if ($body !== null && !is_string($body)) htn_fail(400, 'gateway-request', 'Corpo da requisição inválido.');
if ($login) {
    if (!is_string($body) || $body === '') htn_fail(400, 'gateway-request', 'Informe os dados de acesso.');
    $now = time();
    $window = (int)$config['auth_window_seconds'];
    $attempts = array_filter((array)($_SESSION['htn_attempts'] ?? []), static function ($t) use ($now, $window) { return is_int($t) && $t > $now - $window; });
    if (count($attempts) >= (int)$config['auth_attempt_limit']) htn_fail(429, 'gateway-rate', 'Muitas tentativas. Aguarde um minuto.');
    $attempts[] = $now;
    $_SESSION['htn_attempts'] = array_values($attempts);
    unset($_SESSION['htn_token_hash']);
}
$forward = ['Accept: application/json, text/plain, */*'];
if (!$login) $forward[] = 'Authorization: Bearer ' . $token;
if ($body !== null && !in_array($method, ['GET', 'HEAD'], true)) {
    $type = $headers['content-type'] ?? 'application/json';
    if (!is_string($type) || !preg_match('~^(?:application/json|text/plain)(?:;\s*charset=[A-Za-z0-9_-]+)?$~Di', $type)) htn_fail(415, 'gateway-request', 'Tipo de conteúdo não permitido.');
    $forward[] = 'Content-Type: ' . $type;
}
// Release session lock for concurrent authenticated API calls. Login keeps
// the lock until it has stored the digest of the genuine upstream result.
if (!$login) session_write_close();

$ch = curl_init($url);
if ($ch === false) htn_fail(502, 'gateway-network', 'Não foi possível conectar ao serviço HTN.');
$response = '';
$tooLarge = false;
$maxResponse = (int)$config['max_response_bytes'];
$requestedTimeout = max(1, min((int)$config['request_timeout'], (int)($message['timeout'] ?? $config['request_timeout'])));
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_HTTPHEADER => $forward,
    CURLOPT_RETURNTRANSFER => false,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
    CURLOPT_PROXY => '',
    CURLOPT_CONNECTTIMEOUT => min((int)$config['connection_timeout'], $requestedTimeout),
    CURLOPT_TIMEOUT => $requestedTimeout,
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_NOSIGNAL => true,
    CURLOPT_WRITEFUNCTION => static function ($curl, string $chunk) use (&$response, &$tooLarge, $maxResponse): int {
        if (strlen($response) + strlen($chunk) > $maxResponse) { $tooLarge = true; return 0; }
        $response .= $chunk;
        return strlen($chunk);
    },
]);
if ($method === 'HEAD') curl_setopt($ch, CURLOPT_NOBODY, true);
if ($body !== null && !in_array($method, ['GET', 'HEAD'], true)) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
unset($body, $message, $headers, $incomingAuth, $token);
$result = curl_exec($ch);
$status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$errno = curl_errno($ch);
curl_close($ch);

if ($tooLarge) htn_fail(502, 'gateway-response', 'A resposta do serviço excedeu o limite do servidor.');
if ($result === false || $status < 200 || $status > 599) {
    if ($errno === CURLE_OPERATION_TIMEDOUT) htn_fail(504, 'timeout', 'O serviço HTN demorou para responder.');
    htn_fail(502, 'network', 'O servidor PHP não conseguiu acessar o serviço HTN. Confira a rede e as portas autorizadas.');
}
if ($status >= 300 && $status < 400 && $status !== 304) htn_fail(502, 'gateway-response', 'Redirecionamento do serviço não permitido.');
if ($login && $status >= 200 && $status < 300) {
    $decoded = json_decode($response, true);
    $authenticated = htn_find_token($decoded);
    if ($authenticated !== '') {
        if (!session_regenerate_id(true)) htn_fail(503, 'gateway-config', 'Não foi possível renovar a sessão PHP.');
        $_SESSION['htn_token_hash'] = hash('sha256', $authenticated);
        unset($authenticated);
        $_SESSION['htn_attempts'] = [];
    }
}
if ($login) session_write_close();
http_response_code($status);
header('Content-Type: application/json; charset=utf-8');
if (!in_array($status, [204,205,304], true) && $method !== 'HEAD') echo $response;
