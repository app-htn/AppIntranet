/* API contracts recovered from the original HTN 29.0 Hermes bundle.
 * Query values are encoded exactly once; SQL-shaped filters are fixed templates,
 * never arbitrary text passed to the server as a raw expression. */
((g)=>{
'use strict';
const enc=v=>encodeURIComponent(String(v??'')).replace(/'/g,'%27');
const val=(v,label='Campo')=>{v=String(v??'').trim();if(!v)throw Error(label+' obrigatório.');return v;};
const num=(v,label='Código')=>{v=val(v,label);if(!/^\d+$/.test(v))throw Error(label+' deve conter apenas números.');return v;};
const safe=(v,label='Filtro')=>{v=val(v,label);if(/[\u0000-\u001f'";&<>]/.test(v))throw Error(label+' contém caracteres inválidos.');return v;};
const optional=v=>String(v??'').trim();
const iso=v=>{v=val(v,'Data');if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v)))throw Error('Data inválida.');return v;};
const br=v=>iso(v).split('-').reverse().join('/');
const today=()=>{const d=new Date();try{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const part=k=>parts.find(p=>p.type===k)?.value;if(part('year')&&part('month')&&part('day'))return part('year')+'-'+part('month').padStart(2,'0')+'-'+part('day').padStart(2,'0');}catch{}return new Date(d.getTime()-3*3600000).toISOString().slice(0,10);};
const now=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
const range=(a,b)=>{a=iso(a);b=iso(b);if(a>b)throw Error('A data inicial deve ser anterior ou igual à final.');return [a,b];};
const branch=v=>num(v,'Filial');
const uid=v=>num(v,'Usuário');
const page=v=>num(v??0,'Página');
const q=(root,pairs)=>root+'?'+pairs.map(([k,v])=>v===undefined?encodeURI(k).replace(/#/g,'%23'):enc(k)+'='+enc(v)).join('&');
const raw=(s)=>enc(s);
const filialList=u=>q('/filial/regional',[['cod_usuario',uid(u)]]);
const regionalList=(r,f,u)=>q('/filial/regional',[['regional_cod',num(r,'Regional')],['filial_cod',branch(f)],['cod_usuario',uid(u)]]);
const parseBarcode=b=>{b=val(b,'Código de barras');if(!/^\d{7,14}$/.test(b))throw Error('Informe um código numérico HTN entre 7 e 14 dígitos.');return {marca:b.slice(0,4),produto:b.slice(4,b.length===9?8:7)};};
const product=(f,m,p)=>q('/produto',[['marca_cod',num(m,'Marca')],['produto_cod',num(p,'Produto')],['filial_cod',branch(f)]]);
// Consulta original 27.0: parâmetros de produto opcionais, filial da própria sessão para compatibilidade.
const catalogLegacy=(f,m='',p='')=>q('/produto',[['filial_cod',branch(f)],['marca_cod',optional(m)?num(m,'Marca'):''],...(optional(p)?[['produto_cod',num(p,'Produto')]]:[])]);
// Pesquisa do cadastro geral por marca/produto, sem restringir por filial.
const catalogGlobal=(m='',p='')=>q('/produto',[['marca_cod',optional(m)?num(m,'Marca'):''],['produto_cod',optional(p)?num(p,'Produto'):'']]);
const similar=(f,o={})=>{const filters=[['e.filial_cod',branch(f)]];for(const [k,v] of [['e.estoque_num::text',o.numero],['p.linha_cod',o.linha],['p.modelo_cod',o.modelo],['p.tipo_cod',o.tipo]])if(optional(v))filters.push([k,num(v,'Código / numeração')]);if(optional(o.cor))filters.push(['produto_cor',safe(o.cor,'Cor')]);if(filters.length===1)throw Error('Informe uma numeração ou outro filtro de produto.');return q('/produto_similar',filters).replace('e.estoque_num%3A%3Atext','e.estoque_num::text');};
const similoo=f=>q('/similoo',[['filial_cod',branch(f)]]);
const flash=(f,regional='99')=>{if(!['99','1','2','3'].includes(String(regional)))throw Error('Regional inválida.');return q('/indicadores_flash_vendas',[['filial_cod',branch(f)],['regional',regional]]);};
const topSeller=(group,f,u)=>{if(!['filial','regiao','vendedor'].includes(group))throw Error('Tipo de ranking inválido.');return q('/top_vendedores_'+group,[['filial',branch(f)],['cod_usuario',uid(u)]]);};
// Fluxo oficial de avisos do Intranet Web.
const noticePersonal=u=>q('/alertas',[['ta.usuario_codigo',uid(u)],['ta.alerta_tipo',"'S'"]]);
const noticeFeed=u=>q('/alertas/notificacoes',[['user_id',uid(u)]]);
const noticeContracts=u=>q('/alertas/contratos',[['user_id',uid(u)]]);
const noticeRead=id=>q('/alertas',[['alerta_id',num(id,'Alerta')]]);
const noticeRemember=(id,when)=>{if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(when))throw Error('Data de lembrete inválida.');return q('/alertas/lembrar',[['alerta_id',num(id,'Alerta')],['lembrar',when]]);};
const noticeHide=id=>q('/alertas/inativar',[['alerta_id',num(id,'Alerta')]]);
const productLines=()=>q('/linha',[['linha_email_pedido is not null',undefined]]);
// Mirrors both read-only indicator requests in the original 29.0 client.
// Keep the exact line value from the server (including spaces), validate all
// interpolated values, and never accept a user-supplied SQL predicate.
const indicators=(f,a,b,line,zero=false,cluster='',generation=today())=>{
 range(a,b);const lin=String(line??'');
 if(!lin.trim()||/[\u0000-\u001f'";&<>?#%]/.test(lin))throw Error('Linha inválida.');
 const date=br(generation),start=br(a),end=br(b);
 const route=zero?'/indicadores_vendas_zero':'/indicadores_vendas';
 const prefix=zero?'e.filial_cod='+branch(f)+'&e.qtd_vendas=0&':cluster?'':'t.filial_cod='+branch(f)+'&';
 const filter="e.ultima_entrada between '"+start+"' and '"+end+"'&pr.linha_descr='"+lin+"'&e.data_geracao='"+date+"'";
 if(cluster&&!zero&&!['KIDS+MULTIMARCA','ESPORTE','MULTIMARCA'].includes(cluster))throw Error('Selecione um cluster válido.');
 const tail=cluster&&!zero?'&pi.itens_legenda='+cluster:'';
 return route+'?'+encodeURI(prefix+filter+tail).replace(/'/g,'%27').replace(/\+/g,'%2B');
};

const diary=(f,a,b)=>{range(a,b);return q('/diarizacao',[['filial',branch(f)],['datai',br(a)],['dataf',br(b)]]);};
const nps=(f,a,b)=>{range(a,b);return q('/nps',[...(optional(f)?[['filial_cod',branch(f)]]:[]),['data_i',br(a)],['data_f',br(b)]]);};
// O resumo recebe datas brasileiras. A tela de respostas da v29 recebe o período em ISO.
const positivePage=p=>{const i=Number(page(p));if(!Number.isSafeInteger(i)||i<1)throw Error('Página inválida.');return i;};
const npsRows=(f,a,b,c='P',p=1)=>{
 range(a,b);
 if(!['P','N','D'].includes(c))throw Error('Classificação inválida.');
 return q('/nps_linhas',[['pagina',positivePage(p)],['data_envio_i',iso(a)+'T00:00:00.000Z'],['data_envio_f',iso(b)+'T23:59:59.999Z'],['filial_cod',branch(f)],['classificacao',c]]);
};
const pexAnalysis=(a,b,region='')=>{range(a,b);let p=[["r.resposta_data::date between '"+br(a)+"'::date and '"+br(b)+"'::date",undefined],['agrupa','true'],['pagina','0']];if(optional(region)){const r=safe(region,'Regional');p.push(["regiao like '"+r+"' or resposta_loja::text like '"+r+"'",undefined]);}return q('/pex_respostas_analise',p);};
const materials=(f,query='',p=0)=>{const s=optional(query);return q('/alm_material_new/GetOneMobile',[['filial_cod',branch(f)],['pagina',page(p)],...(!s?[]:/^\d+$/.test(s)?[['id',s]]:[['descricao',safe(s,'Descrição').toLocaleUpperCase('pt-BR')]])]);};
const movements=(f,u,history=false,query='',p=0)=>q('/alm_mov_new',[['user_cod',uid(u)],['filial_cod',branch(f)],['status',history?'C,F':'D,A,E,T,O'],['texto_filtro',optional(query).toLocaleUpperCase('pt-BR')],['pagina',page(p)]]);
const movementItems=(id,p=0)=>q('/alm_mov_itens_new',[['movimento_id',num(id,'Movimentação')],['pagina',page(p)]]);
const movementPayload=(f,u,id=0,status='D',data=now())=>({movimento_id:Number(num(id,'Movimentação')),filial_cod:Number(branch(f)),user_solicitante:Number(uid(u)),status,data_solicitacao:val(data,'Data da solicitação')});
const movementItem=(id,material,qty,count)=>{const qt=Number(num(qty,'Quantidade')),ct=Number(num(count,'Contagem'));if(qt<1)throw Error('Quantidade deve ser maior que zero.');return {movimento_id:Number(num(id,'Movimentação')),material_id:Number(num(material.material_id,'Material')),quantidade_solicitada:qt,valor_item:material.valor,quantidade_enviada:0,quantidade_recebida:0,material_nome:val(material.material_nome,'Material'),material_contagem:ct};};
const expenses=u=>q('/desp_viagem', [["usu_solicitante="+uid(u)+" and status IN ('1', '5')",undefined]]);
const expenseNew=(u,f)=>({usu_solicitante:Number(uid(u)),status:'1',data_solicitacao:now(),usu_unidade:Number(branch(f)),local_retirada:Number(branch(f))});
const expenseItems=id=>q('/desp_viagem_itens/sem_foto',[['id',num(id,'Despesa')]]);
const expenseDelete=id=>q('/desp_viagem/delete',[['id',num(id,'Despesa')]]);
const expenseItemDelete=(id,seq)=>q('/desp_viagem_itens/delete',[['id',num(id,'Despesa')],['seq',num(seq,'Item')]]);
const expenseSave=(row,u,f,obs,dep,send=false)=>({id:Number(num(row.id,'Despesa')),data_solicitacao:val(row.data_solicitacao,'Data'),usu_solicitante:Number(uid(u)),status:send?'6':'1',local_retirada:row.local_retirada??Number(branch(f)),usu_unidade:row.usu_unidade??Number(branch(f)),obs:optional(obs),usu_departamento:val(dep,'Departamento')});
const expenseItem=(id,plan,valor,desc,data,anexo='',seq=0)=>{let v=Number(String(valor).replace(',','.'));if(!Number.isFinite(v)||v<=0)throw Error('Valor inválido.');return {id:Number(num(id,'Despesa')),plano_contas:Number(num(plan,'Plano de contas')),valor:v,descricao:val(desc,'Descrição'),data:iso(data),anexo,tipo_anexo:anexo?'.JPG':'',seq:Number(num(seq,'Sequência'))};};
const finance=(u,a,b,department,id='',type='TODOS')=>{range(a,b);const dep=safe(department,'Departamento');return q('/fluxopagamentos',[['parcelas','false'],["data_vencimento::DATE>='"+iso(a)+"'",undefined],["data_vencimento::DATE<='"+iso(b)+"'",undefined],['user_id',uid(u)],['dep_nome',dep],...(optional(id)?[['id',num(id,'ID')]]:[]),...(type!=='TODOS'?[["tipo='"+safe(type,'Tipo')+"'",undefined]]:[])]);};
const financeDetails=id=>q('/fluxopagamentos',[['parcelas','true'],['id',num(id,'ID')]]);
const htnDoc=(f,d)=>q('/htndoc',[['ativo','true'],['"data"',"'"+br(d)+"'"],["status in ('D','V')",undefined],...(['98','99'].includes(branch(f))?[]:[['filial',branch(f)]])]);
const docStart=(f,id)=>q('/htndoc/cancelar',[['filial',branch(f)],['id',num(id,'Documento')]]);
const docItem=(f,id)=>q('/htndoc/item',[['filial',branch(f)],['id',num(id,'Documento')]]);
const docFinish=(u,id)=>q('/htndoc/finaliza',[['userid',uid(u)],['id',num(id,'Documento')]]);
const bipPromos=f=>q('/promocao_bip',[['filial',branch(f)]]);
const campaignCode=v=>{v=val(v,'Campanha');if(!/^[A-Za-z0-9_-]{1,32}$/.test(v))throw Error('Código de campanha inválido.');return v;};
// O código BIP identifica a operação escolhida, nunca o código de barras do item.
const bipList=(f,promo,p=1,tipo='P')=>{
 const code=campaignCode(promo),kind=String(tipo).trim().toUpperCase();
 if(!['P','B'].includes(kind))throw Error('Tipo de campanha desconhecido.');
 return q('/lista_promocao_bip',[['page',positivePage(p)],['pagesize',500],['filial_cod',branch(f)],['codigo_promocao',kind==='P'?code:9999],['codigo_bip',code],['descricao','']]);
};
const dashboard=(kind,ctx)=>{const {filial:f,user:u,data_i:a,data_f:b,data:d,regional:r,tipo:t}=ctx;let p,base,hide;const dash='http://dashboard.htn.com.br:3000/public/';
 switch(kind){
 case 'home':return dash+'dashboard/593f6454-76ec-44e4-810a-4a63901fff17';
 case 'card-approval':case 'card-activation':range(a,b);base=dash+'question/'+(kind==='card-approval'?'3385e716-2ff1-4d60-88fc-f696fbcf6795':'ae318798-fb76-4d76-8233-c27434ea31c9');p=[['cod_usuario',uid(u)],['p_datai',br(a)],['p_dataf',br(b)],['filial_cod',branch(f)]];hide='p_datai,cod_usuario,p_dataf,filial_cod';break;
 case 'card':range(a,b);base=dash+'dashboard/8c5f0cc3-5131-4c84-bd89-50de64cd97cc';p=[['dt_inicial',br(a)],['dt_final',br(b)],['filial',branch(f)],['codusuario',uid(u)]];hide='dt_inicial,dt_final,filial,codusuario';break;
 case 'odonto':range(a,b);base='http://10.99.10.83:3000/public/dashboard/dd97d290-59a9-4607-b288-3950f2307129';p=[['data_inicial',br(a)],['data_final',br(b)],['codusuario',uid(u)],['filial',branch(f)],['tipoid',t==='TODOS'?'%':safe(t,'Produto')]];hide='data_inicial,data_final,codusuario,filial,tipoid&titled=false';break;
 case 'hour':base=dash+'dashboard/c729519e-bde0-47c7-b0c0-191ee820caa6';p=[['data_atual',iso(d)],['filial_regional',r==='TODOS'?'%':branch(r||f)],['cod_usuario',uid(u)]];hide='data_atual,filial_regional,cod_usuario';break;
 case 'hour-analytic':base=dash+'question/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c';p=[['data_atual',iso(d)],['filial_cod',branch(f)],['cod_usuario',uid(u)]];hide='data_atual,filial_cod,cod_usuario&titled=false';break;
 default:throw Error('Painel não reconhecido.');}
 return q(base,p)+'#hide_parameters='+hide;
};
const obj={enc,val,num,safe,iso,br,range,today,now,q,branch,uid,parseBarcode,filialList,regionalList,product,catalogLegacy,catalogGlobal,similar,similoo,flash,topSeller,noticePersonal,noticeFeed,noticeContracts,noticeRead,noticeRemember,noticeHide,productLines,indicators,diary,nps,npsRows,pexAnalysis,materials,movements,movementItems,movementPayload,movementItem,expenses,expenseNew,expenseItems,expenseDelete,expenseItemDelete,expenseSave,expenseItem,finance,financeDetails,htnDoc,docStart,docItem,docFinish,bipPromos,bipList,dashboard};
g.HTNContracts=Object.freeze(obj);if(typeof module!=='undefined')module.exports=obj;
})(typeof window!=='undefined'?window:globalThis);
