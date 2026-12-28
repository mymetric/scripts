function getCookie(name) {
    const value = "; " + document.cookie;
    const parts = value.split("; " + name + "=");
    if (parts.length === 2) return parts.pop().split(";").shift();
    return null;
  }
  
  function setCookie(name, value, days, domain) {
    let expires = "";
    if (days) {
      const date = new Date();
      date.setTime(date.getTime() + days * 24 * 60 * 60 * 1000);
      expires = "; expires=" + date.toUTCString();
    }
    // 12/12/2026: há loja configurada com "https://loja.com.br/" no domínio; o
    // navegador rejeita "domain=.https://..." e o cookie nunca grava.
    domain = String(domain || "").replace(/^https?:\/\//, "").replace(/[\/:].*$/, "");
    const cookieStr = `${name}=${value || ""}${expires}; domain=.${domain}; path=/`;
    document.cookie = cookieStr;
    console.log("[mm_tracker] Cookie set:", cookieStr);
  }
  
  function getUrlParameter(name) {
    return new URLSearchParams(window.location.search).get(name);
  }
  
  function extractClientIdFromGaCookie() {
    const ga = getCookie('_ga'); // ex: GA1.1.123456789.987654321
    if (!ga) return null;
    const parts = ga.split('.');
    if (parts.length === 4) {
      return `${parts[2]}.${parts[3]}`;
    }
    return null;
  }
  
  function extractSessionIdFromGaCookie() {
    const cookieEntry = Object.entries(document.cookie.split('; ').reduce((acc, c) => {
      const [k, v] = c.split('=');
      acc[k] = v;
      return acc;
    }, {})).find(([k]) => k.startsWith('_ga_') && k !== '_ga');
  
    if (!cookieEntry) return null;
  
    const cookieValue = decodeURIComponent(cookieEntry[1] || '');
  
    // Exemplo: GS2.1.s1751840343$o25$g1$t1751841408$j60$l0$h674897968
    const match = cookieValue.match(/\$t(\d{10})/);
    if (match && match[1]) {
      return match[1]; // session_id como timestamp UNIX
    }
  
    return null;
  }
  
  function mymetric_tracker(domain, measurementId) {
    console.log("[mm_tracker] Iniciando rastreamento");
  
    // oppref = click id do ChatGPT Ads (OpenAI). Chega como parametro na
    // landing e some na navegacao, entao vira cookie proprio como os outros.
    const trackedParams = ["ttclid", "msclkid", "oppref", "tblci"];
    trackedParams.forEach(param => {
      const value = getUrlParameter(param);
      if (value) {
        setCookie("_" + param, value, 365, domain);
      }
    });
  
    if (typeof window.gtag !== "function") {
      console.log("[mm_tracker] gtag ausente, carregando...");
  
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () {
        window.dataLayer.push(arguments);
      };
  
      const script = document.createElement("script");
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  
      script.onload = () => {
        console.log("[mm_tracker] gtag carregado");
        gtag("js", new Date());
        gtag("config", measurementId, { send_page_view: false });
        continueTracking();
      };
  
      script.onerror = () => {
        console.warn("[mm_tracker] Falha ao carregar gtag.js");
        fallbackTracking(); // usa cookies mesmo assim
      };
  
      document.head.appendChild(script);
  
      setTimeout(() => {
        if (typeof gtag === "function") {
          console.log("[mm_tracker] gtag disponível após fallback, continuando");
          continueTracking();
        } else {
          console.warn("[mm_tracker] Timeout: gtag não disponível após 3s");
          fallbackTracking();
        }
      }, 3000);
    } else {
      console.log("[mm_tracker] gtag já presente, continuando...");
      continueTracking();
    }
  
    function continueTracking() {
      fetchGtagFields(measurementId).then(data => {
        if (!data?.client_id) {
          console.warn("[mm_tracker] gtag.get falhou, usando fallback via cookie _ga");
          return fallbackTracking();
        }
        buildAndStoreTracker(data.client_id, data.session_id);
      });
    }
  
    function fallbackTracking() {
      const clientId = extractClientIdFromGaCookie();
      const sessionId = extractSessionIdFromGaCookie();
      if (!clientId) {
        console.warn("[mm_tracker] client_id indisponível até via _ga");
        return;
      }
      buildAndStoreTracker(clientId, sessionId);
    }
  
    function buildAndStoreTracker(client_id, session_id) {
      const trackerPayload = {
        client_id,
        session_id,
        fbp: getCookie("_fbp"),
        fbc: getCookie("_fbc"),
        gclid: getCookie("_gcl_aw"),
        ttclid: getCookie("_ttclid"),
        // A URL vem antes do cookie porque um clique novo tem que sobrescrever
        // o anterior. __oppref e __obref sao os cookies do proprio SDK da
        // OpenAI: servem de rede quando a pessoa entrou pelo anuncio numa
        // pagina anterior, e o __obref nao tem equivalente na URL.
        oppref: getUrlParameter("oppref") || getCookie("_oppref") || getCookie("__oppref"),
        obref: getCookie("__obref"),
        // Click id da Taboola, para o postback S2S do Spark.
        tblci: getUrlParameter("tblci") || getCookie("_tblci"),
        ua: btoa(navigator.userAgent)
      };
  
      setCookie("mm_tracker", JSON.stringify(trackerPayload), 365, domain);
      console.log("[mm_tracker] Cookie 'mm_tracker_' gravado com:", trackerPayload);
      sessionPing(client_id, session_id);
    }

    // 12/12/2026 (Perda de Cookies): no navegador in-app do Instagram/Facebook
    // no iPhone, ~5% das pessoas gravam o _ga mas nenhum hit chega ao GA4 (só o
    // purchase do servidor), e o pedido fica sem sessão. Nesses navegadores
    // mandamos 1 ping por sessão para o nosso coletor com a landing; o modelo
    // usa o ping quando não há sessão no GA4.
    function sessionPing(client_id, session_id) {
      try {
        const ua = navigator.userAgent || "";
        if (!client_id || !session_id) return;
        if (!/iPhone|iPad/.test(ua) || !/Instagram|FBAN|FBAV|FB_IAB/.test(ua)) return;
        if (getCookie("mm_sp") === String(session_id) || window.__mm_sp === String(session_id)) return;
        window.__mm_sp = String(session_id);
        setCookie("mm_sp", String(session_id), 1, domain);
        const sandbox = location.href.indexOf("/web-pixels@") > -1;
        // No sandbox do pixel da Shopify o document.referrer é o referrer da
        // página-mãe (instagram.com); a URL real vem do init da API do pixel.
        let ctx = null;
        try { ctx = (typeof init !== "undefined" && init.context && init.context.document) || null; } catch (e) {}
        const page = sandbox ? ((ctx && ctx.location && ctx.location.href) || null) : location.href;
        const ref = sandbox ? ((ctx && ctx.referrer) || document.referrer || null) : document.referrer;
        fetch("https://events.mymetric.app/posts?event_name=mymetric_session_ping", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            domain,
            client_id,
            session_id: String(session_id),
            page_location: page,
            referrer: ref,
            fbc: getCookie("_fbc"),
            gclid: getCookie("_gcl_aw"),
            ts: Date.now(),
            ua: btoa(ua)
          })
        }).catch(() => {});
      } catch (e) {}
    }
  
    function fetchGtagFields(measurementId) {
      return new Promise(resolve => {
        const fields = ["client_id", "session_id"];
        const result = {};
  
        function getNext() {
          const field = fields.shift();
          if (!field) return resolve(result);
  
          if (typeof gtag !== "function") {
            console.warn("[mm_tracker] gtag não disponível durante fetch");
            return resolve(null);
          }
  
          try {
            gtag("get", measurementId, field, val => {
              console.log(`[mm_tracker] ${field}:`, val);
              result[field] = val;
              getNext();
            });
          } catch (err) {
            console.error(`[mm_tracker] Erro ao obter ${field}:`, err);
            resolve(null);
          }
        }
  
        getNext();
      });
    }
  }

  function mymetric_tracker_checkout(slug, token, yampi = false) {

    // 11/12/2026 (objetivo Perda de Cookies): quem chega ao checkout antes do
    // mymetric_tracker gravar o mm_tracker (ele espera o gtag, até 3s) mandava
    // mm_tracker null e o pedido virava Perda de Cookies (22-25% dos checkouts
    // na Hot Buttered, Evoke e Allcatrazes). Sem o cookie, monta o mesmo
    // payload direto do _ga/_ga_<id> que o GA4 já gravou.
    let mm_tracker = getCookie("mm_tracker");
    if (!mm_tracker) {
      const client_id = extractClientIdFromGaCookie();
      if (client_id) {
        mm_tracker = JSON.stringify({
          client_id,
          session_id: extractSessionIdFromGaCookie(),
          fbp: getCookie("_fbp"),
          fbc: getCookie("_fbc"),
          gclid: getCookie("_gcl_aw"),
          ttclid: getCookie("_ttclid"),
          oppref: getCookie("_oppref") || getCookie("__oppref"),
          obref: getCookie("__obref"),
          tblci: getCookie("_tblci"),
          ua: btoa(navigator.userAgent),
          origem: "ga_fallback"
        });
      }
    }

    if(yampi) {
        
        var event_name = slug+"_yampi_cart_id";

        var payload = {
          cart_id: token,
          mm_tracker: mm_tracker
        };
        
    } else {
        
        var event_name = slug+"_shopify_checkout_started";

        var payload = {
          cart_id: token,
          mm_tracker: mm_tracker ? JSON.parse(mm_tracker) : null
        };

        // 28/12/2026 (Perda de Cookies): diagnóstico só na Meu Rodapé, onde o
        // checkout sem cookie dobrou em 21/12. Expira sozinho em 48h; depois
        // disso este bloco pode ser removido.
        if (!mm_tracker && slug === "meurodape" && Date.now() < Date.parse("2026-12-30T13:30:00Z")) {
          try {
            const cs = document.cookie ? document.cookie.split("; ") : [];
            payload.diag = {
              n_cookies: cs.length,
              nomes: cs.map(c => c.split("=")[0]).filter(n => /^(_ga|_fbp|_fbc|_gcl|_shopify|_y|_s|cart|mm_)/.test(n)).slice(0, 20),
              ref: (document.referrer || "").slice(0, 200),
              path: (location.pathname || "").slice(0, 120),
              gtag: typeof window.gtag === "function",
              ua: btoa(navigator.userAgent)
            };
          } catch (e) { payload.diag = { n_cookies: -1 }; }
        }
        
    }
    
    fetch("https://events.mymetric.app/posts?event_name="+event_name, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    })
    .then(res => console.log("[mm_tracker] enviado com sucesso", res.status))
    .catch(err => console.error("[mm_tracker] erro ao enviar", err));
  }
  
