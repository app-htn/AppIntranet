/* HTN Intranet 34.3 — native catalog and authorized portal entry points.
 * No authentication data, permission overrides or privileged administrative writes here.
 */
(function(g){
'use strict';
const specs=[
 {id:'cad-odc',title:'Ordens de coleta (ODC)',group:'Cadastros e operações',icon:'bi-truck',slugs:['odc','odc_facil'],aliases:['odc','odcfacil','ordemdecoleta','ordensdecoletaodc','ordemcoleta','tfrordemdecoleta','tfrodc','tfrodcfacil'],description:'Acompanhe solicitações, aprovações e coletas.',tabs:[{title:'Solicitações',path:'/odc/grid',branch:'odc_origem',odcDirection:true,fields:[['odc_id','ODC'],['status_desc','Situação'],['odc_origem','Origem'],['odc_destino','Destino'],['odc_volume','Volumes'],['odc_data_solicitacao','Solicitação'],['departamento','Departamento'],['odc_data_prev_coleta','Previsão de coleta']],page:0}]},
 {id:'cad-etiquetas',title:'Etiquetas',group:'Cadastros e operações',icon:'bi-upc',slugs:['etiqueta','etiquetas'],aliases:['etiqueta','etiquetas','emissaoetiquetas','emissaodeetiquetas','geradordeetiquetas','impressaoetiquetas','impressaodeetiquetas','tfretiqueta','tfretiquetas'],description:'Prepare etiquetas de produtos ou vendedores.',kind:'labels'},
 {id:'cad-bip',title:'BIP — Campanhas',group:'Cadastros e operações',icon:'bi-tags',slugs:['bip'],aliases:['bip','cadastrobip','cadastrodebip','campanhasbip','campanhasdobip','bipcampanhas','tfrcadastrobip'],description:'Acompanhe os cadastros de campanhas do BIP.',tabs:[{title:'Campanhas',path:'/tb_bip',branch:'bip_filial_cod',fields:[['bip_descricao','Campanha'],['bip_id','Código'],['bip_filial_cod','Filial'],['bip_vigencia_inicial','Início'],['bip_vigencia_final','Fim'],['bip_ativo','Ativa']],page:0}]},
 {id:'cad-piramide',title:'Pirâmide de vendas',group:'Cadastros e operações',icon:'bi-bar-chart-steps',slugs:['piramide','piramidevendas'],aliases:['piramide','piramidevendas','piramidedevendas','tfrpiramidevendas'],description:'Consulte os vendedores do mês de referência.',tabs:[{title:'Vendedores',path:'/PiramideVendasVendedor',branch:'filial',month:'mes_referencia',fields:[['vendedor_nome','Vendedor'],['filial','Filial'],['mes_referencia','Referência']],page:-1,localPage:true}]},
 {id:'cad-avaliacao',title:'Avaliação UA',group:'Cadastros e operações',icon:'bi-clipboard-check',slugs:['avaliacoes_ua'],aliases:['avaliacoesua','avaliacaoua','avaliacaodesetoresua','tfravaliacoesua'],description:'Veja as avaliações disponíveis por setor.',kind:'survey'},
 {id:'cad-robocontas',title:'Robocontas',group:'Infraestrutura e TI',icon:'bi-robot',slugs:['robocontas'],aliases:['robocontas','tfrrobocontas'],description:'Monitoramento de rotinas do Robocontas.',kind:'robot'},
 {id:'cad-scripts',title:'Reinicialização de scripts',group:'Infraestrutura e TI',icon:'bi-terminal',slugs:['reinicializa_script'],aliases:['reinicializascript','reinicializascripts','ajustati','reinicializacaodescripts','tfrreinicializascript'],description:'Consulte a disponibilidade das rotinas da sua filial.',tabs:[{title:'Rotinas',path:'/reinicializa_script',branch:'filial_cod',page:0,fields:[['nome_script','Rotina'],['script_id','Código'],['filial_cod','Filial'],['ativo','Ativa']]}]},
 {id:'cad-acessos',title:'Gerenciamento de acessos',group:'Infraestrutura e TI',icon:'bi-shield-lock',slugs:['gerenciamento_acessos'],aliases:['gerenciamentoacessos','gerenciamentodeacessos','gerenciamentoacesso','gerenciamentodeacesso','gestaoacessos','gestaodeacessos','senhasdoscolaboradores','gerenciamentodesenhas','tfrgerenciamentoacessos'],description:'Consulte a situação dos colaboradores da sua filial.',tabs:[{title:'Colaboradores',path:'/gestao_acessos',branch:'filial_cod',page:0,fields:[['funcionario_nome','Colaborador'],['funcionario_matricula','Matrícula'],['filial_cod','Filial'],['setor','Setor'],['status_use','Situação USE'],['obs','Observação']]}]},
 {id:'cad-integracao',title:'Integração de usuários USE e Wise',group:'Infraestrutura e TI',icon:'bi-person-check',slugs:['integracao_usuarios_infra'],aliases:['integracaousuariosinfra','integracaodeusuarios','integracaousuarios','integracaousuariosuseewise','integracaodeusuariosuseewise','integracaousuariosuse','integracaousewise','tfrintegracaousuariosinfra'],description:'Consulte a integração entre Intranet, USE e Wise.',infra:true,tabs:[
 {title:'Integração USE',path:'/integracao_usuarios/controle',branch:'filial_cod',page:0,params:{limite:'50'},fields:[['funcionario_nome','Colaborador'],['matricula','Matrícula'],['filial_cod','Filial'],['status','Status'],['acao','Ação'],['tentativas','Tentativas'],['data_ultima_tentativa','Última tentativa']]},
 {title:'De-para de cargos',path:'/tb_integra_user_mapa_cargo',page:0,fields:[['descricao_cargo','Cargo'],['cod_wise','Código Wise'],['nivel_cargo_wise','Nível Wise'],['grupo_acesso_intranet','Grupo Intranet'],['usar_na_integracao','Ativo'],['regra_login_use','Regra USE']]},
 {title:'Contas padrão USE',path:'/tb_integra_user_mapa_use_padrao',branch:'filial_cod',page:0,fields:[['filial_cod','Filial'],['regra_login_use','Tipo'],['codigo_use','Código USE'],['loja_use','Loja USE'],['usar_na_integracao','Ativa']]},
 {title:'Contas padrão Intranet',path:'/integra_user_conta_padrao_intranet',branch:'filial_cod',page:0,fields:[['filial_cod','Filial'],['situacao','Situação'],['conta_ativa','Ativa'],['cargos_wise','Cargo Wise']]},
 {title:'Automação',path:'/integracao_usuarios_param',single:true,fields:[['automatico_ativo','Execução automática'],['limite_por_execucao','Limite por execução'],['permitir_inativar_conta_padrao','Liberação automática de conta'],['enviar_email_resumo','Resumo por e-mail'],['data_corte_funcionario','Último corte']]}
 ]}
];
// Keep the original five integration subpages, but make them discoverable as
// three separate native screens. A grant for the original integration module
// covers its own subpages; it never grants another department's module.
const integration=specs.find(s=>s.id==='cad-integracao');
const integrationTabs=integration.tabs;
integration.tabs=[integrationTabs[0]];
specs.push(
 {id:'cad-cargos',title:'Mapeamento de cargos',group:'Infraestrutura e TI',icon:'bi-diagram-3',slugs:['mapeamento_cargos','mapa_cargo'],aliases:['mapeamentodecargos','mapeamentocargos','mapacargo','deparacargos'],description:'Consulte o de-para de cargos entre Wise, Intranet e USE.',infra:true,parent:'cad-integracao',tabs:[integrationTabs[1]]},
 {id:'cad-contas',title:'Contas padrão e automação',group:'Infraestrutura e TI',icon:'bi-toggles',slugs:['contas_padrao','contas_padrao_automacao'],aliases:['contaspadraoeautomacao','contaspadraoautomacao','contaspadrao'],description:'Consulte as contas padrão e o estado da automação de usuários.',infra:true,parent:'cad-integracao',tabs:integrationTabs.slice(2)}
);
const groups=[{id:'cad-group-op',name:'Cadastros e operações',icon:'bi-clipboard-check'},{id:'cad-group-ti',name:'Infraestrutura e TI',icon:'bi-hdd-network'}];
function expand(matches){
 const ids=new Set(matches.map(s=>s.id));
 const output=specs.filter(s=>ids.has(s.id)||s.parent&&ids.has(s.parent));
 return output;
}
const normal=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function allowedInfra(session){
 if(!session?.token)return false;
 const u=session.user||{},p=session.payload||{};
 const grp=Number(g.HTNAccessRules?.groupCode(session)||u.accessGroup||p.grupo_acesso),
  branch=Number(g.HTNAccessRules?.fixed(session)||u.filial||p.filial||p.filial_cod);
 return [6,7].includes(grp)&&[98,99].includes(branch);
}
function rowDenied(row){const deny=v=>v===false||v===0||['0','false','n','nao','negado','inativo'].includes(normal(v));return ['telas_ativo','telas_acesso','permitido','autorizado','liberado'].some(k=>row?.[k]!=null&&deny(row[k]));}
function isRemoved(row,allowedPanel){
 const removed=new Set(['influencer','influenciador','influenciadores','tfrinfluencer','tfrinfluenciadores','relatorioinfluencer','relatoriodeinfluenciadores','influencerrelatorio','premiogestores','premiacaogestores','premiacaodegestores','premiacoesgestores','tfrpremiogestores','tfrpremiacaogestores']);
 const exact=value=>{const k=normal(value);return removed.has(k)||k.endsWith('m')&&removed.has(k.slice(0,-1));};
 if([row?.telas_nome,row?.telas_descricao,row?.telas_link].some(exact))return true;
 const link=String(row?.telas_link||'');
 try{
  let u=/^https?:\/\//i.test(link)?allowedPanel(link):new URL(link,'https://local-permission.invalid/');
  for(let i=0;i<2&&/^\/AppContainer(?:React|Intranet)\/?$/i.test(u.pathname);i++){
   const target=u.searchParams.get('target');if(!target)return false;u=/^https?:\/\//i.test(target)?allowedPanel(target):new URL(target,u.origin);
  }
  if(!/^\/AppCadastrosReact(?:\/|$)/i.test(u.pathname))return false;
  const hash=u.hash.replace(/^#/,'');const query=new URLSearchParams(hash.includes('?')?hash.split('?').slice(1).join('?'):'');
  const slug=(u.searchParams.get('tela')||query.get('tela')||u.pathname.replace(/^\/AppCadastrosReact\/?/i,'')||hash.split('?')[0]).replace(/^\/|\/$/g,'');
  return /^(?:influencer(?:\/relatorio)?|relatorio|premiogestores)$/i.test(slug)||exact(slug);
 }catch{return false;}
}
function matches(row,allowedPanel,matchGrant=(r,d)=>[r.telas_nome,r.telas_link,r.telas_descricao].map(normal).some(k=>d.aliases.some(a=>k===a||k===a+'m'))){
 const link=String(row?.telas_link??'').trim();
 if(rowDenied(row)||isRemoved(row,allowedPanel))return [];
 const matchName=(names)=>specs.filter(s=>{
  if(!s.aliases.length)return false;
  // Recognize exact screen labels and conventional TFR/TFR...M names, just
  // as the other Intranet modules do. Never infer a grant from a substring.
  const aliases=new Set([...s.aliases,normal(s.title)]);
  for(const a of [...aliases])if(a&&!a.startsWith('tfr'))aliases.add('tfr'+a);
  return names.some(name=>matchGrant({telas_nome:name},{...s,aliases:[...aliases].filter(Boolean)}));
 });
 const names=[row?.telas_nome,row?.telas_descricao].map(normal);
 // The permission name is authoritative even when a portal link has an
 // unrecognized legacy wrapper or an empty destination.
 const named=expand(matchName(names));
 if(named.length)return named;
 const isAbsolute=/^https?:\/\//i.test(link);
 const isRelative=/^\/?App(?:CadastrosReact|ContainerReact|ContainerIntranet)(?:\/|\?|#|$)/i.test(link);
 if(isAbsolute||isRelative){
   try {
     let u=isAbsolute?allowedPanel(link):new URL(link,'https://local-permission.invalid/');
     const get=(p,key)=>{for(const [k,v] of p)if(k.toLowerCase()===key.toLowerCase())return v;return '';};
     // Resolve an explicitly granted portal-wrapper target, not arbitrary hosts.
     for(let depth=0;depth<2&&/^\/AppContainer(?:React|Intranet)\/?$/i.test(u.pathname);depth++){
       const target=get(u.searchParams,'target');if(!target)return [];
       u=/^https?:\/\//i.test(target)?allowedPanel(target):new URL(target,u.origin);
       if(u.origin!=='https://local-permission.invalid'&&/^https?:\/\//i.test(u.href))u=allowedPanel(u.href);
     }
     if(!/^\/AppCadastrosReact(?:\/|$)/i.test(u.pathname))return [];
     const hash=u.hash.replace(/^#/,'');const hashQuery=hash.includes('?')?new URLSearchParams(hash.slice(hash.indexOf('?')+1)):new URLSearchParams();
     const sub=u.pathname.replace(/^\/AppCadastrosReact\/?/i,'').replace(/^\/|\/$/g,'').toLowerCase();
     const tela=String(get(u.searchParams,'tela')||get(hashQuery,'tela')||'').trim().toLowerCase();
     const slug=tela||sub||hash.split('?')[0].replace(/^\/|\/$/g,'').toLowerCase();
     if(slug){
       const exact=specs.filter(s=>s.slugs.includes(slug));
       if(exact.length)return expand(exact);
       const n=normal(slug);
       // These names are only accepted inside a granted AppCadastrosReact URL.
       if(['bipliquida','tfrbipliquida'].includes(n))return expand(specs.filter(s=>s.id==='cad-bip'));
       const mapped=matchName([n]);if(mapped.length)return expand(mapped);
       return [];
     }
     return expand(matchName(names));
   }catch{return []}
 }
 return expand(matchName([...names,normal(link)]));
}
function odcLevel(data){
 if(typeof data==='string'){try{data=JSON.parse(data)}catch{return 0;}}
 if(!data||typeof data!=='object'||Array.isArray(data)||data.Erro||data.erro||data.error||data.sucesso===false||data.success===false||data.autorizado===false||data.permitido===false)return 0;
 if(data.data&&typeof data.data==='object')return odcLevel(data.data);
 const n=Number(data.nivel);return Number.isInteger(n)&&n>0&&n<100?n:0;
}
function urlFor(tab,query,page){
 const p=new URLSearchParams(tab.params||{});
 if(!tab.single&&tab.page!==undefined)p.set('pagina',String(tab.localPage?tab.page:page));
 if(tab.branch&&query.branch)p.set(tab.odcDirection&&query.direction==='destino'?'odc_destino':tab.branch,query.branch);
 if(tab.month&&query.month)p.set(tab.month,query.month+'-01');
 if(query.status==='active'||query.status==='inactive')p.set('ativo',query.status==='active'?'true':'false');
 if(tab.path==='/reinicializa_script'&&query.scriptName)p.set('nome_script',query.scriptName);
 if(tab.path==='/gestao_acessos'||tab.path==='/integracao_usuarios/controle'){
  if(query.employeeName)p.set('funcionario_nome',query.employeeName);
  if(query.registration)p.set(tab.path==='/gestao_acessos'?'funcionario_matricula':'matricula',query.registration);
 }
 if(tab.period){ p.set('premiogestor_mes',String(Number(query.month.slice(5))));p.set('premiogestor_ano',query.month.slice(0,4));}
 return tab.path+(p.toString()?'?'+p.toString():'');
}
function decode(data,depth=0){
 if(depth>5)return [];
 if(Array.isArray(data))return data.filter(x=>x&&typeof x==='object'&&!Array.isArray(x));
 if(typeof data==='string'){try{return decode(JSON.parse(data),depth+1)}catch{throw Error('O servidor retornou um formato não reconhecido.');}}
 if(!data||typeof data!=='object')return [];
 if(data.Erro||data.erro||data.error||data.sucesso===false||data.success===false)throw Error('O servidor não confirmou a consulta.');
 for(const k of ['rows','data','dados','listHelper','Result','result','items','registros'])if(data[k]!=null)return decode(data[k],depth+1);
 return [data];
}
// Code 128 pattern table from the bundled ZXing (Apache-2.0) decoder.
const CODE128=["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
function barcode128(code){
 const str=String(code);if(!/^\d{1,9}$/.test(str))throw Error('Código numérico inválido.');
 const values=[104,...str.split('').map(c=>c.charCodeAt(0)-32)];
 let check=values[0];for(let i=1;i<values.length;i++)check+=i*values[i];
 values.push(check%103,106);let x=10,rects='';
 for(const value of values){let black=true;for(const w of CODE128[value]){const n=Number(w);if(black)rects+='<rect x="'+x+'" y="0" width="'+n+'" height="35" fill="#000"/>';x+=n;black=!black;}}
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(x+10)+' 35" role="img" aria-label="Código de barras Code 128" shape-rendering="crispEdges"><rect width="'+(x+10)+'" height="35" fill="#fff"/>'+rects+'</svg>';
}
function scriptActive(v){return v===true||v===1||['1','true','s','sim','ativo'].includes(normal(v));}
function display(v){
 if(v===null||v===undefined||v==='')return '—';
 if(typeof v==='boolean')return v?'Sim':'Não';
 if(typeof v==='object')return '—';
 const s=String(v);
 if(/^1899-12-30/.test(s))return '—';
 if(/^\d{4}-\d{2}-\d{2}/.test(s))return s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4)+(s.length>=16?' '+s.slice(11,16):'');
 return s.slice(0,500);
}
function render(ctx,spec){
 const {A,E,screen,loading,empty,alertBox,go,state,root,branch:initialBranch,authorizedOpen}=ctx;
 let scopeBranch=String(initialBranch?.()||'');
 const branch=()=>scopeBranch;
 const scopedCtx={...ctx,branch};
 const openAction=(title)=>ctx.actionModal?ctx.actionModal(title):null;
 const closeAction=()=>ctx.closeActionModal?.();
 const confirmAction=async(title,message,verb)=>ctx.confirmModal?ctx.confirmModal(title,message,verb):!!g.confirm?.(message);
 const admin=()=>!!ctx.isAdmin?.();
 const scriptAdmin=()=>admin()&&[98,99].includes(Number(g.HTNAccessRules?.fixed(A.session)||A.session?.user?.filial||A.session?.payload?.filial));
 const readOnlyAccess=!!state.grants.get(spec.id)?.readOnlyAccess;
 const accountBranch=()=>String(g.HTNAccessRules?.fixed(A.session)||A.session?.user?.filial||A.session?.payload?.filial||'');
 const resolveBranch=value=>readOnlyAccess?accountBranch():ctx.resolveBranch?String(ctx.resolveBranch(value)||''):String(initialBranch?.()||'');
 const session=A.session;
 const valid=()=>A.session===session&&!!session?.token&&state.grants.has(spec.id)&&!state.grants.get(spec.id)?.portalOnly&&(!state.grants.get(spec.id)?.localOnly||spec.kind==='labels'&&g.HTNAccessRules?.groupCode(session)==='7')&&(!spec.infra||allowedInfra(session));
 const visible=()=>valid()&&root.isConnected;
 
 const authorized=valid();
 if(!authorized){screen('Módulo indisponível','','bi-shield-lock',empty('Sua conta não possui permissão para este módulo.'));return;}
 const official=authorized&&ctx.hasOfficial?'<button type="button" data-cad-portal class="btn secondary full"><i class="bi bi-box-arrow-up-right"></i> '+(spec.id==='cad-scripts'?'Gerenciar scripts no módulo oficial':spec.id==='cad-acessos'?'Gerenciar acessos no módulo oficial':'Abrir módulo oficial')+'</button>':'';
 const heading='<div class="cad-toolbar"><button type="button" class="btn secondary cad-back" data-route="modules"><i class="bi bi-arrow-left"></i> Módulos</button>'+official+'</div>';
 const by=q=>root.querySelector(q);
 // Tabs rebuild the form after opening; preserve the same authorization guard.
 function secureControls(){
  if(valid())return;
  root.querySelectorAll('.cad-form input,.cad-form select,.cad-form textarea,.cad-form button,[data-cad-new],[data-cad-portal],#cad-load').forEach(x=>{x.disabled=true;});
 }
 function bindOfficial(){const b=by('[data-cad-portal]');if(b)b.onclick=()=>{if(valid())authorizedOpen();};secureControls();}

 if(spec.kind==='robot'){
  screen(spec.title,'','bi-robot',heading+'<div class="panel cad-message"><i class="bi bi-robot"></i><h3>Monitoramento de rotinas</h3><p>'+E(ctx.hasOfficial?'Abra o painel oficial para consultar as rotinas.':'O servidor não informou um painel web do Robocontas. Não há uma consulta de monitoramento definida no script original.')+'</p></div>');
  bindOfficial();return;
 }
 if(spec.kind==='labels'){
  const models={auto:'Autosserviço',vitrine:'Vitrine',preco:'Preço',vendedor:'Etiqueta vendedor'};
  screen(spec.title,'Gerador local de etiquetas',spec.icon,heading+'<button type="button" id="cad-label-add" class="btn primary full"><i class="bi bi-plus-circle"></i> Adicionar etiqueta</button><section class="panel"><h3>Etiquetas geradas</h3><div id="cad-labels"></div><button class="btn secondary full" type="button" id="cad-label-export" disabled><i class="bi bi-download"></i> Exportar folha de etiquetas</button><p class="note">Código de barras Code 128 gerado localmente. A impressão depende do suporte do Android.</p></section>');
  bindOfficial();const host=by('#cad-labels'),list=[],exportButton=by('#cad-label-export');
  const price=v=>v===''?'':'R$ '+Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const preview=r=>'<div class="cad-label-sheet"><strong>'+E(models[r.model])+'</strong>'+barcode128(r.code)+'<b>'+E(r.code)+'</b>'+(r.model==='preco'?'<span class="cad-price-label">'+(r.from!==''?'De '+E(price(r.from))+' · ':'')+'Por '+E(price(r.to))+'</span>':'')+'</div>';
  function draw(){
   host.innerHTML=list.length?list.map((r,i)=>'<article class="cad-label cad-label-real"><div>'+preview(r)+'<small>'+E(r.qty)+' unidade(s)</small></div><div><button type="button" class="icon-btn" aria-label="Editar etiqueta" data-label-edit="'+i+'"><i class="bi bi-pencil"></i></button><button type="button" class="icon-btn" aria-label="Excluir etiqueta" data-cad-remove="'+i+'"><i class="bi bi-trash"></i></button></div></article>').join(''):empty('Nenhuma etiqueta gerada.');
   exportButton.disabled=!list.length;
   host.querySelectorAll('[data-label-edit]').forEach(b=>b.onclick=()=>editLabel(Number(b.dataset.labelEdit)));
   host.querySelectorAll('[data-cad-remove]').forEach(b=>b.onclick=async()=>{const r=list[Number(b.dataset.cadRemove)];if(!valid()||!r)return;if(await confirmAction('Excluir etiqueta','Remover a etiqueta '+r.code+' da folha?','Excluir')&&valid()){const i=list.indexOf(r);if(i>=0)list.splice(i,1);draw();}});
  }
  function editLabel(index=-1){
   if(!valid())return;
   const old=index>=0?list[index]:null,r=old||{code:'',model:'auto',qty:'1',from:'',to:''};
   const panel=openAction(old?'Editar etiqueta':'Adicionar etiqueta');if(!panel)return;
   panel.innerHTML='<form class="cad-form"><div class="fields"><label class="field wide">Código<input name="code" inputmode="numeric" pattern="[0-9]{1,9}" maxlength="9" value="'+E(r.code)+'" required></label><label class="field wide">Modelo<select name="model">'+Object.entries(models).map(([v,t])=>'<option value="'+v+'" '+(r.model===v?'selected':'')+'>'+E(t)+'</option>').join('')+'</select></label><label class="field wide">Quantidade<input name="qty" type="number" min="1" max="100" value="'+E(r.qty)+'" required></label><label class="field" data-label-price>Preço de<input name="from" type="number" step=".01" min="0" value="'+E(r.from)+'"></label><label class="field" data-label-price>Preço por<input name="to" type="number" step=".01" min="0" value="'+E(r.to)+'"></label></div><div class="form-actions"><button type="button" class="btn secondary" data-label-cancel>Cancelar</button><button type="submit" class="btn primary">Salvar etiqueta</button></div></form>';
   const f=panel.querySelector('form'),code=f.elements.code,model=f.elements.model;
   function sync(reset=false){const text=String(code.value||'');code.setCustomValidity('');if(reset&&text){if(text.length<8)model.value='vendedor';else if(model.value==='vendedor')model.value='auto';}panel.querySelectorAll('[data-label-price]').forEach(n=>n.hidden=model.value!=='preco');f.elements.to.required=model.value==='preco';}
   code.oninput=()=>sync(true);model.onchange=()=>sync();sync();
   panel.querySelector('[data-label-cancel]').onclick=closeAction;
   f.onsubmit=e=>{e.preventDefault();if(!valid()||!panel.isConnected||!f.reportValidity())return;const d=new FormData(f),codeValue=String(d.get('code')),m=String(d.get('model')),qty=Number(d.get('qty'));if(!/^\d{1,9}$/.test(codeValue)||!models[m]||!Number.isInteger(qty)||qty<1||qty>100||((m==='vendedor')!==(codeValue.length<8))){code.setCustomValidity('Confira o código e o modelo.');f.reportValidity();return;}const from=m==='preco'?String(d.get('from')||''):'',to=m==='preco'?String(d.get('to')||''):'';if(m==='preco'&&(!to||Number(to)<0||!Number.isFinite(Number(to))))return;const entry={code:codeValue,model:m,qty,from,to};if(old){const i=list.indexOf(old);if(i<0)return;list[i]=entry;}else list.push(entry);closeAction();draw();};
  }
  by('#cad-label-add').onclick=()=>editLabel();
  exportButton.onclick=()=>{
   if(!valid()||!list.length)return;
   const total=list.reduce((n,r)=>n+Number(r.qty),0);if(total>300){ctx.notify('Exporte até 300 etiquetas por folha.');return;}
   const html='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Etiquetas HTN</title><style>body{font:14px Arial;margin:15mm}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:5mm}.label{border:1px solid #aaa;padding:5mm;text-align:center;break-inside:avoid}.label svg{width:100%;height:20mm}.label strong,.label b{display:block}</style><div class="grid">'+list.flatMap(r=>Array.from({length:r.qty},()=>'<div class="label">'+preview(r)+'</div>')).join('')+'</div></html>';
   const blob=new Blob([html],{type:'text/html;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='HTN-Etiquetas.html';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  draw();return;
 }
 if(spec.kind==='survey'){
  screen(spec.title,spec.description,spec.icon,heading+'<div class="panel"><button type="button" class="btn primary full" id="cad-load"><i class="bi bi-arrow-clockwise"></i> Consultar avaliações</button></div><div id="cad-results"></div>');
  bindOfficial();const node=by('#cad-results'),b=by('#cad-load');let seq=0;
  let questions=[];
  function buildForm(data){
    questions=[];
    const cards=data.map(r=>{
      let q=r.perguntas;if(typeof q==='string'){try{q=JSON.parse(q)}catch{q=[]}}
      if(!Array.isArray(q)||!Number.isInteger(Number(r.setorId))||Number(r.setorId)<=0)return '';
      return '<section class="panel"><h3>'+E(r.setorNome||'Setor')+'</h3>'+q.slice().sort((a,b)=>Number(a.ordem||0)-Number(b.ordem||0)).map(item=>{
        const id=Number(item.id),setor=Number(r.setorId),type=String(item.tipo),required=item.obrigatoria===true||item.obrigatoria===1||item.obrigatoria==='true';
        if(!Number.isInteger(id)||id<=0||!['JOINHA','NOTA','TEXTO'].includes(type))return '<p class="cad-question">Pergunta disponível no módulo oficial.</p>';
        const name='q'+questions.length;questions.push({id,setor,type,required,name});
        const req=required?' required':'';
        let input=type==='TEXTO'?'<textarea name="'+name+'" rows="3"'+req+' placeholder="Digite sua resposta"></textarea>':type==='NOTA'?'<select name="'+name+'"'+req+'><option value="">Selecione uma nota</option>'+Array.from({length:10},(_,i)=>'<option value="'+(i+1)+'">'+(i+1)+'</option>').join('')+'</select>':'<select name="'+name+'"'+req+'><option value="">Selecione a avaliação</option><option value="positivo">Positiva</option><option value="negativo">Negativa</option></select>';
        return '<label class="cad-question">'+E(item.enunciado||'Pergunta')+(required?' *':'')+input+'</label>';
      }).join('')+'</section>';
    }).join('');
    if(!questions.length){node.innerHTML=empty('Nenhuma avaliação disponível neste formato.');return;}
    node.innerHTML='<form id="cad-survey">'+cards+'<div class="panel cad-form"><label class="check"><input type="checkbox" required> Confirmo que revisei minhas respostas.</label><button type="submit" class="btn primary full">Enviar avaliações</button><p id="cad-survey-status" role="status"></p></div></form>';
    const form=by('#cad-survey'),send=form.querySelector('button[type=submit]'),msg=by('#cad-survey-status');
    form.onsubmit=async e=>{
      e.preventDefault();if(!valid()||state.route!==spec.id||root.classList.contains('htn-inactive')||send.disabled||!form.reportValidity())return;
      const values=new FormData(form),body=questions.filter(q=>String(values.get(q.name)||'').trim()).map(q=>({pergunta_id:q.id,departamento_id:q.setor,resposta_texto:q.type==='NOTA'?Number(values.get(q.name)):String(values.get(q.name)).trim()}));
      if(!body.length){msg.textContent='Preencha pelo menos uma resposta.';return;}
      send.disabled=true;b.disabled=true;msg.textContent='Enviando…';let confirmed=false;
      try{const res=await A.post('/tb_avaliacao_ua/respostas_avaliacao',body,{timeout:25000});if(![200,201].includes(res.status)||res.data?.Erro||res.data?.erro||res.data?.sucesso===false)throw Error('O servidor não confirmou o envio.');confirmed=true;if(visible())node.innerHTML='<div class="panel cad-message"><i class="bi bi-check-circle"></i><h3>Avaliações enviadas</h3><p>Envio confirmado pelo servidor.</p></div>';}catch(err){if(visible())msg.textContent='Não foi possível confirmar o envio. Consulte novamente antes de repetir.';}finally{b.disabled=false;if(!confirmed)send.disabled=false;}
    };
  }
  const load=async()=>{if(!valid()||b.disabled)return;const n=++seq;b.disabled=true;node.innerHTML=loading('Consultando avaliações…');try{const res=await A.get('/tb_avaliacao_ua/perguntas_setor',{timeout:20000});if(!visible()||n!==seq)return;const d=res.data;if(d?.sucesso===false){node.innerHTML=empty(String(d.mensagem||'Nenhuma avaliação pendente.'));return;}const data=decode(d);if(data.length)buildForm(data);else node.innerHTML=empty('Nenhuma avaliação pendente.');}catch(e){if(visible()&&n===seq)node.innerHTML=alertBox(e);}finally{b.disabled=false;}};
  b.onclick=load;state.refresh=load;return;
 }
 const tabs=spec.tabs||[];let ti=0,serial=0,raw=[],localOffset=0;const live=g.HTNCadastrosLive;
 screen(spec.title,spec.description,spec.icon,heading+(authorized&&live?.canCreate(spec)?'<button class="btn primary full cad-new-record" type="button" data-cad-new><i class="bi bi-plus-circle"></i> '+(spec.id==='cad-odc'?'Nova ODC':spec.id==='cad-piramide'?'Adicionar vendedor':spec.id==='cad-bip'?'Nova campanha':'Novo cadastro')+'</button>':'')+(tabs.length>1?'<div class="tabs cad-tabs">'+tabs.map((t,i)=>'<button type="button" data-cad-tab="'+i+'" class="'+(i===0?'active':'')+'">'+E(t.title)+'</button>').join('')+'</div>':'')+'<div id="cad-filter"></div><div id="cad-results" aria-live="polite"></div>');
 bindOfficial();const filter=by('#cad-filter'),result=by('#cad-results');let pager=0,requested=false,last=null;
 const newBtn=by('[data-cad-new]');if(newBtn&&live)newBtn.onclick=()=>{if(!valid())return;const f=filter.querySelector('form'),input=f?.querySelector('[name=branch]');if(input){const next=resolveBranch(input.value);if(!/^\d{1,8}$/.test(next)){ctx.notify('Informe uma filial válida.');return;}scopeBranch=next;}if(valid()){const host=openAction('Novo cadastro');if(host)live.open(scopedCtx,spec,host,null,()=>{if(visible())load(true);});}};
 function drawRows(tab,list){
  const hits=list.filter(r=>!last?.search||tab.fields.some(([k])=>normal(display(r[k])).includes(normal(last.search))));
  const shown=tab.localPage?hits.slice(localOffset,localOffset+50):hits.slice(0,200);
  const detailKind=spec.id==='cad-odc'?'odc':spec.id==='cad-bip'?'bip':'';
  const pyramidDelete=r=>{
   const date=String(r.mes_referencia||'').split('T')[0],parts=date.split('/'),ref=parts.length===3?parts[2]+'-'+parts[1].padStart(2,'0'):date.slice(0,7);
   return spec.id==='cad-piramide'&&/^\d{1,12}$/.test(String(r.id||''))&&Number(r.id)>0&&Number(r.filial)===Number(branch())&&ref===ctx.today().slice(0,7);
  };
  const scriptRow=r=>spec.id==='cad-scripts'&&/^\d{1,12}$/.test(String(r.script_id||''))&&Number(r.script_id)>0&&Number(r.filial_cod)===Number(branch());
  const canRenameScript=r=>scriptAdmin()&&scriptRow(r)&&typeof r.script==='string'&&r.script.length>0&&typeof r.maquina_destino==='string'&&r.maquina_destino.length>0&&typeof r.credencial_tipo==='string'&&r.credencial_tipo.length>0;
  const detailId=r=>detailKind==='odc'?r.odc_id:r.bip_id;
  const canDetail=r=>!!detailKind&&/^\d{1,16}$/.test(String(detailId(r)||''));
  result.innerHTML='<div class="results-bar"><strong>'+E(hits.length)+' registro(s)'+(last?.search?' nesta página':'')+'</strong><small>'+(tab.single?'Configuração':tab.localPage?'Consulta local':'Página '+(pager-(tab.page||0)+1))+'</small></div>'+
   (shown.length?'<div class="records">'+shown.map((r,index)=>'<article class="record cad-record"><div class="record-top"><strong>'+E(tab.single?tab.title:display(r[tab.fields[0][0]]))+'</strong></div><div class="record-grid">'+tab.fields.filter(([k])=>tab.single||k!==tab.fields[0][0]).filter(([k])=>r[k]!=null).map(([k,label])=>'<div class="kv"><small>'+E(label)+'</small><b>'+E(display(r[k]))+'</b></div>').join('')+'</div>'+(authorized&&live?.canEdit(spec,r,branch(),ctx.today())?'<button type="button" class="btn secondary full cad-detail-button" data-cad-edit="'+index+'"><i class="bi bi-pencil-square"></i> Editar</button>':'')+(scriptRow(r)?'<div class="form-actions">'+(scriptActive(r.ativo)?'<button type="button" class="btn primary" data-cad-run="'+index+'"><i class="bi bi-play-fill"></i> Executar</button>':'')+(canRenameScript(r)?'<button type="button" class="btn secondary" data-script-edit="'+index+'"><i class="bi bi-pencil"></i> Editar</button>':'')+(scriptAdmin()?'<button type="button" class="btn secondary" data-cad-toggle="'+index+'">'+(scriptActive(r.ativo)?'Inativar':'Ativar')+'</button>':'')+'</div><p role="status" data-cad-script-feedback="'+index+'"></p>':'')+(pyramidDelete(r)?'<button type="button" class="btn secondary full" data-pyramid-delete="'+index+'"><i class="bi bi-trash"></i> Excluir vendedor</button>':'')+(spec.id==='cad-acessos'?'<button type="button" class="btn secondary full" data-cad-access-details="'+index+'"><i class="bi bi-person-vcard"></i> Detalhes</button>':'')+(canDetail(r)?'<button type="button" class="btn secondary full cad-detail-button" data-cad-detail="'+index+'"><i class="bi bi-list-ul"></i> '+(detailKind==='bip'?'Ver produtos da campanha':'Ver detalhes da ODC')+'</button><div data-cad-detail-result="'+index+'"></div>':'')+'</article>').join('')+'</div>':empty(last?.search?'Nenhum resultado para a busca nesta página.':'Nenhum registro encontrado.'))+
   (!tab.single?'<div class="cad-pages"><button type="button" data-cad-prev class="btn secondary" '+(tab.localPage?localOffset===0:pager===tab.page?'disabled':'')+'>Anterior</button><button type="button" data-cad-next class="btn secondary" '+((tab.localPage?localOffset+50>=hits.length:raw.length===0)?'disabled':'')+'>Próxima</button></div>':'');
  result.querySelectorAll('[data-script-edit]').forEach(b=>b.onclick=()=>{
   const r=shown[Number(b.dataset.scriptEdit)];if(!valid()||!r||!canRenameScript(r))return;
   const panel=openAction('Editar rotina');if(!panel)return;
   panel.innerHTML='<form class="cad-form"><div class="fields"><label class="field wide">Nome da rotina<input name="name" value="'+E(r.nome_script||'')+'" maxlength="150" required></label><label class="field">Filial<input value="'+E(r.filial_cod)+'" readonly></label></div><p class="note">O comando, destino e credenciais permanecem inalterados. Para editar a configuração de execução, utilize o módulo oficial.</p><div class="form-actions"><button type="button" class="btn secondary" data-cad-cancel>Cancelar</button><button type="submit" class="btn primary">Salvar</button></div><p role="status"></p></form>';
   const f=panel.querySelector('form'),save=f.querySelector('button[type=submit]'),msg=f.querySelector('[role=status]');panel.querySelector('[data-cad-cancel]').onclick=closeAction;
   const original={script_id:Number(r.script_id),filial_cod:Number(r.filial_cod),maquina_destino:r.maquina_destino,credencial_tipo:r.credencial_tipo,script:r.script,ativo:scriptActive(r.ativo)};
   f.onsubmit=async e=>{e.preventDefault();if(!valid()||!panel.isConnected||!canRenameScript(r)||save.disabled||!f.reportValidity()||state.route!==spec.id)return;const name=String(new FormData(f).get('name')||'').trim();if(!name||name.length>150)return;save.disabled=true;
    try{const res=await A.post('/reinicializa_script',{...original,nome_script:name},{timeout:25000});if(!live?.confirmed(res))throw Error('Operação não confirmada.');if(valid()&&panel.isConnected){closeAction();ctx.notify('Nome da rotina atualizado.');await load(false);}}catch(e){if(panel.isConnected)msg.textContent='Não foi possível confirmar a alteração.';}finally{save.disabled=false;}
   };
  });
  result.querySelectorAll('[data-cad-run],[data-cad-toggle]').forEach(button=>button.onclick=async()=>{
   const toggle=button.dataset.cadToggle!=null,idx=Number(toggle?button.dataset.cadToggle:button.dataset.cadRun),r=shown[idx];
   const feedback=result.querySelector('[data-cad-script-feedback="'+idx+'"]');
   if(!valid()||state.route!==spec.id||button.disabled||!r||!scriptRow(r)|| (toggle?!scriptAdmin():!scriptActive(r.ativo)))return;
   const name=String(r.nome_script||'Rotina').slice(0,120),verb=toggle?(scriptActive(r.ativo)?'Inativar':'Ativar'):'Executar';
   if(!await confirmAction(verb+' rotina',verb+' "'+name+'" na filial '+branch()+'? Esta operação afeta o ambiente da loja.',verb))return;
   if(!valid()||state.route!==spec.id||!scriptRow(r)||(toggle?!scriptAdmin():!scriptActive(r.ativo)))return;
   button.disabled=true;const rowButtons=result.querySelectorAll('[data-cad-run="'+idx+'"],[data-cad-toggle="'+idx+'"]');rowButtons.forEach(b=>b.disabled=true);
   try{
    const id=String(r.script_id),res=toggle?await A.patch('/reinicializa_script/'+id+'/ativo',{ativo:!scriptActive(r.ativo)},{timeout:25000}):await A.post('/reinicializa_script/'+id+'/executar',{},{timeout:25000});
    if(!live?.confirmed(res))throw Error('O servidor não confirmou a operação.');
    if(visible()&&feedback){feedback.textContent=toggle?'Status atualizado.':'Rotina enviada para execução.';if(toggle){await load(false);}}
   }catch(e){if(visible()&&feedback)feedback.textContent='Não foi possível confirmar a operação. Confira o status antes de tentar novamente.';}
   finally{rowButtons.forEach(b=>b.disabled=false);button.disabled=false;}
  });
  result.querySelectorAll('[data-pyramid-delete]').forEach(b=>b.onclick=async()=>{
   const r=shown[Number(b.dataset.pyramidDelete)];if(!valid()||!r||!pyramidDelete(r)||b.disabled)return;
   if(!await confirmAction('Excluir vendedor','Remover "'+String(r.vendedor_nome||'vendedor').slice(0,100)+'" da Pirâmide de Vendas do mês atual?','Excluir')||!valid()||!pyramidDelete(r)||state.route!==spec.id)return;
   b.disabled=true;try{const resp=await A.delete('/PiramideVendasVendedor/'+Number(r.id),undefined,{timeout:25000});if(!live?.confirmed(resp))throw Error('Exclusão não confirmada.');if(visible()){ctx.notify('Vendedor removido.');await load(true);}}catch(e){if(visible())ctx.notify('Não foi possível confirmar a exclusão.');}finally{b.disabled=false;}
  });
  result.querySelectorAll('[data-cad-access-details]').forEach(b=>b.onclick=()=>{
   const r=shown[Number(b.dataset.cadAccessDetails)];if(!valid()||!r)return;const panel=openAction('Detalhes do acesso');if(!panel)return;
   panel.innerHTML='<div class="record-grid">'+tab.fields.filter(([k])=>r[k]!=null).map(([k,l])=>'<div class="kv"><small>'+E(l)+'</small><b>'+E(display(r[k]))+'</b></div>').join('')+'</div>'+(ctx.hasOfficial?'<button type="button" class="btn primary full" data-access-portal>Gerenciar no módulo oficial</button>':'')+'<button type="button" class="btn secondary full" data-access-close>Fechar</button>';
   panel.querySelector('[data-access-close]').onclick=closeAction;const portal=panel.querySelector('[data-access-portal]');if(portal)portal.onclick=()=>{if(valid()){closeAction();authorizedOpen();}};
  });
  result.querySelectorAll('[data-cad-edit]').forEach(button=>button.onclick=()=>{const r=shown[Number(button.dataset.cadEdit)];if(valid()&&r&&live?.canEdit(spec,r,branch(),ctx.today())){const host=openAction('Editar registro');if(host)live.open(scopedCtx,spec,host,r,()=>{if(visible())load(true);});}});
  result.querySelectorAll('[data-cad-detail]').forEach(button=>button.onclick=async()=>{
   const index=Number(button.dataset.cadDetail),r=shown[index],host=result.querySelector('[data-cad-detail-result="'+index+'"]');
   if(!valid()||!r||!canDetail(r)||button.disabled||!host)return;
   if(host.dataset.expanded==='true'){host.textContent='';host.dataset.expanded='false';return;}
   button.disabled=true;host.innerHTML=loading('Carregando detalhes…');
   const id=String(detailId(r));const path=detailKind==='odc'?'/odc?odc_id='+encodeURIComponent(id):'/tb_bip_itens?bip_id='+encodeURIComponent(id);
   try{
    const res=await A.get(path,{timeout:20000});if(!visible()||!host.isConnected)return;
    const list=decode(res.data),fields=detailKind==='odc'?[['odc_id','ODC'],['status_desc','Situação'],['odc_origem','Origem'],['odc_destino','Destino'],['odc_volume','Volumes'],['odc_data_solicitacao','Solicitação'],['odc_data_prev_coleta','Previsão'],['odc_obs','Observações']]:[['marca_cod','Marca'],['produto_cod','Produto']];
    host.innerHTML=list.length?'<div class="cad-detail-list">'+list.slice(0,100).map(item=>'<div class="cad-detail-row">'+fields.filter(([k])=>item[k]!=null).map(([k,l])=>'<div class="kv"><small>'+E(l)+'</small><b>'+E(display(item[k]))+'</b></div>').join('')+'</div>').join('')+'</div>':empty('Nenhum detalhe encontrado.');
    host.dataset.expanded='true';
    if(detailKind==='bip'&&Number(r.bip_filial_cod)===Number(branch())){
     const canManage=()=>valid()&&state.route===spec.id&&host.isConnected&&Number(r.bip_filial_cod)===Number(branch());
     const add=document.createElement('button');add.type='button';add.className='btn primary full';add.textContent='Adicionar produto';host.append(add);
     add.onclick=()=>{
      if(!canManage())return;const panel=openAction('Adicionar produto à campanha');if(!panel)return;
      panel.innerHTML='<form class="cad-form"><div class="fields"><label class="field">Marca<input name="marca" inputmode="numeric" pattern="[0-9]{1,9}" required></label><label class="field">Produto<input name="produto" inputmode="numeric" pattern="[0-9]{1,9}" required></label></div><div class="form-actions"><button type="button" class="btn secondary" data-cad-cancel>Cancelar</button><button type="submit" class="btn primary">Adicionar</button></div><p role="status"></p></form>';
      const form=panel.querySelector('form');panel.querySelector('[data-cad-cancel]').onclick=closeAction;
      form.onsubmit=async ev=>{ev.preventDefault();const b=form.querySelector('button[type=submit]'),msg=form.querySelector('p');if(!canManage()||!panel.isConnected||b.disabled||!form.reportValidity())return;const d=new FormData(form),marca=Number(d.get('marca')),produto=Number(d.get('produto'));if(!Number.isSafeInteger(marca)||!Number.isSafeInteger(produto)||marca<=0||produto<=0)return;if(list.some(x=>Number(x.marca_cod)===marca&&Number(x.produto_cod)===produto)){msg.textContent='Produto já vinculado à campanha.';return;}b.disabled=true;try{const resp=await A.post('/tb_bip_itens',{bip_id:Number(id),marca_cod:marca,produto_cod:produto},{timeout:25000});if(!live?.confirmed(resp))throw Error('Envio não confirmado.');if(canManage()&&panel.isConnected){closeAction();ctx.notify('Produto incluído.');host.dataset.expanded='false';await button.onclick();}}catch(e){if(panel.isConnected)msg.textContent='Não foi possível confirmar o cadastro do item.';}finally{b.disabled=false;}};
     };
     for(const item of list.slice(0,100)){
      const marca=Number(item.marca_cod),produto=Number(item.produto_cod);
      if(!Number.isSafeInteger(marca)||!Number.isSafeInteger(produto)||marca<=0||produto<=0)continue;
      const del=document.createElement('button');del.type='button';del.className='btn secondary full';del.textContent='Excluir '+marca+' / '+produto;host.append(del);
      del.onclick=async()=>{if(!canManage()||del.disabled)return;if(!await confirmAction('Excluir produto','Remover o produto '+marca+' / '+produto+' desta campanha?','Excluir')||!canManage())return;del.disabled=true;try{const resp=await A.delete('/tb_bip_itens/'+Number(id)+'/'+marca+'/'+produto,undefined,{timeout:25000});if(!live?.confirmed(resp))throw Error('Exclusão não confirmada.');if(canManage()){ctx.notify('Produto excluído.');host.dataset.expanded='false';await button.onclick();}}catch(e){if(canManage())ctx.notify('Não foi possível confirmar a exclusão.');}finally{del.disabled=false;}};
     }
    }
   }catch(e){if(visible()&&host.isConnected)host.innerHTML=alertBox(e);}finally{button.disabled=false;}
  });
  const prev=by('[data-cad-prev]'),next=by('[data-cad-next]');
  if(prev){prev.disabled=tab.localPage?localOffset===0:pager===tab.page;prev.onclick=()=>{if(tab.localPage){localOffset=Math.max(0,localOffset-50);drawRows(tab,raw)}else{pager--;load(false)}};}
  if(next)next.onclick=()=>{if(tab.localPage){localOffset+=50;drawRows(tab,raw)}else{pager++;load(false)}};
 }
 function setup(){
  const tab=tabs[ti];serial++;raw=[];localOffset=0;requested=false;last=null;pager=tab.page??0;
  filter.innerHTML='<form class="panel cad-form"><div class="fields">'+(tab.branch?(readOnlyAccess?'<label class="field branch-field locked">Filial<input name="branch" value="'+E(accountBranch())+'" readonly required></label>':ctx.branchField?ctx.branchField('branch'):'<label class="field">Filial<input name="branch" value="'+E(branch())+'" readonly required></label>'):'')+(spec.id==='cad-scripts'?'<label class="field">Status<select name="status" '+(!admin()?'disabled':'')+'><option value="active">Ativos</option>'+(admin()?'<option value="all">Todos</option><option value="inactive">Inativos</option>':'')+'</select></label>':'')+((spec.id==='cad-acessos'||spec.id==='cad-integracao')?'<label class="field">Matrícula<input name="registration" inputmode="numeric" pattern="[0-9]{1,12}" maxlength="12"></label><label class="field wide">Nome do colaborador<input name="employeeName" maxlength="100"></label>':'')+(spec.id==='cad-scripts'?'<label class="field wide">Nome do script<input name="scriptName" maxlength="100"></label>':'')+(tab.odcDirection?'<label class="field">Tipo de ordem<select name="direction"><option value="origem">Enviadas pela filial</option><option value="destino">Destinadas à filial</option></select></label>':'')+((tab.period||tab.month)?'<label class="field">Mês de referência<input name="month" type="month" value="'+E(ctx.today().slice(0,7))+'" required></label>':'')+(!tab.single?'<label class="field wide">Buscar nos resultados<input name="search" type="search" placeholder="Nome, código ou situação"></label>':'')+'</div><button class="btn primary full" type="submit"><i class="bi bi-search"></i> Consultar</button></form>';
  result.innerHTML=empty(authorized?'Selecione Consultar para carregar os dados da sua conta.':'A consulta fica disponível quando sua conta recebe acesso a este módulo.');
  secureControls();
  const f=filter.querySelector('form');f.onsubmit=e=>{e.preventDefault();load(true);};
  state.refresh=()=>load(true);
 }
 async function load(reset){
  if(!valid())return;
  const tab=tabs[ti],f=filter.querySelector('form'),b=f.querySelector('button[type=submit]');
  if(!f.reportValidity()||b.disabled)return;
  if(reset){const data=new FormData(f);const chosen=tab.branch?resolveBranch(data.get('branch')):'';if(tab.branch)scopeBranch=chosen;last={branch:chosen,registration:String(data.get('registration')||'').trim(),employeeName:String(data.get('employeeName')||'').trim().slice(0,100),scriptName:String(data.get('scriptName')||'').trim().slice(0,100),status:spec.id==='cad-scripts'?(admin()?String(data.get('status')||'active'):'active'):'',month:String(data.get('month')||''),search:String(data.get('search')||''),direction:String(data.get('direction')||'origem')};if(tab.branch&&!/^\d{1,8}$/.test(last.branch)){result.innerHTML=empty('Sua filial não foi identificada na sessão.');return;}if(last.registration&&!/^\d{1,12}$/.test(last.registration))return;if((tab.month||tab.period)&&!/^\d{4}-\d{2}$/.test(last.month))return;pager=tab.page??0;localOffset=0;}
  if(!last)return;
  const n=++serial;b.disabled=true;result.innerHTML=loading('Consultando '+tab.title.toLowerCase()+'…');
  try{
   const res=await A.get(urlFor(tab,last,pager),{service:tab.service||'HTN_API',timeout:25000});
   if(!visible()||n!==serial)return;
   raw=decode(res.data);
   if(spec.id==='cad-scripts'){
    raw=raw.filter(r=>Number(r.filial_cod)===Number(last.branch));
    if(last.status==='active'||last.status==='inactive')raw=raw.filter(r=>scriptActive(r.ativo)===(last.status==='active'));
   }
   if(['cad-acessos','cad-integracao','cad-contas'].includes(spec.id)&&tab.branch)raw=raw.filter(r=>(!readOnlyAccess&&r[tab.branch]==null)||Number(r[tab.branch])===Number(last.branch));if(tab.odcDirection)raw=raw.filter(r=>Number(r[last.direction==='destino'?'odc_destino':'odc_origem'])===Number(last.branch));if(spec.id==='cad-bip')raw=raw.filter(r=>Number(r.bip_filial_cod)===Number(last.branch));requested=true;drawRows(tab,raw);
  }catch(e){if(visible()&&n===serial)result.innerHTML=alertBox(e);}finally{b.disabled=false;}
 }
 root.querySelectorAll('[data-cad-tab]').forEach(b=>b.onclick=()=>{ti=Number(b.dataset.cadTab);root.querySelectorAll('[data-cad-tab]').forEach(t=>t.classList.toggle('active',t===b));setup();});
 setup();
}
g.HTNCadastros={specs,groups,matches,isRemoved,allowedInfra,rowDenied,odcLevel,barcode128,render,urlFor,decode,display};
if(typeof module!=='undefined')module.exports=g.HTNCadastros;
})(typeof window!=='undefined'?window:globalThis);
