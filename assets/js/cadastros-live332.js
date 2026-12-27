/* Real operation forms for the authorized HTN native catalog.
   API paths and payloads from the supplied AppCadastrosReact bundle.
   The authenticated client sends each write once; the server decides access.
 */
(function(g){
'use strict';
const types=new Set(['cad-odc','cad-bip','cad-piramide']);
const positive=v=>/^\d{1,16}$/.test(String(v??''))&&Number(v)>0&&Number.isSafeInteger(Number(v));
const confirmed=r=>[200,201,204].includes(Number(r?.status))&&!r?.data?.Erro&&!r?.data?.erro&&!r?.data?.error&&r?.data?.sucesso!==false&&r?.data?.success!==false&&(!r?.data?.erros||!Array.isArray(r.data.erros)||r.data.erros.length===0);
const dateSerial=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('Selecione uma data válida.');const t=Date.parse(s+'T00:00:00Z');if(!Number.isFinite(t))throw Error('Data inválida.');return Math.round((t-Date.UTC(1899,11,30))/86400000);};
const dateValue=x=>{if(/^\d{4}-\d{2}-\d{2}/.test(String(x??'')))return String(x).slice(0,10);if(/^\d{1,6}$/.test(String(x??''))&&Number(x)>0)return new Date(Date.UTC(1899,11,30)+Number(x)*86400000).toISOString().slice(0,10);return '';};
const readJpg=f=>new Promise((resolve,reject)=>{if(f?.type!=='image/jpeg'||f.size>4*1024*1024){reject(Error('Envie fotos JPG de até 4 MB.'));return;}const reader=new FileReader();reader.onerror=()=>reject(Error('Não foi possível ler uma foto.'));reader.onload=()=>resolve({base64:String(reader.result).split(',')[1],ext:'.jpg'});reader.readAsDataURL(f);});
function canCreate(spec){return types.has(spec.id);}
function canEdit(spec,row,branch,today){
 if(spec.id==='cad-bip')return positive(row?.bip_id)&&Number(row.bip_filial_cod)===Number(branch);
 return false;
}
function open(ctx,spec,host,row=null,onSaved=()=>{}){
 const {A,E,branch,today,userId,state}=ctx;
 const session=A.session,initialBranch=String(branch()),current=()=>A.session===session&&!!session?.token&&state.route===spec.id&&state.grants.has(spec.id)&&host.isConnected&&String(branch())===initialBranch;
 if(!current()||(!row&&!canCreate(spec))||(row&&!canEdit(spec,row,initialBranch,today())))return;
 const edit=!!row,title=edit?'Editar registro':'Novo cadastro';
 const field=(name,label,type='text',v='',extra='')=>'<label class="field">'+E(label)+'<input name="'+E(name)+'" type="'+E(type)+'" value="'+E(v??'')+'" '+extra+'></label>';
 const area=(name,label,v='')=>'<label class="field wide">'+E(label)+'<textarea name="'+E(name)+'" maxlength="1000" rows="3">'+E(v??'')+'</textarea></label>';
 const statusBox='<p class="cad-live-feedback" data-live-feedback role="status"></p>';
 let fields='',path='',service='HTN_API',saveBody,prepare=null;
 if(!positive(initialBranch)){host.innerHTML='<div class="error">Filial da conta não identificada.</div>';return;}
 if(spec.id==='cad-odc'){
  path='/odc';
  fields='<label class="field wide">Departamento<select name="dep" required disabled><option value="">Consultando departamentos…</option></select></label>'+field('origem','Filial de origem','number',initialBranch,'readonly required')+field('destino','Filial de destino','number','','min="1" step="1" required')+field('volume','Volumes','number','1','min="1" max="99999" step="1" required')+area('obs','Observações')+'<label class="field wide">Fotos da ODC (JPG)<input name="photos" type="file" accept="image/jpeg" multiple required><small>Até 4 MB por foto.</small></label>';
  prepare=async f=>{const select=f.elements.dep;const res=await A.get('/odc/departamentos',{timeout:18000});if(!current())return;const list=g.HTNCadastros.decode(res.data).filter(r=>positive(r.dep_cod));select.innerHTML='<option value="">Selecione o departamento</option>'+list.map(r=>'<option value="'+Number(r.dep_cod)+'">'+E(r.dep_nome||'Departamento '+r.dep_cod)+'</option>').join('');select.disabled=false;if(!list.length)throw Error('Nenhum departamento autorizado retornado.');};
  saveBody=async(f,d)=>{if(!positive(userId())||!positive(d.get('dep'))||!positive(d.get('destino'))||!positive(d.get('volume')))throw Error('Revise departamento, destino e volume.');if(Number(d.get('destino'))===Number(initialBranch))throw Error('Origem e destino devem ser diferentes.');const files=[...f.elements.photos.files];if(!files.length||files.length>5)throw Error('Anexe de 1 a 5 fotos JPG.');const photos=await Promise.all(files.map(readJpg));return {odc_status:96,status_desc:'Aguardando Aprovação',odc_dep_cod:Number(d.get('dep')),odc_origem:Number(initialBranch),odc_destino:Number(d.get('destino')),odc_obs:String(d.get('obs')||'').trim(),odc_volume:Number(d.get('volume')),odc_fotos:{ownsObjects:true,listHelper:photos},odc_user_sol:Number(userId())};};
 }else if(spec.id==='cad-bip'){
  path='/tb_bip';fields=field('descricao','Descrição da campanha','text',row?.bip_descricao||'','required maxlength="150"')+field('filial','Filial','number',initialBranch,'readonly required')+field('inicio','Início da vigência','date',dateValue(row?.bip_vigencia_inicial)||today(),'required')+field('fim','Fim da vigência','date',dateValue(row?.bip_vigencia_final)||today(),'required')+'<label class="check field wide"><input name="ativo" type="checkbox" '+(!row||row.bip_ativo===true||row.bip_ativo===1||row.bip_ativo==='true'?'checked':'')+'> Campanha ativa</label>';
  saveBody=(f,d)=>{if(d.get('fim')<d.get('inicio'))throw Error('O fim da vigência não pode ser anterior ao início.');const descricao=String(d.get('descricao')||'').trim();if(!descricao)throw Error('Informe a descrição.');return {bip_id:row?Number(row.bip_id):0,bip_descricao:descricao,bip_filial_cod:Number(initialBranch),bip_vigencia_inicial:dateSerial(String(d.get('inicio'))),bip_vigencia_final:dateSerial(String(d.get('fim'))),bip_ativo:d.has('ativo')};};
 }else if(spec.id==='cad-piramide'){
  path='/PiramideVendasVendedor';let candidates=[];
  fields=field('filial','Filial','number',initialBranch,'readonly required')+field('referencia','Mês vigente','month',today().slice(0,7),'readonly required')+'<label class="field wide">Colaborador disponível<select name="seller" required disabled><option value="">Consultando colaboradores…</option></select></label>';
  prepare=async f=>{const select=f.elements.seller,params=new URLSearchParams({pagina:'0',mes_referencia:today().slice(0,7)+'-01',filial_cod:initialBranch});const res=await A.get('/PiramideVendasVendedor/Funcionarios?'+params,{timeout:20000});if(!current())return;candidates=g.HTNCadastros.decode(res.data).filter(r=>String(r.funcionario_nome||'').trim()&&/^\d{11}$/.test(String(r.funcionario_cpf??'').replace(/\D/g,''))&&(!r.filial_cod||Number(r.filial_cod)===Number(initialBranch)));select.innerHTML='<option value="">Selecione um colaborador</option>'+candidates.map((r,i)=>'<option value="'+i+'">'+E(r.funcionario_nome)+'</option>').join('');select.disabled=false;if(!candidates.length)throw Error('Nenhum colaborador disponível nesta página.');};
  saveBody=(f,d)=>{const raw=String(d.get('seller')??''),r=raw!==''?candidates[Number(raw)]:null;if(!r)throw Error('Selecione um colaborador disponível.');return {mes_referencia:today().slice(0,7)+'-01',filial:Number(initialBranch),vendedor_cpf:String(r.funcionario_cpf).replace(/\D/g,''),vendedor_nome:String(r.funcionario_nome).trim().toUpperCase()};};
 }
 if(!path||!saveBody)return;
 host.innerHTML='<section class="panel cad-live-panel"><div class="cad-live-heading"><h3>'+E(title)+'</h3><button type="button" class="icon-btn" data-live-close aria-label="Fechar formulário"><i class="bi bi-x-lg"></i></button></div><form class="cad-form"><div class="fields">'+fields+'</div><label class="check"><input type="checkbox" name="confirm" required> Confirmo os dados deste cadastro.</label><button type="submit" class="btn primary full"><i class="bi bi-check2-circle"></i> Salvar no sistema</button>'+statusBox+'</form></section>';
 const f=host.querySelector('form'),b=f.querySelector('[type=submit]'),feedback=host.querySelector('[data-live-feedback]'),close=host.querySelector('[data-live-close]');
 let pending=false;
 close.onclick=()=>{if(!pending){if(ctx.closeActionModal)ctx.closeActionModal();else host.innerHTML='';}};
 const notice=(text,kind='')=>{feedback.textContent=text;feedback.dataset.kind=kind;};
 if(prepare){b.disabled=true;notice('Carregando dados autorizados…');prepare(f).then(()=>{if(current()){notice('');b.disabled=false;}}).catch(e=>{if(current())notice(e?.status===403?'Acesso negado pelo servidor.':String(e.message||'Erro na consulta.'),'error');});}
 f.onsubmit=async ev=>{ev.preventDefault();if(!current()||pending||b.disabled||!f.reportValidity())return;pending=true;b.disabled=true;close.disabled=true;notice('Enviando para o servidor…');let ok=false;try{const body=await saveBody(f,new FormData(f));if(!current())return;const response=await A.post(path,body,{service,timeout:35000});if(!confirmed(response))throw Error('O servidor não confirmou a operação.');ok=true;if(current()){f.querySelectorAll('input,select,textarea').forEach(x=>x.disabled=true);notice('Cadastro confirmado pelo servidor.','success');if(ctx.closeActionModal){ctx.closeActionModal();ctx.notify?.('Registro salvo com sucesso.');}onSaved();}}
 catch(e){if(current())notice(e?.status===401||e?.status===403?'O servidor recusou o acesso.':e?.kind==='timeout'||e?.kind==='network'?'Não foi possível confirmar o envio. Consulte os registros antes de tentar novamente.':String(e.message||'Operação não confirmada.').slice(0,160),'error');}finally{pending=false;close.disabled=false;if(!ok)b.disabled=false;}};
 host.scrollIntoView({block:'start',behavior:'smooth'});
}
g.HTNCadastrosLive={canCreate,canEdit,open,dateSerial,dateValue,confirmed};
if(typeof module!=='undefined')module.exports=g.HTNCadastrosLive;
})(typeof window!=='undefined'?window:globalThis);
