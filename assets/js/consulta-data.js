(() => {
  'use strict';

  const $esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const first = (obj, keys, fallback = '') => {
    if (!obj || typeof obj !== 'object') return fallback;
    for (const key of keys) {
      const v = obj[key];
      if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    }
    return fallback;
  };
  const n = value => {
    const x = Number(String(value ?? '').replace(',', '.'));
    return Number.isFinite(x) ? x : null;
  };
  const money = value => {
    const x = n(value);
    if (x === null) return value == null || value === '' ? '—' : $esc(value);
    return x.toLocaleString('pt-BR', { style:'currency', currency:'BRL' });
  };
  const pct = value => {
    const x = n(value);
    if (x === null) return null;
    return Math.abs(x) <= 2 ? x * 100 : x;
  };
  const dateBR = value => {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return $esc(value);
    return d.toLocaleDateString('pt-BR');
  };
  const unwrap = data => {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];
    // A API antiga usa com frequência wrappers no estilo { ownsObjects:true, listHelper:[...] }.
    for (const key of ['listHelper','data','rows','result','results','resultado','resultados','items','itens','records','registros','payload','content','list','lista','objects','collection']) {
      if (Array.isArray(data[key])) return data[key];
      if (data[key] && typeof data[key] === 'object') {
        const nested = unwrap(data[key]);
        if (nested.length) return nested;
      }
    }
    // Último fallback: encontra a maior lista aninhada sem transformar o wrapper inteiro em uma linha falsa.
    const arrays = Object.values(data).filter(Array.isArray).sort((a,b)=>b.length-a.length);
    if (arrays.length) return arrays[0];
    for (const value of Object.values(data)) {
      if (value && typeof value === 'object') {
        const nested = unwrap(value);
        if (nested.length) return nested;
      }
    }
    return [];
  };
  const rowsOrOne = data => {
    const rows = unwrap(data);
    if (rows.length) return rows;
    if (data && typeof data === 'object' && !Array.isArray(data)) return [data];
    return [];
  };
  const imageOf = row => first(row, [
    'produto_imagem','produto_foto','imagem','foto','url_imagem','imagem_url','foto_url','produto_caminhofoto','caminho_foto'
  ]);
  const absoluteImage = src => {
    const s = String(src || '').trim();
    if (!s) return '';
    if (/^(https?:|data:image|blob:)/i.test(s)) return s;
    return '';
  };
  const productCode = row => first(row, ['produto_cod','cod_produto','produto_codigo','codigo','id']);
  const barcode = row => first(row, ['produto_codbarravenda','codigo_barras','codbarra','ean','barcode']);
  const description = row => first(row, ['produto_descr','produto_descricao','descricao','desc_produto','descr','nome','produto_nome'],'Produto');
  const brand = row => first(row, ['marca_descr','marca_descricao','marca_nome','produto_marca','marca','grupo','departamento','marca_cod']);
  const model = row => first(row, ['modelo_descr','modelo_descricao','modelo','genero_descr','genero']);
  const line = row => first(row, ['linha_descr','linha_descricao','linha','categoria_descr','categoria']);
  const color = row => first(row, ['produto_cor','cor_descr','cor_descricao','cor']);
  const scalarFirst = (obj, keys, fallback = '') => {
    if (!obj || typeof obj !== 'object') return fallback;
    for (const key of keys) {
      const v = obj[key];
      if (v !== undefined && v !== null && typeof v !== 'object' && String(v).trim() !== '') return v;
    }
    return fallback;
  };
  const size = row => scalarFirst(row, ['estoque_num','produto_tamanho','tamanho','numero','numeracao','num','grade_num','grade']);
  const stock = row => scalarFirst(row, ['estoque_qtde','estoque_qt','qtd_estoque','produto_estoque_qt','estoque_quantidade','saldo','quantidade_estoque','saldo_estoque','qtd_disponivel','quantidade_disponivel','produto_qtd','quantidade','qtd']);

  const GRADE_CONTAINER_KEYS = ['estoque','estoques','estoque_grade','estoque_grades','grade','grades','numeracoes','numeracao','tamanhos','variacoes','estoque_numeracao','estoque_por_numeracao','saldo_grade'];
  const looksLikeSizeKey = key => /^\s*(?:n[ºo.]?\s*)?[a-z0-9][a-z0-9 .\/-]{0,10}\s*$/i.test(String(key || ''));
  const normalizeGradeItem = (item, parent = {}, keyHint = '') => {
    if (item === null || item === undefined) return [];
    if (typeof item !== 'object') {
      return keyHint && looksLikeSizeKey(keyHint) ? [{...parent, estoque_num:keyHint, estoque_qt:item}] : [];
    }
    if (Array.isArray(item)) return item.flatMap((v,i)=>normalizeGradeItem(v,parent,String(i)));

    const directSize = size(item);
    const directQty = stock(item);
    if (directSize !== '' || directQty !== '') return [{...parent, ...item, estoque_num:directSize || keyHint, estoque_qt:directQty}];

    const numArray = item.estoque_num;
    const qtyArray = item.estoque_qtde ?? item.estoque_qt;
    if (Array.isArray(numArray) && Array.isArray(qtyArray)) {
      return numArray.map((num,i)=>({...parent, estoque_num:num, estoque_qt:qtyArray[i] ?? 0}));
    }

    const entries = Object.entries(item);
    const mapped = entries.filter(([k,v]) => looksLikeSizeKey(k) && (typeof v !== 'object' || v === null));
    if (mapped.length && mapped.length >= Math.max(1, Math.floor(entries.length * .6))) {
      return mapped.map(([k,v])=>({...parent, estoque_num:k.replace(/^n[ºo.]?\s*/i,''), estoque_qt:v}));
    }

    const nested = [];
    for (const [k,v] of entries) {
      if (GRADE_CONTAINER_KEYS.includes(k) || Array.isArray(v) || (v && typeof v === 'object')) {
        nested.push(...normalizeGradeItem(v,parent,k));
      }
    }
    return nested;
  };

  const gradeRowsFromProducts = rows => {
    const out = [];
    for (const row of rows || []) {
      if (!row || typeof row !== 'object') continue;
      if (size(row) !== '' && stock(row) !== '') out.push(row);

      // TFRCONSULTAPRODUTO legacy response: estoque.listHelper[]
      if (row.estoque && Array.isArray(row.estoque.listHelper)) {
        row.estoque.listHelper.forEach(item => {
          if (!item || typeof item !== 'object') return;
          out.push({
            ...row,
            ...item,
            estoque: undefined,
            estoque_num: item.estoque_num,
            estoque_qtde: item.estoque_qtde ?? 0,
            produto_grade: item.produto_grade ?? row.produto_grade
          });
        });
      }

      if (Array.isArray(row.estoque_num) && (Array.isArray(row.estoque_qtde) || Array.isArray(row.estoque_qt))) {
        const qtyList = Array.isArray(row.estoque_qtde) ? row.estoque_qtde : row.estoque_qt;
        row.estoque_num.forEach((num,i)=>out.push({...row, estoque_num:num, estoque_qtde:qtyList[i] ?? 0, estoque:undefined}));
      }

      for (const key of GRADE_CONTAINER_KEYS) {
        const value = row[key];
        if (value && typeof value === 'object') {
          out.push(...normalizeGradeItem(value, {...row, estoque:undefined, estoques:undefined, grade:undefined, grades:undefined}, ''));
        }
      }
    }

    const unique = [];
    const seen = new Set();
    for (const row of out) {
      const num = String(size(row) ?? '').trim();
      const qty = n(stock(row));
      if (!num || qty === null) continue;
      const key = [productCode(row), filial(row), first(row,['produto_grade','grade_cod','grade_codigo']), color(row), num, qty].map(v=>String(v ?? '')).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push({...row, estoque_num:num, estoque_qtde:qty});
    }
    return unique.sort((a,b)=>String(size(a)).localeCompare(String(size(b)),'pt-BR',{numeric:true,sensitivity:'base'}));
  };

  const productStockTotal = row => {
    const grades = gradeRowsFromProducts([row]);
    if (grades.length) return grades.reduce((sum,g)=>sum+(n(stock(g)) || 0),0);
    const direct = n(stock(row));
    return direct;
  };
  const price = row => first(row, ['listaitem_prvenda','preco_venda','produto_prvenda','produto_preco','preco','vl_produto','valor_venda','valor']);
  const promo = row => first(row, ['listaitem_prpromo','preco_promocional','preco_promo','produto_prpromo','valor_promocional']);
  const similarity = row => first(row, ['similaridade','score','percentual','porcentagem','proximidade']);
  const filial = row => first(row, ['filial_cod','cod_filial','filial_codigo','loja_cod','loja_codigo','filial','loja']);
  const filialName = row => first(row, ['filial_fantasia','filial_nome','filial_descr','filial_descricao','loja_nome','nome_filial','fantasia']);
  const rowsForFilial = (rows, activeFilial='') => {
    const wanted = String(activeFilial || '').trim();
    if (!wanted) return rows || [];
    const list = rows || [];
    const explicit = list.filter(row => String(filial(row) || '').trim() !== '');
    // Se a API identifica as filiais, nunca mistura estoque de outra loja.
    if (explicit.length) return list.filter(row => String(filial(row) || '').trim() === wanted);
    // Quando a rota /produto já veio filtrada por filial e não repete filial_cod em cada linha, preserva o retorno.
    return list;
  };


window.HTNConsultaData={gradeRowsFromProducts,rowsOrOne,productCode,barcode,description,brand,model,line,color,size,stock,price,promo,filial,filialName,rowsForFilial,productStockTotal};
})();
