/* Daily sales models and public question data adapter, scoped to the same
   original HTN analytical report. No unrestricted query or bearer forwarding. */
(function(g){
'use strict';
const I=g.HTNInsights||(typeof require==='function'?require('./insights.js'):null);
const base='http://dashboard.htn.com.br:3000/api/public/card/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c';
const k=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={
 code:['cod_vendedor','vendedor_cod','codigo_vendedor','codigo_vendas','cod_vendas','cod_venda','vendedor_id','cód. vendedor','cod vendedor','código vendas','cód. vendas','codvend','codven','vendedor código','id_vendedor'],
 name:['vendedor_nome','nome_vendedor','nome_vend','vendedor','vendedor(a)','nome','colaborador','nome_colaborador','nome_funcionario','consultor'],
 branch:['filial_cod','cod_filial','codigo_filial','filial','loja_cod','cod_loja','loja'],
 date:['data_atual','data_venda','data_movimento','ref_data','data_referencia','dia','data','data_hora','datahora'],
 hour:['hora','hora_venda','horario','faixa_hora','hora_descr','hora_inicial','hr_venda','hora_inicio','horas','data_hora','datahora','faixa_horaria'],
 sales:['valor_total_vendas','total_vendas','valor_vendas','valor_venda','vlr_vendas','vlr_venda','valor_liquido','venda_liquida','total_liquido','valor_realizado','realizado','faturamento','total_vendido','valor_total','valor vendido','vlr_total','vendas_r$','vendas valor','vendas líquidas','valor das vendas','vendas (r$)','total em vendas','valor vendido r$','venda_valor','total (r$)','total de vendas'],
 items:['qtd_itens_vendidos','qtde_itens_vendidos','quantidade_itens_vendidos','itens_vendidos','itens vendidos','total_itens','qtd_itens','qtde_itens','quantidade_itens','itens','peças vendidas','pecas_vendidas','qtd_pecas','qtde_pecas','quantidade_peças','qtd_produtos','quantidade_produtos','qtde_vendida','quantidade_vendida','qtd_vendida','qtd_itens_venda','qt_venda','quantidade de itens vendidos','qtd de itens','qtd itens vendidos','itens venda','itens de venda','qtde_itens_venda'],
 exchanges:['qtd_trocas','qtde_trocas','quantidade_trocas','quantidade_de_trocas','total_trocas','trocas','qtd_troca','qtde_troca','quantidade_troca','trocas_realizadas','numero_trocas','qt_troca','nº trocas','quantidade de trocas','quantidade de trocas feitas','qtd de trocas','qtde de trocas'],
 transactions:['qtd_cupons','qtde_cupons','cupons','qtd_vendas','qtde_vendas','quantidade_vendas','num_vendas','nro_vendas','vendas realizadas','número de vendas','numero_vendas','total_cupons','qtd_atendimentos'],
 totalLabel:['tipo','descricao','label','grupo','nivel','linha','categoria','resumo','tipo_linha'],
 storeSales:['total_vendas_loja','total_vendas_filial','vendas_loja','vendas_filial','total_da_loja','total_filial','total_loja','valor_total_loja','total_geral_vendas','valor_vendas_loja'],
 storeItems:['total_itens_loja','total_itens_filial','itens_loja','itens_filial'],
 storeExchanges:['total_trocas_loja','total_trocas_filial','trocas_loja','trocas_filial'],
 storeTransactions:['total_cupons_loja','total_cupons_filial','qtd_vendas_loja']
};
const map=r=>new Map(Object.entries(r||{}).map(([a,b])=>[k(a),b]));
function read(m,names,converter=I.text){for(const alias of names){const v=converter(m.get(k(alias)));if(v!==null&&v!==undefined&&v!=='')return v;}return converter===I.num?null:'';}
function cleanDate(v){const s=String(v||'').trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/);if(m)return m[1]+'-'+m[2]+'-'+m[3];m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:$|\s)/);return m?m[3]+'-'+m[2]+'-'+m[1]:'';}
function hourOf(v){const s=String(v??'').trim();let m=s.match(/^(?:\d{4}-\d{2}-\d{2}[T ])?(\d{1,2})(?::\d{2}(?::\d{2})?|\s*h(?:oras?)?)?(?:\s*[-–].*|Z|[+-]\d{2}:\d{2})?$/i);return m&&Number(m[1])<24?Number(m[1]):null;}
function normalized(r){const m=map(r);const text=n=>read(m,aliases[n]),num=n=>read(m,aliases[n],I.num);let name=text('name'),code=text('code'),label=text('totalLabel');const total=/^(?:total(?:geral|daloja|dafilial|loja|filial)?|geral|todos|todas|somatotal)$/.test(k(name||label))||/^(?:totalgeral|totaldaloja|totaldafilial|totalfilial|totalloja)$/.test(k(label));if(total){name='';code='';}
return {code,name,branch:text('branch'),date:cleanDate(text('date')),hour:hourOf(text('hour')),sales:num('sales'),items:num('items'),exchanges:num('exchanges'),transactions:num('transactions'),storeSales:num('storeSales'),storeItems:num('storeItems'),storeExchanges:num('storeExchanges'),storeTransactions:num('storeTransactions'),total};}
function rowsFrom(result){if(result?.error||result?.status==='failed'||result?.status==='error')throw Error('Não foi possível consultar as vendas.');let r=result?.data??result;if(Array.isArray(r)){if(r.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))return r;throw Error('Formato de vendas indisponível.');}
 if(r&&Array.isArray(r.rows)){const cols=r.cols||r.columns;return r.rows.map(row=>{if(row&&typeof row==='object'&&!Array.isArray(row))return row;if(!Array.isArray(row)||!Array.isArray(cols)||row.length!==cols.length)throw Error('Formato de vendas indisponível.');const out=Object.create(null);cols.forEach((c,i)=>{if(typeof c==='string')out[c]=row[i];else for(const name of [c?.name,c?.display_name])if(typeof name==='string'&&name)out[name]=row[i];});return out;});}
 if(r&&Array.isArray(r.listHelper))return r.listHelper;
 if(r&&r.Result)return rowsFrom(r.Result);
 throw Error('Formato de vendas indisponível.');}
const metrics=['sales','items','exchanges','transactions'];
const sum=(arr,key)=>arr.length&&arr.every(x=>typeof x[key]==='number'&&Number.isFinite(x[key]))?arr.reduce((n,x)=>n+x[key],0):null;
const unique=(arr,key)=>{const values=[...new Set(arr.map(x=>x[key]).filter(v=>v!==null))];return values.length===1?values[0]:null;};
function combine(arr){const totals=arr.filter(x=>x.hour===null),hourly=arr.filter(x=>x.hour!==null);let res={};for(const f of metrics){let explicit=unique(totals,f);if(totals.length===1)res[f]=totals[0][f]??sum(hourly,f);else if(totals.length&&!hourly.length)res[f]=sum(totals,f);else if(totals.length&&explicit!==null)res[f]=explicit;else res[f]=sum(hourly,f);}return res;}
function model(result,context,{requireScope=false}={}){
 const raw=rowsFrom(result),truncated=!!(result?.data?.rows_truncated||result?.rows_truncated||result?.data?.truncated||result?.truncated);
 const parsed=raw.map(normalized);
 let list=parsed.filter(r=>(!r.branch||!/^\d+$/.test(r.branch)||Number(r.branch)===Number(context.filial))&&(!r.date||r.date===context.data));
 if(requireScope){list=list.filter(r=>/^\d+$/.test(r.branch)&&Number(r.branch)===Number(context.filial)&&r.date===context.data);}
 const sellerRows=list.filter(x=>x.code||x.name),summaryRows=list.filter(x=>!x.code&&!x.name&&(x.total||x.hour!==null||raw.length===1));
 const namesToCodes=new Map();for(const x of sellerRows){if(x.code&&x.name){const name=k(x.name);if(!namesToCodes.has(name))namesToCodes.set(name,new Set());namesToCodes.get(name).add(x.code);}}
 const groups=new Map();for(const x of sellerRows){const codes=namesToCodes.get(k(x.name));const code=x.code||(codes?.size===1?[...codes][0]:'');const id=code?'c:'+code:'n:'+k(x.name);if(!groups.has(id))groups.set(id,{code,name:x.name,rows:[]});const obj=groups.get(id);if(!obj.name)obj.name=x.name;obj.rows.push(x);}
 const sellers=[...groups.values()].map(o=>({code:o.code,name:o.name,...combine(o.rows)})).sort((a,b)=>(b.sales??-Infinity)-(a.sales??-Infinity)||a.name.localeCompare(b.name,'pt-BR'));
 const hours=[];for(let h=0;h<24;h++){const explicit=summaryRows.filter(x=>x.hour===h),individual=sellerRows.filter(x=>x.hour===h),rows=explicit.length?explicit:individual;if(rows.length){const sales=sum(rows,'sales');hours.push({hour:h,sales,items:sum(rows,'items'),exchanges:sum(rows,'exchanges'),transactions:sum(rows,'transactions')});}}
 const total={};for(const f of metrics){const sk='store'+f[0].toUpperCase()+f.slice(1),store=unique(list,sk),explicit=summaryRows.find(x=>x.hour===null&&x[f]!==null);total[f]=store??explicit?.[f]??(!truncated?(sellers.length?sum(sellers,f):sum(hours,f)):null);}
 return {sellers,hours,total,truncated,rawCount:raw.length,recognized:list.some(r=>metrics.some(f=>r[f]!==null)||r.storeSales!==null),rejected:raw.length-list.length};
}
function parameters(meta,ctx){const required={data_atual:ctx.data,filial_cod:ctx.filial,cod_usuario:ctx.user},out=[];
 const declared=Array.isArray(meta?.parameters)?meta.parameters:[],tags=meta?.dataset_query?.native?.['template-tags']||meta?.dataset_query?.native?.template_tags||{};
 for(const [slug,value] of Object.entries(required)){
  const p=declared.find(x=>k(x?.slug||x?.name)===k(slug)||Array.isArray(x?.target)&&Array.isArray(x.target[1])&&k(x.target[1][1])===k(slug));
  const tag=tags[slug]||Object.values(tags).find(t=>k(t?.name)===k(slug));
  const id=p?.id||tag?.id,target=p?.target||(tag&&[tag.type==='dimension'?'dimension':'variable',['template-tag',slug]]);
  if(!id||!Array.isArray(target)||!target.length)throw Error('O painel não disponibilizou os filtros necessários.');
  const type=p?.type||tag?.['widget-type']||tag?.widget_type||(tag?.type==='date'?'date/single':tag?.type==='number'?'number':tag?.type==='text'?'category':'');
  if(!type)throw Error('O painel não disponibilizou os filtros necessários.');
  const v=slug!=='data_atual'&&/^number(?:\/|$)/.test(type)?Number(value):String(value);
  out.push({id:String(id),type,target,value:v});
 }
 return out;
}
async function getJson(url,{fetcher=g.fetch,signal}={}){
 const target=g.HTNGateway?g.HTNGateway.panel(url):url;
 if(!target)throw Error('Painel de vendas não disponibilizado por HTTPS.');
 const res=await fetcher(target,{method:'GET',headers:{Accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',signal});
 if(!res.ok){const e=Error('Não foi possível consultar as vendas.');e.status=res.status;throw e;}
 if(res.url&&new URL(res.url).origin!==new URL(target).origin)throw Error('Endereço de vendas indisponível.');
 return JSON.parse(await res.text());
}
async function query(ctx,{fetcher=g.fetch,signal,valid=()=>true}={}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(ctx.data)||!/^\d+$/.test(String(ctx.filial))||!/^\d+$/.test(String(ctx.user))||!valid())throw Error('Confira a filial e a data.');
 const meta=await getJson(base,{fetcher,signal});if(!valid())throw Error('Consulta encerrada.');
 const params=parameters(meta,ctx);const url=base+'/query?parameters='+encodeURIComponent(JSON.stringify(params));
 const result=await getJson(url,{fetcher,signal});if(!valid())throw Error('Consulta encerrada.');
 return model(result,ctx);
}
const obj={model,rowsFrom,parameters,query,cleanDate,hourOf};g.HTNSalesHour=obj;if(typeof module!=='undefined')module.exports=obj;
})(typeof window!=='undefined'?window:globalThis);
