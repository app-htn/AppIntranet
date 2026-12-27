/*
 * HTN Intranet Web 27.0
 * Configuração alinhada ao APK HTN Intranet antigo.
 */
window.HTN_CONFIG = Object.freeze({
  APP_NAME: 'HTN Intranet',
  APP_VERSION: '34.5.4',
  APK_VERSION: '34.5',
  ENVIRONMENT_DEFAULT: 'production',

  // O APK antigo trabalha com ambiente de serviço. Em produção normalmente é P;
  // em homologação, H. O cliente também respeita AMBIENTE vindo no token.
  SERVICE_ENVIRONMENTS: {
    production: 'P',
    homologation: 'H'
  },

  LOGIN: {
    production: {
      primary: 'http://apps2.htn.com.br:9500',
      failover: 'http://apps.htn.com.br:9500'
    },
    homologation: {
      primary: 'http://homolog.htn.com.br:8991',
      failover: ''
    },
    path: '/auth'
  },

  // Deixe vazio para usar HTN_API encontrado em Servicos/servicos no token.
  API_BASE_OVERRIDE: '',

  // Aplicações web externas adicionais (mantido por compatibilidade com a tela inicial).
  WEB_APPS: [],

  // WebViews/dashboards encontrados no bundle Hermes do APK antigo.
  // Eles agora abrem dentro do app novo, preservando a experiência de WebView.
  LEGACY_WEBVIEWS: [
    {
      id: 'painel-usuario-1',
      title: 'HTN CARD',
      subtitle: 'Dashboard original por código do usuário',
      icon: 'bi-person-lines-fill',
      url: 'http://dashboard.htn.com.br:3000/public/question/3385e716-2ff1-4d60-88fc-f696fbcf6795?cod_usuario={userId}',
      permissionAliases: ['TFRINDCARTAO','IndCartao','DASHBOARD_M','Dashboard']
    },
    {
      id: 'painel-diario-1',
      title: 'Painel Diário',
      subtitle: 'Dashboard legado filtrado pela data atual',
      icon: 'bi-calendar2-week',
      url: 'http://dashboard.htn.com.br:3000/public/dashboard/c729519e-bde0-47c7-b0c0-191ee820caa6?data_atual={today}',
      permissionAliases: ['TFRINDODONTOADESAO','IndOdontoAdesao','NDASH','NDASH_SP']
    },
    {
      id: 'painel-diario-2',
      title: 'HTN CARD • Ativação',
      subtitle: 'Consulta original filtrada pela data atual',
      icon: 'bi-activity',
      url: 'http://dashboard.htn.com.br:3000/public/question/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c?data_atual={today}',
      permissionAliases: ['TFRINDCARTAOATIVACAO','IndCartaoAtivacao','MDASH','MDASH_SP']
    },
    {
      id: 'painel-usuario-2',
      title: 'Painel do Usuário • Indicadores',
      subtitle: 'Consulta legada por código do usuário',
      icon: 'bi-speedometer2',
      url: 'http://dashboard.htn.com.br:3000/public/question/ae318798-fb76-4d76-8233-c27434ea31c9?cod_usuario={userId}',
      permissionAliases: ['TFRTOPVENDAS','IndTopVendas','TFRTOPVENDEDORES','IndTopVendedores']
    },
    {
      id: 'dashboard-interno',
      title: 'Dashboard Interno',
      subtitle: 'Painel da rede interna HTN',
      icon: 'bi-building',
      url: 'http://10.99.10.83:3000/public/dashboard/dd97d290-59a9-4607-b288-3950f2307129',
      permissionAliases: ['Dashboard','DASHBOARD_M']
    },
    {
      id: 'dashboard-legado-1',
      title: 'Dashboard Legado',
      subtitle: 'Painel público do HTN Intranet antigo',
      icon: 'bi-window-stack',
      url: 'http://dashboard.htn.com.br:3000/public/dashboard/593f6454-76ec-44e4-810a-4a63901fff17',
      permissionAliases: ['NDASH','MDASH','Dashboard']
    },
    {
      id: 'dashboard-periodo',
      title: 'Dashboard por Período',
      subtitle: 'Painel legado com data inicial',
      icon: 'bi-graph-up-arrow',
      url: 'http://dashboard.htn.com.br:3000/public/dashboard/8c5f0cc3-5131-4c84-bd89-50de64cd97cc?dt_inicial={monthStart}',
      permissionAliases: ['TFRVENDASCOMPARATIVO','TFRVENDASXMETAS','IndVendasMeta','Comparativo de Vendas']
    }
  ],

  // Mantido para compatibilidade com partes antigas do front novo.
  METABASE: [
    'http://dashboard.htn.com.br:3000/public/question/3385e716-2ff1-4d60-88fc-f696fbcf6795?cod_usuario=',
    'http://dashboard.htn.com.br:3000/public/dashboard/c729519e-bde0-47c7-b0c0-191ee820caa6?data_atual=',
    'http://dashboard.htn.com.br:3000/public/question/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c?data_atual=',
    'http://dashboard.htn.com.br:3000/public/question/ae318798-fb76-4d76-8233-c27434ea31c9?cod_usuario=',
    'http://10.99.10.83:3000/public/dashboard/dd97d290-59a9-4607-b288-3950f2307129',
    'http://dashboard.htn.com.br:3000/public/dashboard/593f6454-76ec-44e4-810a-4a63901fff17',
    'http://dashboard.htn.com.br:3000/public/dashboard/8c5f0cc3-5131-4c84-bd89-50de64cd97cc?dt_inicial='
  ],

  STORAGE_KEYS: {
    session: 'htn_web_session_v1',
    environment: 'htn_web_environment',
    theme: 'htn_web_theme',
    filial: 'htn_web_filial',
    apiOverride: 'htn_web_api_override',
    favorites: 'htn_web_favorites',
    access: 'htn_web_access_v1',
    accessLogs: 'htn_web_access_logs_v1'
  }
});
