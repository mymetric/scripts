# VTEX One Tag

Coleta o funil da loja VTEX e manda ao Spark no mesmo formato do `shopify_onetag`. A compra continua saindo pelo pedido, no servidor.

Tag HTML personalizada no GTM, em All Pages, trocando só o slug:

```html
<script>
(function () {
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://cdn.jsdelivr.net/gh/mymetric/scripts@main/vtex_onetag/main.js';
  s.onload = function () { mymetric_onetag_vtex_init('SLUG'); };
  document.head.appendChild(s);
})();
</script>
```

| Evento | Quando |
| --- | --- |
| `page_viewed` | cada página (inclusive troca sem recarregar) |
| `product_viewed` | página de produto (`/{produto}/p`), com preço da API do catálogo |
| `product_added_to_cart` | mensagem `vtex:addToCart` no VTEX IO; nas outras vitrines, `add_to_cart` do dataLayer |
| `checkout_started` | saída do carrinho para os dados, uma vez por carrinho |
| `payment_info_submitted` | chegada na etapa de pagamento, uma vez por carrinho |

`mymetric_onetag_vtex_init(slug, { debug: true })` mostra os eventos no console.

`{ carrinhoInteiro: true }` é para loja cujo aviso traz o carrinho inteiro ou só parte dele (Savegnago): o aviso vira só o gatilho, e a conta é o carrinho real (`/api/checkout/pub/orderForm`) menos a última foto dele.

`{ checkoutPorCima: true }` é para loja com checkout de terceiro aberto por cima do carrinho (Compra Rápida, na Tonielque): lê as etapas do dataLayer (`begin_checkout`, `add_payment_info`).
