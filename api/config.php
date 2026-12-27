<?php
/* Configure apenas origens corporativas autorizadas. Não use curingas.
 * O navegador deve acessar a página por HTTPS. A conexão legada entre este
 * servidor e a HTN exige uma rede corporativa protegida/autorizada.
 */
return [
    'enabled' => true,
    // Cloudflared local e proxies Cloudflare oficiais.
    // Fonte: https://www.cloudflare.com/ips/ (revise quando necessário).
    'trusted_proxy_cidrs' => [
        '127.0.0.0/8', '::1/128',
        '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
        '104.16.0.0/13', '104.24.0.0/14', '108.162.192.0/18',
        '131.0.72.0/22', '141.101.64.0/18', '162.158.0.0/15',
        '172.64.0.0/13', '173.245.48.0/20', '188.114.96.0/20',
        '190.93.240.0/20', '197.234.240.0/22', '198.41.128.0/17',
        '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32',
        '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
    ],
    // true SOMENTE se a origem for inacessível diretamente da internet e
    // receber conexões externas exclusivamente de um túnel/proxy confiável.
    // Útil se o Hestia reescrever REMOTE_ADDR para o IP do visitante.
    'proxy_only_ingress' => true,

    'login_origins' => [
        'http://apps2.htn.com.br:9500',
        'http://apps.htn.com.br:9500',
    ],
    'api_origins' => [
        'http://apps.htn.com.br:9000',
        'http://apps2.htn.com.br:9502',
        'http://apps.htn.com.br:9004',
        'http://apps2.htn.com.br:9004',
        'http://apps.htn.com.br:9500',
        'http://apps2.htn.com.br:9500',
    ],
    // Se a TI disponibilizar uma origem HTTPS para um painel legado, informe
    // a origem exata de origem e de destino. Não é um proxy de páginas HTML.
    'panel_https_origins' => [
        // 'http://dashboard.htn.com.br:3000' => 'https://painel-encaminhado.exemplo',
    ],
    'max_request_bytes' => 24 * 1024 * 1024,
    'max_response_bytes' => 40 * 1024 * 1024,
    'connection_timeout' => 7,
    'request_timeout' => 55,
    'auth_attempt_limit' => 8,
    'auth_window_seconds' => 60,
];
