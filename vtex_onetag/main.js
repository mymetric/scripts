/**
 * MyMetric One Tag para VTEX: coleta o funil da loja e manda para o Spark no mesmo formato do
 * shopify_onetag ({slug}_customer_events), para o Spark ler as duas plataformas do mesmo jeito.
 *
 * Eventos: page_viewed, product_viewed, product_added_to_cart, checkout_started, payment_info_submitted.
 * A compra NÃO sai daqui: ela já vai pelo pedido, no servidor.
 *
 * Só LÊ cookies, não grava nenhum, e não manda e-mail, telefone, nome nem endereço.
 * Nunca pode quebrar a loja: tudo roda dentro de try/catch e nada bloqueia a página.
 *
 * Cobertura: VTEX IO (Store Framework) e vitrine própria sobre a VTEX (ex.: Deco), com o checkout
 * padrão. O product_added_to_cart vem da mensagem vtex:addToCart no IO e, nas outras, do evento
 * add_to_cart (formato GA4) que a loja põe no dataLayer.
 */
(function (w, d) {
  'use strict';
  if (w.mymetric_onetag_vtex_init) return;

  var slug, endpoint, debug, carrinhoInteiro, checkoutPorCima;
  var carrinhoAtual = null;
  var ultimaPagina = null;
  var ultimoAdd = {};

  function log() {
    if (debug) try { console.log.apply(console, ['[MyMetric One Tag VTEX]'].concat([].slice.call(arguments))); } catch (e) { /* sem console */ }
  }
  function seguro(fn) {
    return function () {
      try { return fn.apply(this, arguments); } catch (e) { log('erro', e); }
    };
  }

  function cookie(nome) {
    var m = ('; ' + d.cookie).split('; ' + nome + '=');
    return m.length > 1 ? m[1].split(';')[0] : null;
  }
  // O mm_tracker é JSON, puro, com encodeURIComponent ou em base64, conforme o init do tracker.
  function mmTracker() {
    var v = cookie('mm_tracker');
    if (!v) return null;
    var formas = [
      function () { return JSON.parse(v); },
      function () { return JSON.parse(decodeURIComponent(v)); },
      function () { return JSON.parse(atob(decodeURIComponent(v))); },
      function () { return JSON.parse(decodeURIComponent(atob(decodeURIComponent(v)))); }
    ];
    for (var i = 0; i < formas.length; i++) {
      try { var o = formas[i](); if (o && typeof o === 'object') return o; } catch (e) { /* tenta a próxima */ }
    }
    return null;
  }
  // Nos primeiros instantes da visita os cookies ainda não existem: espera até 2 s por eles.
  function comCookies(fn) {
    var n = 0;
    (function tenta() {
      if ((cookie('mm_tracker') && cookie('_fbp')) || ++n > 10) return fn();
      setTimeout(tenta, 200);
    })();
  }

  function uuid() {
    if (w.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  function enviar(nome, data) {
    // Fotografa a página agora: com a espera dos cookies, a pessoa pode já ter mudado de tela.
    var evento = {
      customer: slug,
      platform: 'vtex',
      shopify_event_name: nome, // nome da coluna que o Spark já lê; vale para as duas plataformas
      event_id: 'vt-' + uuid(),
      timestamp: new Date().toISOString(),
      context: {
        document: { location: { href: w.location.href }, referrer: d.referrer, title: d.title },
        navigator: { language: navigator.language, userAgent: navigator.userAgent }
      },
      data: data || {}
    };
    comCookies(seguro(function () {
      evento.mm_tracker = mmTracker();
      evento.mm_fid = cookie('mm_fid');
      evento.mm_cid = cookie('mm_cid');
      evento.fbp = cookie('_fbp');
      evento.fbc = cookie('_fbc');
      log(nome, evento);
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(evento),
        keepalive: true // sai mesmo se a pessoa trocar de página logo depois
      }).catch(function (e) { log('envio falhou', e); });
    }));
  }

  function dinheiro(v) { return { amount: v, currencyCode: 'BRL' }; }

  // ---------- Página e produto ----------
  function produtoVisto(slugProduto) {
    fetch('/api/catalog_system/pub/products/search/' + slugProduto + '/p')
      .then(function (r) { return r.json(); })
      .then(seguro(function (lista) {
        var p = lista && lista[0];
        if (!p) return;
        var pedido = new URLSearchParams(w.location.search).get('skuId');
        function oferta(i) { return ((i.sellers || [])[0] || {}).commertialOffer || {}; }
        var item = p.items.filter(function (i) { return i.itemId === pedido; })[0] ||
          p.items.filter(function (i) { return oferta(i).AvailableQuantity > 0; })[0] || p.items[0];
        enviar('product_viewed', {
          productVariant: {
            id: item.itemId,
            sku: item.itemId,
            title: item.name,
            price: dinheiro(oferta(item).Price),
            product: { id: p.productId, title: p.productName, vendor: p.brand, url: w.location.pathname }
          }
        });
      }))
      .catch(function (e) { log('produto não lido', e); });
  }

  function pagina() {
    if (w.location.pathname === ultimaPagina) return; // o checkout muda só o #
    ultimaPagina = w.location.pathname;
    enviar('page_viewed', {});
    var m = ultimaPagina.match(/^\/([^/]+)\/p\/?$/);
    if (m) produtoVisto(m[1]);
  }

  // ---------- Carrinho ----------
  function adicionou(i) {
    // A loja às vezes repete o aviso do mesmo clique.
    var agora = Date.now();
    if (!carrinhoInteiro && agora - (ultimoAdd[i.sku] || 0) < 1000) return; // conferir já tira a repetição
    ultimoAdd[i.sku] = agora;
    enviar('product_added_to_cart', {
      cartLine: {
        quantity: i.qtd,
        cost: { totalAmount: dinheiro(Math.round(i.preco * i.qtd * 100) / 100) },
        merchandise: { id: i.sku, sku: i.sku, price: dinheiro(i.preco), product: { id: i.produto, title: i.nome, vendor: i.marca } }
      }
    });
  }
  // Há loja (ex.: Savegnago) cujo aviso não serve para contar: ora traz o carrinho inteiro, ora só parte
  // dele. Nela o aviso é só o gatilho: a conta é o carrinho real de agora menos a última foto dele.
  // A foto fica no localStorage, para valer entre abas.
  var FOTO = 'mm_ot_foto';
  var conferencia = 0;
  function lerJson(chave) {
    try { return JSON.parse(w.localStorage.getItem(chave)); } catch (e) { return null; }
  }
  function lerFoto() { return lerJson(FOTO) || carrinhoAtual; }
  function guardarFoto(foto) {
    carrinhoAtual = foto;
    try { w.localStorage.setItem(FOTO, JSON.stringify(foto)); } catch (e) { /* fica só na memória */ }
  }
  function fotografar(id, items) {
    var q = {};
    (items || []).forEach(function (i) { if (!i.isGift) q[i.id] = (q[i.id] || 0) + (Number(i.quantity) || 0); });
    return { id: id, q: q };
  }
  // Ao abrir a página, a foto parte do carrinho que a própria loja guarda no navegador: o que já estava
  // lá antes da visita não é adição.
  function prepararFoto() {
    var foto = lerFoto(), loja = lerJson('orderform');
    if (loja && loja.id && loja.items && (!foto || foto.id !== loja.id)) guardarFoto(foto = fotografar(loja.id, loja.items));
    if (foto && foto.pendente) agendarConferencia(null);
  }
  function agendarConferencia(avisados) {
    var vez = ++conferencia, foto = lerFoto();
    if (foto && avisados) { foto.pendente = 1; guardarFoto(foto); } // se a página fechar antes, a próxima confere
    // A loja avisa antes de o carrinho chegar ao servidor: confere logo e de novo depois.
    [1500, 5000].forEach(function (ms) {
      setTimeout(seguro(function () { if (vez === conferencia) conferir(vez, avisados, ms === 5000); }), ms);
    });
  }
  function conferir(vez, avisados, ultima) {
    fetch('/api/checkout/pub/orderForm', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(seguro(function (of) {
        if (vez !== conferencia || !of || !of.orderFormId || !of.items) return; // chegou outro aviso: vale a dele
        var antes = lerFoto(), agora = fotografar(of.orderFormId, of.items), novos = {};
        if (antes && antes.id === agora.id) {
          Object.keys(agora.q).forEach(function (sku) {
            var mais = agora.q[sku] - (antes.q[sku] || 0);
            if (mais > 0) novos[sku] = mais;
          });
        } else if (avisados && avisados.length) {
          // Sem foto deste carrinho não dá para comparar: o item recém-adicionado é o último do aviso.
          var sku = String(avisados[avisados.length - 1].skuId);
          if (agora.q[sku]) novos[sku] = 1;
        }
        if (!ultima) agora.pendente = 1;
        guardarFoto(agora);
        of.items.forEach(function (i) {
          if (i.isGift || !novos[i.id]) return;
          adicionou({
            sku: i.id, produto: i.productId, nome: i.name, marca: (i.additionalInfo || {}).brandName,
            preco: (i.sellingPrice != null ? i.sellingPrice : i.price) / 100, qtd: novos[i.id]
          });
          delete novos[i.id];
        });
      }))
      .catch(function (e) { log('carrinho não lido', e); });
  }
  function mensagem(e) {
    var m = e.data;
    if (e.source !== w || !m) return;
    if (carrinhoInteiro) {
      if (m.eventName === 'vtex:addToCart' || m.eventName === 'vtex:removeFromCart') {
        agendarConferencia(m.eventName === 'vtex:addToCart' ? m.items || [] : []);
      }
      return;
    }
    if (m.eventName !== 'vtex:addToCart' || !m.items) return;
    m.items.forEach(function (i) {
      var bruto = i.sellingPrice != null ? i.sellingPrice : i.price;
      adicionou({ sku: i.skuId, produto: i.productId, nome: i.name, marca: i.brand, preco: i.priceIsInt ? bruto / 100 : bruto, qtd: i.quantity || 1 });
    });
  }

  // Fora do IO: só lê o dataLayer, sem trocar o push, para não interferir no GTM da loja.
  var lidos = typeof WeakSet === 'function' ? new WeakSet() : null;
  function dataLayerNovo() {
    if (w.__RUNTIME__ || !lidos || !Array.isArray(w.dataLayer)) return;
    w.dataLayer.slice(-60).forEach(seguro(function (e) {
      if (!e || typeof e !== 'object' || lidos.has(e)) return;
      lidos.add(e);
      if (e.event !== 'add_to_cart' || !e.ecommerce || !Array.isArray(e.ecommerce.items)) return;
      e.ecommerce.items.forEach(function (i) {
        var sku = String(i.item_id);
        adicionou({ sku: sku, produto: String(i.item_group_id || sku), nome: i.item_name, marca: i.item_brand, preco: Number(i.price), qtd: Number(i.quantity) || 1 });
      });
    }));
  }

  // ---------- Checkout ----------
  function umaVez(chave) {
    try {
      if (sessionStorage.getItem(chave)) return false;
      sessionStorage.setItem(chave, '1');
    } catch (e) { /* sem sessionStorage: melhor repetir do que perder */ }
    return true;
  }
  // Checkout de terceiro que abre por cima do carrinho (ex.: Compra Rápida, na Tonielque): o endereço
  // fica em #/cart, e as etapas só aparecem no dataLayer.
  function passoDoDataLayer() {
    var passo = '';
    (Array.isArray(w.dataLayer) ? w.dataLayer : []).forEach(function (e) {
      if (!e) return;
      if (e.event === 'add_payment_info') passo = 'payment';
      else if (e.event === 'begin_checkout' && !passo) passo = 'begin';
    });
    return passo;
  }
  function checkout(tentativa) {
    if (!/^\/checkout\/?$/.test(w.location.pathname)) return;
    var passo = w.location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
    if (checkoutPorCima && passo !== 'payment') passo = passoDoDataLayer() || passo;
    if (!passo || passo === 'cart') return;
    var of = w.vtexjs && w.vtexjs.checkout && w.vtexjs.checkout.orderForm;
    if (!of || !of.items || !of.items.length) {
      if (tentativa < 20) setTimeout(seguro(function () { checkout(tentativa + 1); }), 500);
      return;
    }
    var dados = {
      checkout: {
        token: of.orderFormId,
        currencyCode: (of.storePreferencesData && of.storePreferencesData.currencyCode) || 'BRL',
        totalPrice: dinheiro(of.value / 100),
        lineItems: of.items.map(function (i) {
          return {
            id: i.id,
            title: i.name,
            quantity: i.quantity,
            variant: { id: i.id, sku: i.id, price: dinheiro((i.sellingPrice != null ? i.sellingPrice : i.price) / 100), product: { id: i.productId } }
          };
        })
      }
    };
    if (umaVez('mm_ot_checkout_' + of.orderFormId)) enviar('checkout_started', dados);
    // A VTEX não avisa "pagamento enviado" antes do pedido; vale a chegada na etapa de pagamento.
    if (passo === 'payment' && umaVez('mm_ot_payment_' + of.orderFormId)) enviar('payment_info_submitted', dados);
  }

  w.mymetric_onetag_vtex_init = function (cliente, opcoes) {
    if (slug || !cliente) return;
    slug = cliente;
    debug = !!(opcoes && opcoes.debug);
    carrinhoInteiro = !!(opcoes && opcoes.carrinhoInteiro);
    checkoutPorCima = !!(opcoes && opcoes.checkoutPorCima);
    endpoint = (opcoes && opcoes.endpoint) || 'https://events.mymetric.app/posts?event_name=' + cliente + '_customer_events';

    var mudou = seguro(function () { pagina(); checkout(0); });
    if (carrinhoInteiro) seguro(prepararFoto)();
    w.addEventListener('message', seguro(mensagem));
    w.addEventListener('hashchange', mudou);
    w.addEventListener('popstate', mudou);
    // A loja IO troca de página sem recarregar. Olhar o endereço evita mexer no history da loja.
    setInterval(mudou, 1000);
    setInterval(seguro(dataLayerNovo), 300);
    w.addEventListener('pagehide', seguro(dataLayerNovo));
    mudou();
  };
})(window, document);
