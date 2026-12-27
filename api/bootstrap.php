<?php
declare(strict_types=1);

// Trusted-proxy checks are based on the server-side peer, not X-Forwarded-For.
function htn_ip_in_cidr(string $ip, string $cidr): bool {
    $parts = explode('/', $cidr, 2);
    $addr = @inet_pton($ip);
    $network = @inet_pton($parts[0]);
    if ($addr === false || $network === false || strlen($addr) !== strlen($network)) return false;
    $bits = strlen($addr) * 8;
    $prefix = isset($parts[1]) ? filter_var($parts[1], FILTER_VALIDATE_INT) : $bits;
    if ($prefix === false || $prefix < 0 || $prefix > $bits) return false;
    $bytes = intdiv($prefix, 8);
    $remaining = $prefix % 8;
    if (substr($addr, 0, $bytes) !== substr($network, 0, $bytes)) return false;
    if (!$remaining) return true;
    $mask = (0xff << (8 - $remaining)) & 0xff;
    return (ord($addr[$bytes]) & $mask) === (ord($network[$bytes]) & $mask);
}

function htn_tls_state(array $config, ?array $server = null): array {
    $server = $server ?? $_SERVER;
    $direct = in_array(strtolower((string)($server['HTTPS'] ?? '')), ['on','1','true','https'], true)
        || strtolower((string)($server['REQUEST_SCHEME'] ?? '')) === 'https'
        || (string)($server['SERVER_PORT'] ?? '') === '443';

    // Apache can preserve the underlying peer here even when mod_remoteip
    // has rewritten REMOTE_ADDR. Never infer the peer from request headers.
    $peer = (string)($server['CONN_REMOTE_ADDR'] ?? $server['REMOTE_ADDR'] ?? '');
    $local = htn_ip_in_cidr($peer, '127.0.0.0/8') || htn_ip_in_cidr($peer, '::1/128');
    // Local proxy may reach PHP through the same server's non-loopback address.
    if (!$local && filter_var($peer, FILTER_VALIDATE_IP) && $peer === (string)($server['SERVER_ADDR'] ?? '')) $local = true;
    $trusted = $local;
    foreach ((array)($config['trusted_proxy_cidrs'] ?? []) as $cidr) {
        if (is_string($cidr) && htn_ip_in_cidr($peer, $cidr)) { $trusted = true; break; }
    }
    $proxyOnly = ($config['proxy_only_ingress'] ?? false) === true;

    $forwardedRaw = strtolower(trim((string)($server['HTTP_X_FORWARDED_PROTO'] ?? '')));
    $forwarded = in_array($forwardedRaw, ['http','https'], true) ? $forwardedRaw : ($forwardedRaw === '' ? 'absent' : 'invalid');
    $visitorRaw = (string)($server['HTTP_CF_VISITOR'] ?? '');
    $visitorObj = strlen($visitorRaw) <= 256 ? json_decode($visitorRaw, true) : null;
    $cfScheme = is_array($visitorObj) ? strtolower((string)($visitorObj['scheme'] ?? '')) : '';
    $cfScheme = in_array($cfScheme, ['http','https'], true) ? $cfScheme : 'absent';
    // A Ray ID is diagnostic only; it cannot prove proxy identity.
    $cfRay = (bool) preg_match('/^[a-f0-9]{8,32}-[a-z0-9]{2,8}$/iD', (string)($server['HTTP_CF_RAY'] ?? ''));
    $proxyIdentity = $trusted || $proxyOnly;
    $secure = false;
    $source = 'none';

    if ($proxyIdentity && $cfScheme !== 'absent' && ($cfRay || $proxyOnly)) {
        // CF-Visitor is the browser→Cloudflare scheme. Hestia can overwrite
        // X-Forwarded-Proto with http when the tunnel connects locally.
        $secure = $cfScheme === 'https';
        $source = 'cloudflare-visitor';
    } elseif ($proxyIdentity && $forwarded !== 'absent' && $forwarded !== 'invalid') {
        $secure = $forwarded === 'https';
        $source = 'forwarded-proto';
    } elseif ($direct) {
        $secure = true;
        $source = 'direct';
    }

    return [
        'https' => $secure,
        'source' => $source,
        'direct_tls' => $direct,
        'forwarded_proto' => $forwarded,
        'cloudflare_visitor' => $cfScheme,
        'cloudflare_ray_present' => $cfRay,
        'trusted_peer' => $trusted,
        'local_peer' => $local,
        'proxy_only_ingress' => $proxyOnly,
    ];
}

function htn_https(array $config): bool {
    return htn_tls_state($config)['https'];
}

function htn_start_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    session_name('HTN_DESKTOP_PHP');
    $script = str_replace('\\', '/', (string)($_SERVER['SCRIPT_NAME'] ?? '/index.php'));
    $base = rtrim(dirname($script), '/');
    if (basename($script) === 'bridge.php') $base = rtrim(dirname($base), '/');
    if ($base === '.') $base = '';
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => ($base === '' ? '/' : $base . '/'),
        'secure' => true,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    if (!session_start()) throw new RuntimeException('Sessão PHP indisponível.');
    if (empty($_SESSION['htn_csrf'])) $_SESSION['htn_csrf'] = bin2hex(random_bytes(32));
}

function htn_no_cache(): void {
    header('Cache-Control: no-store, no-transform, private, max-age=0');
    header('Pragma: no-cache');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
}

function htn_fail(int $status, string $code, string $message): void {
    http_response_code($status);
    header('X-HTN-Gateway-Error: ' . $code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['message' => $message, 'kind' => $code], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

// Clone the client's token extraction only for a successful upstream login.
// No token is generated or signed locally.
function htn_find_token($v, int $depth = 0): string {
    if ($depth > 5) return '';
    if (is_string($v)) {
        if (strlen($v) > 24 && (substr_count($v, '.') === 2 || preg_match('/^Bearer\s+/i', $v))) {
            return trim((string)preg_replace('/^Bearer\s+/i', '', $v));
        }
        return '';
    }
    if (!is_array($v)) return '';
    foreach (['token','access_token','accessToken','jwt','JWT','BearerToken','bearerToken','authorization','Authorization'] as $key) {
        if (array_key_exists($key, $v)) {
            $token = htn_find_token($v[$key], $depth + 1);
            if ($token !== '') return $token;
        }
    }
    foreach ($v as $value) {
        $token = htn_find_token($value, $depth + 1);
        if ($token !== '') return $token;
    }
    return '';
}

// Reject arbitrary hosts, authorities, path escapes, and redirects. Keep the
// original query bytes because the legacy contract uses structured filters.
function htn_target(string $url): array {
    if (strlen($url) > 32768 || preg_match('/[\x00-\x20\x7F\\\\]/', $url)) throw new InvalidArgumentException('Endereço inválido.');
    $p = parse_url($url);
    if ($p === false || !isset($p['scheme'], $p['host']) || isset($p['user']) || isset($p['pass']) || isset($p['fragment'])) {
        throw new InvalidArgumentException('Endereço inválido.');
    }
    $scheme = strtolower($p['scheme']);
    $host = strtolower($p['host']);
    if (!in_array($scheme, ['http', 'https'], true) || !preg_match('/^[a-z0-9.-]+$/D', $host)) {
        throw new InvalidArgumentException('Origem inválida.');
    }
    $port = $p['port'] ?? ($scheme === 'https' ? 443 : 80);
    if ($port < 1 || $port > 65535) throw new InvalidArgumentException('Porta inválida.');
    $origin = $scheme . '://' . $host . (($scheme === 'https' && $port === 443) || ($scheme === 'http' && $port === 80) ? '' : ':' . $port);
    $path = $p['path'] ?? '/';
    if (!preg_match('~^/[a-zA-Z0-9_/-]+$~D', $path) || strpos($path, '//') !== false) throw new InvalidArgumentException('Rota inválida.');
    $target = $origin . $path . (array_key_exists('query', $p) ? '?' . $p['query'] : '');
    return [$origin, $path, $target, array_key_exists('query', $p)];
}

// Only paths and methods already used by the supplied Intranet. Unknown
// routes fail closed; the upstream API remains the authorization authority.
function htn_route_allowed(string $method, string $path): bool {
    $read = [
        '/acesso_desktop','/acesso_mobile','/alertas','/alertas/contratos','/alertas/notificacoes',
        '/alm_material_new/GetOneMobile','/alm_mov_itens_new','/alm_mov_new',
        '/departamento_usuario','/desp_viagem','/desp_viagem_itens','/desp_viagem_itens/sem_foto',
        '/diarizacao','/filial','/filial/regional','/fluxopagamentos','/fluxopagamentos/',
        '/htndoc','/htndoc/item','/indicadores_flash_vendas','/indicadores_vendas','/indicadores_vendas_zero',
        '/linha','/lista_promocao_bip','/nps','/nps_linhas','/pex_param','/pex_perguntas',
        '/pex_respostas','/pex_respostas_analise','/pex_respostas_item','/plano_contabil',
        '/portal_link','/produto','/produto_foto','/produto_similar','/promocao_bip','/ramal',
        '/seguro_tipo','/similoo','/similoo/filtros','/top_vendedores_filial','/top_vendedores_regiao',
        '/top_vendedores_vendedor','/usuario_foto','/PiramideVendasVendedor','/PiramideVendasVendedor/Funcionarios',
        '/gestao_acessos','/integra_user_conta_padrao_intranet','/integracao_usuarios/controle',
        '/integracao_usuarios_param','/odc','/odc/grid','/odc/departamentos','/reinicializa_script',
        '/tb_avaliacao_ua/perguntas_setor','/tb_avaliacao_ua/respostas_avaliacao','/tb_bip',
        '/tb_bip_itens','/tb_integra_user_mapa_cargo','/tb_integra_user_mapa_use_padrao',
    ];
    $post = [
        '/alertas','/alertas/lembrar','/alertas/inativar','/alertas/notificacoes',
        '/alm_mov_new','/alm_mov_itens_new','/desp_viagem','/desp_viagem_itens','/etiqueta/liquida_mail',
        '/pex_respostas','/pex_respostas_item','/htndoc/cancelar','/htndoc/finaliza','/htndoc/item','/fluxopagamentos/aprova_parcela',
        '/portal_link','/ramal','/usuario_foto','/similoo','/PiramideVendasVendedor',
        '/odc','/tb_bip','/tb_bip_itens','/tb_avaliacao_ua/respostas_avaliacao','/reinicializa_script',
    ];
    $delete = ['/alm_mov_new/delete','/alm_mov_itens_new/delete','/desp_viagem/delete','/desp_viagem_itens/delete','/portal_link','/ramal'];
    if ($method === 'GET' || $method === 'HEAD') return in_array($path, $read, true);
    if ($method === 'POST') return in_array($path, $post, true) || (bool)preg_match('~^/reinicializa_script/[0-9]+/executar$~D', $path);
    if ($method === 'DELETE') return in_array($path, $delete, true) || (bool)preg_match('~^/(?:PiramideVendasVendedor|tb_bip_itens)/[0-9]+(?:/[0-9]+){0,2}$~D', $path);
    if ($method === 'PATCH') return (bool)preg_match('~^/reinicializa_script/[0-9]+/ativo$~D', $path);
    return false;
}
