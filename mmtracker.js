function mymetric_tracker(domain, measurementId, useJQuery = false) {

    function set_cookie(name, value, days, domain) {
        var expires = "";
        if (days) {
            var date = new Date();
            date.setTime(date.getTime() + (days * 24 * 60 * 60 * 1000));
            expires = "; expires=" + date.toUTCString();
        }
        document.cookie = name + "=" + (value || "") + expires + "; domain=." + domain + "; path=/";
    }

    // Função para ler parâmetros da URL e gravar cookies
    function processUrlParameters() {
        var urlParams = new URLSearchParams(window.location.search);
        var parametersToTrack = ['ttclid', 'msclkid'];
        
        parametersToTrack.forEach(function(param) {
            var value = urlParams.get(param);
            if (value) {
                // Grava o cookie com o valor da URL
                set_cookie('_' + param, value, 365, domain);
                console.log('Cookie gravado:', '_' + param, '=', value);
            }
        });
    }

    // Click id da Taboola (?tblci=). Persiste 30 dias, a janela de clique
    // padrao do Realize, e vai no mm_tracker para o Spark mandar a compra no
    // postback S2S (parametro click-id). O valor nao pode ser alterado.
    function capture_tblci(domain) {
        try {
            // Ordem: ?tblci= da campanha; se vier a macro sem trocar ({click_id}),
            // usa o id que a Taboola sempre poe no hash (#tblci<id>).
            var ok = function (x) { return x && !/[{}%]/.test(x) ? x : null; };
            var m = window.location.search.match(/[?&]tblci=([^&#]*)/);
            var h = window.location.hash.match(/tblci=?([A-Za-z0-9_-]{10,})/);
            var v = null;
            try { v = ok(m && decodeURIComponent(m[1])); } catch (e2) {}
            v = v || ok(h && h[1]);
            if (v) {
                set_cookie("_tblci", v, 30, domain);
                return v;
            }
        } catch (e) {}
        var c = getCookie("_tblci");
        return c && !/[{}%]/.test(c) ? c : null;
    }

    // Executa a leitura da URL e gravação de cookies imediatamente
    processUrlParameters();
    var tblci = capture_tblci(domain);

    if (typeof window.gtag !== 'function') {
        window.dataLayer = window.dataLayer || [];
        window.gtag = function () { dataLayer.push(arguments); };
    
        var script = document.createElement('script');
        script.async = true;
        script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
        script.onload = function () {
            gtag('js', new Date());
            gtag('config', measurementId);
        };
        document.head.appendChild(script);
    }
    
    function fetchGtagFields(measurementId) {
        function gtag(command, measurementId, field, callback) {
            if (typeof window.gtag === 'function') {
                window.gtag(command, measurementId, field, callback);
            } else {
                console.error('gtag não está definido');
                callback(null);
            }
        }

        let fields = ['client_id', 'session_id', 'gclid'];
        const dataObj = {};

        return new Promise((resolve) => {
            function gtagGet() {
                gtag('get', measurementId, fields[0], val => {
                    dataObj[fields[0]] = val;
                    fields.shift();
                    if (fields.length) {
                        gtagGet();
                    } else {
                        resolve(dataObj);
                    }
                });
            }

            if (fields.length) {
                gtagGet();
            } else {
                resolve(dataObj);
            }
        });
    }

    function getCookie(name) {
        var value = "; " + document.cookie;
        var parts = value.split("; " + name + "=");
        if (parts.length === 2) return parts.pop().split(";").shift();
    }

    function getParameterByName(name) {
        name = name.replace(/[\[]/, "\\[").replace(/[\]]/, "\\]");
        var regex = new RegExp("[\\?&]" + name + "=([^&#]*)"),
            results = regex.exec(location.search);
        return results === null ? null : decodeURIComponent(results[1].replace(/\+/g, " "));
    }

    fetchGtagFields(measurementId).then(dataObj => {
        console.log('Dados obtidos:', dataObj);
        var client_id = dataObj.client_id;
        var session_id = dataObj.session_id;

        // Check if client_id and session_id are not null before proceeding
        if (client_id !== null && session_id !== null) {
            var cookies = {
                client_id: client_id,
                session_id: session_id,
                fbp: getCookie("_fbp"),
                fbc: getCookie("_fbc"),
                gclid: getCookie("_gcl_aw"),
                ttclid: getCookie("_ttclid"),
                tblci: tblci,
                ua: btoa(navigator.userAgent)
            };

            var cookiesJson = JSON.stringify(cookies);
            set_cookie("mm_tracker", cookiesJson, 365, domain);
            updateCart(cookiesJson);
        } else {
            console.log('Skipping mm_tracker cookie creation: client_id or session_id is null');
            updateCart(null); // Still call updateCart but with null value
        }
    });

    function updateCart(cookiesJson) {
        if (useJQuery && typeof jQuery !== 'undefined') {
            // Modo jQuery
            $.getJSON('/cart.js')
                .done(function(cart) {
                    var existingAttributes = cart.attributes || {};
                    var mmData = cookiesJson || getCookie("mm_tracker");
                    if (domain.includes('orthocrin')) {
                        mmData = mmData.replace(/:/g, ';');
                    }

                    var updatedAttributes = {
                        ...existingAttributes,
                        mm_tracker: mmData
                    };

                    $.ajax({
                        url: '/cart/update.js',
                        type: 'POST',
                        contentType: 'application/json',
                        data: JSON.stringify({ attributes: updatedAttributes }),
                        success: function(data) {
                            console.log('Cart updated successfully (jQuery):', data);
                        },
                        error: function(xhr, status, error) {
                            console.error('Error updating cart (jQuery):', error);
                        }
                    });
                })
                .fail(function(error) {
                    console.error('Error fetching cart (jQuery):', error);
                });
        } else {
            // Modo Fetch nativo
            fetch('/cart.js')
                .then(response => response.json())
                .then(cart => {
                    var existingAttributes = cart.attributes || {};
                    var mmData = cookiesJson || getCookie("mm_tracker");
                    if (domain.includes('orthocrin')) {
                        mmData = mmData.replace(/:/g, ';');
                    }

                    var updatedAttributes = {
                        ...existingAttributes,
                        mm_tracker: mmData
                    };

                    return fetch('/cart/update.js', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ attributes: updatedAttributes })
                    });
                })
                .then(response => response.json())
                .then(data => {
                    console.log('Cart updated successfully (fetch):', data);
                })
                .catch(error => {
                    console.error('Error updating cart (fetch):', error);
                });
        }
        console.log("====================");
    }
}

