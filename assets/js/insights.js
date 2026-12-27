/* HTN 29.4: typed display models. The original 29.0 uses value wrappers
   such as total_vendas.valor, valor_meta.valor, percentual.valor and
   percent_atingiu.percentual. Never manufacture missing financial values. */
(function(g){
'use strict';
const missing=v=>v===undefined||v===null||v==='';
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function scalar(v,depth=0){if(depth>4||missing(v))return null;if(typeof v!=='object')return v;if(Array.isArray(v))return null;for(const k of ['valor','value','texto','text','descricao','nome','label']){const x=scalar(v[k],depth+1);if(!missing(x))return x;}return null;}
function pick(row,...keys){for(const k of keys.flat()){const v=row?.[k];if(!missing(v))return v;}return null;}
function text(v){const s=scalar(v);return s===null?'':typeof s==='boolean'?(s?'Sim':'Não'):String(s).trim();}
function num(v){v=scalar(v);if(missing(v)||typeof v==='boolean')return null;if(typeof v==='number')return Number.isFinite(v)?v:null;const currency=/^\s*R\$/i.test(String(v));let s=String(v).trim().replace(/[\s\u00a0]/g,'').replace(/^R\$/i,'').replace(/%$/,'');if(!s||!/^[-+]?\d[\d.,]*$/.test(s))return null;if(s.includes(',')&&s.includes('.')){if(s.lastIndexOf(',')>s.lastIndexOf('.'))s=s.replace(/\./g,'').replace(',','.');else s=s.replace(/,/g,'');}else if(s.includes(',')){if((s.match(/,/g)||[]).length>1)return null;s=s.replace(',','.');}else if((s.match(/\./g)||[]).length>1||(currency&&/^[-+]?\d{1,3}(\.\d{3})+$/.test(s))){if(!/^[-+]?\d{1,3}(\.\d{3})+$/.test(s))return null;s=s.replace(/\./g,'');}const n=Number(s);return Number.isFinite(n)?n:null;}
function pct(v){if(v&&typeof v==='object'&&!Array.isArray(v)){const explicit=pick(v,'percentual','percent','perc','porcentagem');if(!missing(explicit))return num(explicit);}return num(v);}
const pt=(v,d=2)=>v===null||v===undefined?'—':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:d}).format(v);
const brl=v=>v===null||v===undefined?'—':new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v);
const ptext=v=>v===null||v===undefined?'—':pt(v,1)+'%';
function dateBr(v){v=text(v);if(!v)return '';const m=v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/);if(m)return m[3]+'/'+m[2]+'/'+m[1]+(m[4]&&m[4]!=='00:00'?' às '+m[4]:'');return v;}
function bool(v){v=scalar(v);if(typeof v==='boolean')return v;if(typeof v==='number'&&(v===0||v===1))return !!v;const s=norm(v);if(['s','sim','true','1','atingiu','batida','ok'].includes(s))return true;if(['n','nao','false','0','nao atingiu','pendente'].includes(s))return false;return null;}
const read=(r,keys)=>pick(r,keys);
const t=(r,...keys)=>{for(const k of keys){const v=text(r?.[k]);if(v!=='')return v;}return '';};
const n=(r,...keys)=>{for(const k of keys){const v=num(r?.[k]);if(v!==null)return v;}return null;};
const p=(r,...keys)=>{for(const k of keys){const v=pct(r?.[k]);if(v!==null)return v;}return null;};
const ratio=(a,b)=>a!==null&&b!==null&&b>0?a/b*100:null;
const combine=(...parts)=>parts.filter(Boolean).join(' · ');
const f=(label,value,format='text',icon='')=>({label,value:format==='money'?brl(value):format==='number'?pt(value):format==='percent'?ptext(value):format==='date'?dateBr(value):text(value)||'—',raw:value,format,icon});
const bar=(label,value,detail='',tone='')=>value===null?null:{label,value,detail,tone:tone||(value>=100?'good':'accent')};
const available=arr=>arr.filter(x=>x&&!(typeof x==='object'&&Object.prototype.hasOwnProperty.call(x,'raw')&&(missing(x.raw)||x.raw===null)));
const meta=(r)=>n(r,'valor_meta','meta_valor','meta','objetivo');
const actual=r=>n(r,'valor_realizado','total_vendas','valor_venda','valor_vendas','realizado','vendas','faturamento','valor_total');
const progress=r=>p(r,'percentual_realizado','percentual','percent','percent_atingiu','percentual_meta','percentual_atingimento')??ratio(actual(r),meta(r));
const branch=r=>t(r,'filial_cod','filial','cod_filial','usu_unidade','resposta_loja');
const branchName=r=>t(r,'filial_fantasia','filial_nome','nome_filial');
const statusText=r=>t(r,'status_descricao','status_descr','descricao_status','situacao','sol_status','status');
const goalState=(r,v)=>bool(pick(r,'atingiu_meta','meta_batida','meta_atingida'))??(v!==null?v>=100:null);
const projectionState=r=>bool(pick(r,'projeta_meta','meta_projetada'));
const model=(profile,r,index=0)=>{
 if(!r||typeof r!=='object')r={valor:r};
 let m={profile,title:'',subtitle:'',icon:'bi-card-list',metrics:[],details:[],bars:[],badge:null,amount:null,progress:null,filter:null,rank:null};
 const title=(...keys)=>t(r,...keys);
 const add=(l,keys,fmt='text')=>f(l,fmt==='money'||fmt==='number'?n(r,...keys):fmt==='percent'?p(r,...keys):read(r,keys),fmt);
 const addM=(l,keys,fmt='text')=>m.metrics.push(add(l,keys,fmt));
 const addD=(l,keys,fmt='text')=>m.details.push(add(l,keys,fmt));
 const tag=(label,tone='neutral')=>{if(label)m.badge={label,tone};};
 switch(profile){
 case 'seller':{
  const a=actual(r),b=meta(r),v=progress(r),hit=goalState(r,v),proj=projectionState(r),pr=p(r,'percent_projeta_meta','percentual_projetado','percentual_projecao');
  m.title=title('nome','vendedor_nome','nome_vendedor','vendedor')||'Vendedor';
  m.subtitle=combine(t(r,'cod_vendedor','vendedor_cod','codigo_vendedor','cod_vendas')&&'Cód. vendas: '+t(r,'cod_vendedor','vendedor_cod','codigo_vendedor','cod_vendas'),branch(r)&&'Filial '+branch(r),branchName(r));
  m.icon='bi-person-badge';m.rank=n(r,'ranking','posicao','rank')??index+1;m.amount=a;m.progress=v;m.filter=hit===null?'unknown':hit?'hit':'pending';m.goalHit=hit;m.goalProjection=proj;
  m.metrics.push(f('Total em vendas',a,'money'),f('Meta',b,'money'));
  addM('Quantidade de vendas',['qtd_vendas','quantidade_vendas'],'number');addM('Ticket médio',['ticket_medio','valor_ticket_medio'],'money');
  m.bars.push(bar('Atingimento da meta',v,v!==null&&hit!==null?(hit?'Meta batida':'Em andamento'):'',hit===true?'good':hit===false?'warning':''));
  if(pr!==null)m.bars.push(bar('Projeção da meta',pr,'','projected'));
  if(hit!==null){tag(hit?'Meta batida':'Meta pendente',hit?'good':'warning');m.badge.icon=hit?'bi-trophy-fill':'bi-clock-history';}
  if(proj!==null)m.projectionBadge={label:proj?'Projeta meta':'Não projeta meta',tone:proj?'projected':'neutral',icon:proj?'bi-graph-up-arrow':'bi-graph-down-arrow'};
  addM('Metas batidas', ['metas_batidas','total_metas_batidas'],'number');
  break;}
 case 'top-region':case 'top-branch':{
  const active=n(r,'vend_ativos','vendedores_ativos','total_vendedores'),hit=n(r,'atingiu_meta','total_metas_batidas','metas_batidas'),proj=n(r,'projeta_meta','vendedores_projetam_meta'),v=p(r,'percent_atingiu','percentual_atingiu','percentual_realizado')??ratio(hit,active),pr=p(r,'percent_projeta_meta','percentual_projecao')??ratio(proj,active);
  const regional=t(r,'regional','regional_cod','regiao');
  m.title=profile==='top-region'?(title('regional_nome','regiao_nome')||(regional?'Regional '+regional:'Regional')):(branchName(r)||(branch(r)?'Filial '+branch(r):'Filial'));
  m.subtitle=profile==='top-region'?t(r,'regional_descr','descricao'):combine(branchName(r)&&branch(r)?'Filial '+branch(r):'',t(r,'regional')&&'Regional '+t(r,'regional'));
  m.icon=profile==='top-region'?'bi-geo-alt':'bi-shop-window';m.progress=v;m.amount=actual(r);
  m.metrics.push(f('Vendedores ativos',active,'number'),f('Metas batidas',hit,'number'),f('Projetam meta',proj,'number'),f('Total em vendas',m.amount,'money'));
  m.bars.push(bar('Vendedores que bateram a meta',v,hit!==null&&active!==null?pt(hit)+' de '+pt(active):''),bar('Vendedores com projeção',pr,proj!==null&&active!==null?pt(proj)+' de '+pt(active):'','projected'));
  break;}
 case 'sales':case 'diary':{
  const a=actual(r),b=meta(r),v=progress(r),balance=n(r,'valor_saldo','saldo','saldo_meta');
  m.title=profile==='diary'?combine(dateBr(pick(r,'ref_data','data','dia')),title('dia_semana')):(branchName(r)||(branch(r)?'Filial '+branch(r):title('descricao','regional')));
  m.subtitle=profile==='diary'?(branch(r)?'Filial '+branch(r):''):combine(branchName(r)&&branch(r)?'Filial '+branch(r):'',title('regional','regiao')&&'Regional '+title('regional','regiao'));
  m.icon=profile==='diary'?'bi-calendar-check':'bi-graph-up-arrow';m.amount=a;m.progress=v;m.filter=v===null?'unknown':v>=100?'hit':'pending';
  m.metrics.push(f('Realizado',a,'money'),f('Meta',b,'money'),f('Saldo informado',balance,'money'));
  if(balance===null&&a!==null&&b!==null)m.metrics.push(f(a>=b?'Acima da meta':'Falta para a meta',Math.abs(b-a),'money'));
  m.bars.push(bar('Percentual realizado',v,v!==null&&v>=100?'Meta batida':''));
  if(v!==null)tag(v>=100?'Meta batida':'Em andamento',v>=100?'good':'warning');
  break;}
 case 'product':case 'similar':case 'top-product':case 'zero-product':case 'grade':case 'bip-item':{
  const code=title('produto_cod','cod_produto','codigo_bip','codigo','id'),brandCode=title('marca_cod'),stock=n(r,'qtd_estoque','estoque_qtde','estoque_qt','saldo_estoque','estoque_quantidade','quantidade_estoque','estoque'),sales=n(r,'qtd_vendas','quantidade_vendida','quantidade_vendas'),price=n(r,'preco_venda','valor_de','valor_venda','valor'),promo=n(r,'preco_promocional','vr_vista','preco_promocao');
  m.title=profile==='grade'?(branchName(r)||(branch(r)?'Filial '+branch(r):'Grade')):title('produto_descr','produto_descricao','descricao','nome','produto_nome')||'Produto';
  m.subtitle=combine(title('marca_descr','marca_nome','marca'),title('modelo_descr','modelo'),title('tipo_descr','linha_descr'));
  m.icon=profile==='grade'?'bi-grid-3x3-gap':'bi-box-seam';m.amount=profile==='top-product'||profile==='zero-product'?sales:price??promo;
  m.metrics.push(f('Estoque',stock,'number'),f('Vendas (un.)',sales,'number'),f('Preço de venda',price,'money'),f('Preço promocional',promo,'money'));
  addM('Dias sem venda',['qtd_dias'],'number');if(profile==='bip-item')addM('Quantidade',['quantidade'],'number');
  if(profile==='grade'){addM('Numeração',['estoque_num','numero','tamanho']);}
  if(code)m.details.push(f('Código do produto',code));if(brandCode)m.details.push(f('Código da marca',brandCode));
  addD('Código de barras',['produto_codbarravenda','codigo_bip','codigo_barras']);addD('Cor',['produto_cor','cor_descr','cor']);addD('Última entrada',['ultima_entrada','data_entrada'],'date');if(profile!=='grade'){addD('Filial',['filial_cod','filial']);addD('Numeração',['estoque_num','numero','tamanho']);}if(stock!==null)tag(stock>0?'Em estoque':'Sem saldo',stock>0?'good':'warning');if(profile==='zero-product'&&sales===0)tag('Sem vendas','warning');break;}
 case 'pex':{
  const score=p(r,'perc','percentual','pontuacao_percentual','percentual_realizado');
  m.title=title('pergunta_texto','filial_fantasia','descricao','resposta_loja','regiao')||'Avaliação PEX';m.subtitle=combine(branch(r)&&'Filial '+branch(r),dateBr(pick(r,'resposta_data','data')),title('regiao','regional'));m.icon='bi-clipboard-check';m.progress=score;
  addM('Pontuação',['pontuacao','item_resposta','resposta_pontuacao'],'number');addM('Peso',['pergunta_peso'],'number');m.bars.push(bar('Resultado da avaliação',score));addD('Considerações',['resposta_consideracoes','consideracoes','obs']);break;}
 case 'nps-summary':m.title=branchName(r)||(branch(r)?'Filial '+branch(r):title('classificacao','descricao'))||'Resultado NPS';m.icon='bi-emoji-smile';addM('Respondentes',['respondentesTotal','respondentes_total','total_respostas'],'number');addM('Promotores',['promotores'],'number');addM('Neutros',['neutros'],'number');addM('Detratores',['detratores'],'number');addM('NPS',['nps','nps_valor','resultado_nps'],'number');break;
 case 'nps-response':{
  const score=n(r,'nota','score','nps_nota');m.title=title('cliente_nome','cliente','nome')||'Resposta';m.subtitle=combine(title('vendedor_nome','vendedor')&&'Vendedor(a): '+title('vendedor_nome','vendedor'),branch(r)&&'Filial '+branch(r));m.icon='bi-chat-square-heart';m.amount=score;m.metrics.push(f('Nota',score,'number'));if(score!==null&&score>=0&&score<=10)tag(score>=9?'Promotor':score>=7?'Neutro':'Detrator',score>=9?'good':score>=7?'neutral':'warning');addD('Comentário',['comentario','observacao']);addD('Data de envio',['data_envio','data'],'date');addD('Código do cliente',['cliente_cod']);break;}
 case 'material':case 'material-item':case 'material-catalog':{
  const item=profile!=='material',req=n(r,'quantidade_solicitada'),sent=n(r,'quantidade_enviada'),received=n(r,'quantidade_recebida'),value=n(r,'valor_item','valor_total','valor');
  m.title=item?title('material_nome','descricao','material_id'):(title('dep_nome','departamento','descricao')||'Solicitação '+title('movimento_id','id'));
  m.subtitle=item?(title('material_id')?'Material '+title('material_id'):''):combine(title('movimento_id')&&'Nº '+title('movimento_id'),branch(r)&&'Filial '+branch(r));m.icon=item?'bi-box':'bi-boxes';m.amount=value;
  if(value!==null)m.metrics.push(f(item?'Valor do item':'Valor total',value,'money'));m.metrics.push(f('Solicitada',req,'number'),f('Enviada',sent,'number'),f('Recebida',received,'number'));if(n(r,'material_contagem')===-1)m.metrics.push(f('Contagem','Pendente'));else addM('Contagem',['material_contagem'],'number');
  if(item&&req!==null&&req>0&&received!==null)m.bars.push(bar('Quantidade recebida',ratio(received,req),pt(received)+' de '+pt(req)));
  if(!item){addD('Solicitante',['solicitante','user_solicitante']);addD('Aprovador',['aprovador','user_aprovador']);addD('Solicitado em',['data_solicitacao'],'date');}
  const st=statusText(r);if(st)tag(st==='D'?'Em digitação':st,st==='D'?'warning':'neutral');break;}
 case 'expense':case 'expense-item':{
  m.title=profile==='expense'?(title('obs','descricao')||'Despesa '+title('id','despesa_id')):(title('descricao','obs')||'Item '+title('seq'));
  m.subtitle=combine(title('id','despesa_id')&&'Nº '+title('id','despesa_id'),branch(r)&&'Unidade '+branch(r));m.icon='bi-receipt';m.amount=n(r,'valor_total','total','valor');m.metrics.push(f(profile==='expense'?'Valor total':'Valor do item',m.amount,'money'));addD('Data',['data_solicitacao','data'],'date');addD('Plano de contas',['plano_contas','planoconta_descr']);addD('Departamento',['usu_departamento','dep_nome']);addD('Sequência',['seq']);const st=statusText(r);if(st)tag(st==='1'?'Em digitação':st,'neutral');break;}
 case 'payment':case 'parcel':{
  const contract=title('contrato_id','id'),parcel=title('cp_parcela','parcela'),amount=n(r,'calc_valor_pagar','valor_total','cp_valor','valor');m.title=profile==='parcel'?'Parcela '+(parcel||'—'):(title('fornecedor','favorecido','descricao','dep_nome')||'Contrato '+contract);m.subtitle=combine(contract&&'Contrato '+contract,title('tipo'),title('dep_nome'));m.icon='bi-cash-stack';m.amount=amount;m.metrics.push(f(profile==='parcel'?'Valor a pagar':'Valor total',amount,'money'));if(profile==='parcel')addM('Valor da parcela',['cp_valor'],'money');addD('Vencimento',['cp_dt_vencimento','data_vencimento'],'date');const st=statusText(r);if(st)tag(st,'neutral');break;}
 case 'doc':{
  m.title=title('historico','obs','descricao','tipo_htn')||'Documento '+title('id_htn','id');m.subtitle=combine(title('id_htn','id')&&'Nº '+title('id_htn','id'),branch(r)&&'Filial '+branch(r));m.icon='bi-file-earmark-text';m.amount=n(r,'total','valor_total','valor');m.metrics.push(f('Valor total',m.amount,'money'));addD('Tipo',['tipo_htn','tipo']);addD('Data',['data','data_movimento'],'date');const st=statusText(r);if(st)tag(st,'neutral');break;}
 case 'campaign':{
  const code=title('codigo_promocao','codigo','promocao_id','id');m.title=title('descricao','promocao_descr','nome')||'Campanha '+code;m.subtitle=code?'Campanha '+code:'';m.icon='bi-tags';addD('Início',['data_inicio','data_inicial'],'date');addD('Validade',['data_final','data_fim'],'date');const typ=title('tipo');if(typ)tag(typ==='B'?'BIP':typ==='P'?'Promoção':typ);break;}
 case 'insurance':m.title=title('tipo_descr','descricao','nome')||'Produto financeiro';m.icon='bi-shield-check';addD('Código',['tipo_id','id','codigo']);addM('Valor',['valor','preco'],'money');addD('Descrição',['descricao']);break;
 default:return null;
 }
 m.title=m.title||'Registro '+(index+1);m.metrics=available(m.metrics);m.details=available(m.details);m.bars=m.bars.filter(Boolean);
 return m;
};
function sumAll(list,fn){let a=list.map(fn);return a.length&&a.every(v=>v!==null&&Number.isFinite(v))?a.reduce((x,y)=>x+y,0):null;}
function summary(profile,list){
 const models=list.map((r,i)=>model(profile,r,i));let out=[];
 if(['seller','sales','diary'].includes(profile)){
  const a=sumAll(list,actual),b=sumAll(list,meta);out.push(f(profile==='seller'?'Total em vendas':'Total realizado',a,'money'),f('Total de metas',b,'money'));
  if(profile==='seller'){const statuses=list.map(r=>goalState(r,progress(r))),projections=list.map(projectionState);if(statuses.length&&statuses.every(s=>s!==null))out.push(f('Vendedores com meta batida',statuses.filter(Boolean).length,'number','bi-trophy-fill'));if(projections.length&&projections.every(s=>s!==null))out.push(f('Vendedores que projetam meta',projections.filter(Boolean).length,'number','bi-graph-up-arrow'));}
  if(profile==='diary'){const bal=sumAll(list,r=>n(r,'valor_saldo','saldo','saldo_meta'));out.push(f('Saldo total informado',bal,'money'));}
  if(a!==null&&b!==null&&b>0)out.push(f('Atingimento geral',ratio(a,b),'percent'));
 }else if(['top-region','top-branch'].includes(profile)){
  const a=sumAll(list,r=>n(r,'vend_ativos','vendedores_ativos','total_vendedores')),b=sumAll(list,r=>n(r,'atingiu_meta','total_metas_batidas','metas_batidas')),c=sumAll(list,r=>n(r,'projeta_meta','vendedores_projetam_meta'));
  out.push(f('Vendedores ativos',a,'number'),f('Metas batidas',b,'number'),f('Projetam meta',c,'number'),f('Atingimento',ratio(b,a),'percent'));
 }else if(['top-product','zero-product'].includes(profile)){
  out.push(f('Unidades em estoque',sumAll(list,r=>n(r,'qtd_estoque','estoque_qtde','estoque_qt','estoque')),'number'),f('Unidades vendidas',sumAll(list,r=>n(r,'qtd_vendas','quantidade_vendida')),'number'));
 }else if(['expense','expense-item','parcel','doc'].includes(profile))out.push(f(profile==='parcel'?'Total a pagar':'Total dos registros',sumAll(models,m=>m?.amount??null),'money'));
 return available(out);
}
function nps(list){
 // Contabilizar os grupos internos uma só vez, inclusive quando o servidor omite grupos sem notas.
 let hasGroups=false;
 const expanded=list.flatMap(r=>{
  let sub=r?.nps_classificacao;
  if(typeof sub==='string'&&/^\s*[\[{]/.test(sub)){try{sub=JSON.parse(sub)}catch{}}
  const entries=Array.isArray(sub)?sub:sub?.listHelper;
  if(!Array.isArray(entries))return [r];
  hasGroups=true;
  return entries.filter(x=>x&&typeof x==='object');
 });
 if(hasGroups)list=expanded;

 let counts={P:null,N:null,D:null},total=null,reported=null;
 const direct=list.some(r=>['promotores','neutros','detratores','respondentesTotal','respondentes_total'].some(k=>!missing(r[k])));
 if(direct){
  counts={P:sumAll(list,r=>n(r,'promotores')),N:sumAll(list,r=>n(r,'neutros')),D:sumAll(list,r=>n(r,'detratores'))};
  total=sumAll(list,r=>n(r,'respondentesTotal','respondentes_total','total_respostas'));
 }else{
  let recognized=false;const c={P:0,N:0,D:0};
  for(const r of list){const cls=norm(t(r,'classificacao','nps_classificacao','tipo'));const score=n(r,'nota','score');let k=cls.startsWith('p')?'P':cls.startsWith('n')?'N':cls.startsWith('d')?'D':score!==null&&score>=0&&score<=10?(score>=9?'P':score>=7?'N':'D'):null;if(!k)continue;const qty=n(r,'total','quantidade','qtd','total_respostas')??(score!==null?1:null);if(qty===null)continue;c[k]+=qty;recognized=true;}
  if(recognized||(hasGroups&&!list.length))counts=c;
 }
 if(total===null&&Object.values(counts).every(x=>x!==null))total=counts.P+counts.N+counts.D;
 if(list.length===1)reported=n(list[0],'nps','nps_valor','resultado_nps','score_nps');
 const score=reported??(total!==null&&total>0&&counts.P!==null&&counts.D!==null?(counts.P-counts.D)/total*100:null);
 return {counts,total,score};
}
const api={model,summary,nps,scalar,num,pct,pt,brl,ptext,dateBr,pick,text,missing,sumAll};
g.HTNInsights=Object.freeze(api);if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
