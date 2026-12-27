<?php
declare(strict_types=1);
ini_set('display_errors', '0');
require __DIR__ . '/api/bootstrap.php';
$config = require __DIR__ . '/api/config.php';
htn_no_cache();
try {
    htn_start_session();
    $csrf = (string)$_SESSION['htn_csrf'];
    session_write_close();
} catch (Throwable $e) {
    http_response_code(503);
    header('Content-Type: text/html; charset=utf-8');
    echo '<h1>HTN Intranet</h1><p>Não foi possível iniciar a sessão PHP. Confira a configuração de sessões do servidor.</p>';
    exit;
}
$panelOrigins = (array)$config['panel_https_origins'];
?>
<!doctype html>
<html lang="pt-BR" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#080a0e">
<meta name="htn-gateway" content="api/bridge.php">
<meta name="htn-csrf" content="<?= htmlspecialchars($csrf, ENT_QUOTES, 'UTF-8') ?>">
<meta name="htn-panels" content="<?= htmlspecialchars(json_encode($panelOrigins, JSON_UNESCAPED_SLASHES), ENT_QUOTES, 'UTF-8') ?>">
<title>HTN Intranet</title>
<link rel="icon" href="assets/img/icon-192.png">
<link rel="stylesheet" href="assets/css/bootstrap-icons.local.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/rebuild.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/modern27.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/insights.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/consulta29.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/refresh296.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/nps-bip.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/produtos308.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/notificacoes309.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/header311.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/header312.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/goals316.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/cadastros33.css?v=34.5.4">
<link rel="stylesheet" href="assets/css/desktop.css?v=34.5.4">
</head>
<body>
<div id="boot" class="boot" role="status" hidden><img src="assets/img/app-icon-original.png" alt="HTN"><strong>HTN Intranet</strong><div class="htn-boot-spinner" aria-hidden="true"></div><span class="htn-boot-text">Carregando…</span></div>
<section id="login" class="login-wrap">
  <div class="login-art"><img class="login-art-brand" src="assets/img/humanitarian-logo.png" alt="Humanitarian"><h2>Seu ambiente de trabalho, em um só lugar.</h2><div class="login-shortcuts"><span><i class="bi bi-graph-up-arrow"></i> Indicadores e vendas</span><span><i class="bi bi-people"></i> Top vendedores</span><span><i class="bi bi-clipboard-check"></i> PEX e solicitações</span><span><i class="bi bi-receipt"></i> Despesas e documentos</span></div></div>
  <main class="login-card">
    <div class="brand-login"><img src="assets/img/logo_maior.png" alt="Humanitarian"><div><strong>HTN Intranet</strong><span>Acesso corporativo</span></div></div>
    
    <form id="login-form" method="post">
      <label>Usuário<div class="input-icon"><i class="bi bi-person"></i><input name="user" id="login-user" disabled data-startup-control autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Usuário" required></div></label>
      <label>Senha<div class="input-icon"><i class="bi bi-lock"></i><input name="pass" id="login-pass" disabled data-startup-control type="password" autocomplete="current-password" placeholder="Sua senha"><button class="icon-btn" id="toggle-pass" disabled data-startup-control type="button" aria-label="Mostrar senha"><i class="bi bi-eye"></i></button></div></label>
      <label class="check"><input type="checkbox" name="remember" disabled data-startup-control checked> Manter sessão neste dispositivo</label>
      <button class="btn primary full" type="submit" disabled data-startup-control><i class="bi bi-box-arrow-in-right"></i> Entrar</button>
    </form>
    <div id="login-error" role="status" aria-live="polite"><p>Inicializando o acesso…</p><a href="index.php?v=34.5.4">Recarregar a página</a></div>
    <small class="version">Ambiente P</small>
  </main>
</section>
<div id="app" hidden>
  <aside id="drawer" class="drawer"><div class="drawer-brand"><img class="drawer-logo" src="assets/img/humanitarian-logo.png" alt="Humanitarian"><img class="drawer-mark" src="assets/img/humanitarian-mark.png" alt="Humanitarian"><div></div><button class="icon-btn" id="drawer-close" aria-label="Fechar menu"><i class="bi bi-x-lg"></i></button></div>
    <div class="userbox"><div class="avatar" id="initials">HTN</div><div><strong id="drawer-name"></strong><small id="drawer-detail"></small></div><span id="drawer-status" class="connection-dot" title="Status da conexão"></span></div>
    <div class="search"><i class="bi bi-search"></i><input id="menu-search" placeholder="Buscar módulo" aria-label="Buscar módulo"></div>
    <nav id="nav" aria-label="Módulos da Intranet"></nav>
    <div class="drawer-bottom"><button data-route="settings" class="nav-btn"><i class="bi bi-gear"></i><span>Configurações</span></button><button id="logout" class="nav-btn danger-text" title="Sair"><i class="bi bi-box-arrow-right"></i><span>Sair</span></button></div>
  </aside>
  <div id="scrim" hidden></div>
  <main class="main">
    <header class="topbar portal-header"><button id="desktop-menu-toggle" class="icon-btn desktop-menu-toggle" type="button" aria-controls="drawer" aria-expanded="true" aria-label="Recolher menu" title="Recolher menu"><i class="bi bi-layout-sidebar"></i></button><button id="drawer-open" aria-label="Abrir menu" class="icon-btn"><i class="bi bi-list"></i></button><div class="top-title"><small>HTN INTRANET</small><strong id="page-title">Início</strong></div><div class="portal-actions"><button id="notice-btn" aria-label="Avisos" class="icon-btn notice-btn"><i class="bi bi-bell"></i><span id="notice-count" hidden></span></button><button id="header-ramais" type="button" class="icon-btn" aria-label="Ramais" title="Ramais"><i class="bi bi-telephone"></i></button><button id="header-links" type="button" class="icon-btn" aria-label="Links úteis" title="Links úteis"><i class="bi bi-link-45deg"></i></button><button id="header-weather" type="button" class="icon-btn" aria-label="Previsão do tempo" title="Previsão do tempo"><i class="bi bi-cloud-sun"></i></button></div><button id="profile-open" class="profile-chip profile-chip-new" aria-label="Perfil"><span class="avatar header-avatar" id="header-avatar">HTN</span><span id="profile-label">Perfil</span></button></header>
    <div class="content" id="content"></div>
    <nav class="bottom"><button data-route="home"><i class="bi bi-house-door"></i><span>Início</span></button><button data-route="product" id="bottom-product"><i class="bi bi-upc-scan"></i><span>Consulta<br>produtos</span></button><button data-route="diary" id="bottom-diary"><i class="bi bi-calendar-check"></i><span>Diarização</span></button><button data-route="sales" id="bottom-sales"><i class="bi bi-graph-up-arrow"></i><span>Vendas</span></button><button data-route="settings"><i class="bi bi-gear"></i><span>Ajustes</span></button></nav>
  </main>
</div>
<div id="toast" role="status"></div>
<div id="modal" hidden class="modal"><div class="modal-card"><header><strong id="modal-title"></strong><button class="icon-btn" id="modal-close" aria-label="Fechar"><i class="bi bi-x-lg"></i></button></header><div id="modal-body"></div></div></div>
<!-- Do not let Cloudflare Rocket Loader reorder critical startup scripts. -->
<script data-cfasync="false" src="assets/js/startup-34.5.4.js"></script>
<script data-cfasync="false" src="assets/js/htn-desktop-34.5.4.bundle.js"></script>
</body>
</html>
