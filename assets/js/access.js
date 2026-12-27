/* UI authorization based on the authenticated session and /acesso_mobile.
   The API remains responsible for authorizing every operation. */
(function(g){
'use strict';
const groups=['accessGroup','grupo_acesso','grupoAcesso','grupoacesso','access_group','cod_grupo_acesso','grupo_acesso_cod'];
const roles=['role','perfil','nivel','tipo_usuario','tipoUsuario','usu_perfil','usuario_perfil','access_level'];
const flags=['is_admin','admin','administrador','isAdmin'];
const normalized=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[^a-z0-9]+/g,' ');
const group7=v=>{if(v&&typeof v==='object')return ['id','codigo','cod','grupo_acesso','value'].some(k=>group7(v[k]));return /^(?:grupo\s+)?0*7(?:\s*[-:–—]\s*[^0-9]+)?$/i.test(String(v??'').trim());};
const trueFlag=v=>v===true||v===1||['true','1','sim','s'].includes(normalized(v));
function isAdmin(session,permissionRows=[]){
 if(!session?.token)return false;
 const sources=[session.user,session.payload,...(Array.isArray(permissionRows)?permissionRows:[])].filter(x=>x&&typeof x==='object');
 return sources.some(s=>groups.some(k=>group7(s[k]))||roles.some(k=>['adm','admin','administrador','administrator','superuser','super admin','master','acesso total'].includes(normalized(s[k])))||flags.some(k=>trueFlag(s[k])));
}
function code(v){const s=String(v??'').trim();return /^\d{1,8}$/.test(s)?String(Number(s)):'';}
// Group identifier from the authenticated account (not the requested module,
// another user's ID, or a locally selected role).
const GROUP_LABELS=Object.freeze({'7':'Administrador','237':'Gestores','193':'Administrativo','195':'Estoque'});
function groupValue(value,depth=0){
 if(value==null||depth>2)return '';
 if(typeof value==='object'&&!Array.isArray(value)){
  for(const k of ['id','codigo','cod','grupo_acesso','value']){const v=groupValue(value[k],depth+1);if(v)return v;}return '';
 }
 const m=String(value).trim().match(/^(?:grupo\s+)?(\d{1,8})(?:\s*[-:–—]\s*[^0-9].*)?$/i);
 return m&&Number(m[1])>0?String(Number(m[1])):'';
}
function groupCode(session){
 if(!session?.token)return '';
 const p=session.payload||{},u=session.user||{};
 // The login-derived payload takes precedence over the display model.
 for(const src of [p,p.usuario,p.user,u]){
  if(!src||typeof src!=='object')continue;
  for(const k of groups){const v=groupValue(src[k]);if(v)return v;}
 }
 return '';
}
function groupLabel(session){const id=groupCode(session);return id?(GROUP_LABELS[id]?GROUP_LABELS[id]+' · '+id:id):'—';}
function groupCatalogEligible(session){return Object.prototype.hasOwnProperty.call(GROUP_LABELS,groupCode(session));}
function fixed(session){const {user={},payload={}}=session||{};return [user.filial,payload.filial,payload.filial_cod,payload.codFilial,payload.cod_filial,payload.userFilial,payload.usuario_filial,payload.usu_filial].map(code).find(Boolean)||'';}
function active(session,permissionRows,saved=''){return isAdmin(session,permissionRows)?code(saved)||fixed(session):fixed(session);}
function resolveBranch(session,permissionRows,value){return isAdmin(session,permissionRows)?code(value):fixed(session);}
function key(session){const id=String(session?.user?.id??session?.payload?.userId??'');return 'htn.admin.filial.v1:'+String(session?.environment||'production')+':'+id;}
const api={isAdmin,fixed,active,resolveBranch,code,key,groupCode,groupLabel,groupCatalogEligible};g.HTNAccessRules=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
