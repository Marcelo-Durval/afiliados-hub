# Afiliados Hub

Painel para afiliados: **captura promoções**, monta o **post** com os dados do produto, gera o **link de afiliado** e **envia nos grupos e canais do WhatsApp** numa programação, com **cliques rastreados** e uma **equipe** com papéis.

- **Plataformas:** **Shopee** (Affiliate Open API), **Mercado Livre** (API oficial + etiqueta de afiliado — ver [Mercado Livre](#mercado-livre)). **Amazon** (Creators API + tag de associado — ver [Amazon](#amazon)).
- **Canal do WhatsApp como via principal** (grupos também funcionam): o canal entra pelo **link de convite** e já fica ativo; o número conectado precisa ser **dono ou admin** do canal.
- **WhatsApp:** pelo **WAHA Core** (gratuito, open source), rodando no mesmo `docker compose`. Formato padrão: **link com foto grande** — texto + cartão de prévia com a foto do produto em alta qualidade (`/api/send/link-custom-preview`, motores GOWS/NOWEB; o compose usa GOWS). Também dá para mandar **foto + legenda** ou **só texto** (prévia pequena, montada pelo encurtador).
- **Roda no SaaS Hub:** um projeto como os outros (`deploy/docker-compose.yml`); cada cliente/afiliado ganha sua instância isolada (próprio WhatsApp, próprias chaves e dados).

Stack: SvelteKit 5 (SPA estática) + Tailwind v4, servida pelo **PocketBase** (API, regras, hooks JS e cron) num container só, e o WAHA ao lado.

## Como funciona

```
 Shopee Open API ──(busca/consulta/gera link)──┐
                                               ▼
 painel (equipe) ──▶ PocketBase ──cron 1 min──▶ WAHA ──▶ grupos/canais do WhatsApp
                        │                                        │
                        └── /r/<código> ◀── clique de quem recebeu o post
                              (conta o clique e redireciona para o link de afiliado)
```

**Navegação:** Painel (com “Precisa da sua atenção”) · **Ofertas** (abas _Minha base_, _Buscar nas lojas_, _Relâmpago_ e _Fontes_) · **Publicação** (Programação, Categorias, Modelos de post, WhatsApp e canais) · **Automação** (Agente de IA) · **Resultados** (Relatórios, Alertas da vitrine) · **Conta** (Configurações, Equipe, Histórico). Cada loja declara o que oferece (`RECURSOS` em `lib/plataformas/index.js`: busca sem palavra, categorias da loja, comissão, vendas, nota, frete, relâmpago, conversões, Sub ID, Pix) e as telas e regras perguntam pelo recurso, não pelo nome da loja.

1. **Ofertas** chegam de três jeitos: **busca automática** (palavras-chave + desconto/comissão mínimos, a cada N horas), **busca manual** e **link colado** (`shopee.com.br/...-i.<loja>.<item>`, `/product/<loja>/<item>` ou link encurtado). Entram como **Novas** e ganham **categoria automática** pelas palavras do título.
2. **Categorias:** cada categoria (cadastro próprio, com cor, palavras para classificar sozinho e modelo de post) aponta para o **canal de destino** — normalmente um canal por categoria. A oferta é classificada automaticamente pelo título (ou na mão, direto no card) e, ao agendar, **o canal da categoria já vem marcado**; dá para selecionar várias ofertas e **agendar todas no canal de cada categoria** de uma vez. Oferta sem categoria ou categoria sem canal não é agendada (o sistema avisa o que falta). O vínculo pode ser ajustado dos dois lados: na categoria (canais de destino) ou nos **Ajustes do canal** (categorias que publicam ali). Só o dono muda para onde cada categoria vai; o editor classifica.
3. A equipe **aprova** e abre **Agendar**: ajusta descrição curta, cupom e categoria, escolhe o **texto** e os **grupos**, e o **horário** (próximo horário livre, agora ou data escolhida). A prévia mostra o post como chega no WhatsApp.
4. Ao agendar, o servidor gera **um link de afiliado por grupo** (`generateShortLink` com `subId` = grupo — as vendas ficam separadas por grupo no painel da Shopee) e um **link curto próprio** (`/r/<código>`) que vai no post.
5. O **despacho** (cron a cada minuto) envia um post por vez: em grupo simula "digitando…" (canal publica direto), envio com prévia de link, **pausa aleatória** entre envios. Falhou? Tenta de novo em 5 min (até 3 vezes). WhatsApp desconectado por mais de 3 h? O post atrasado vira erro em vez de sair fora de hora.
6. Cada clique em `/r/<código>` é contado (por oferta, grupo e dia) e redireciona para o link de afiliado. **Robôs de prévia** (WhatsApp, Telegram…) recebem título/foto/preço e **não contam** clique.

### Texto do post: dois modos

- **Modelo pronto (padrão, sem IA, custo zero):** textos com campos `{titulo} {descricao_curta} {preco} {preco_de} {preco_pix} {desconto} {cupom} {parcelamento} {pagamento} {loja} {loja_oficial} {plataforma} {vendas} {avaliacao} {link}`. **Linha com campo vazio some** (ex.: sem cupom, a linha do cupom não aparece; `✅ {loja_oficial}` só aparece quando a loja é oficial); `[[ … ]]` some só o trecho (ex.: `por {preco}[[ (ou *{parcelamento}*)]]`) e `[[a||b]]` usa a primeira opção completa (ex.: `[[Parcele em {parcelamento}||Por {preco_pix} no Pix||Por {preco}]]`). **Preço no Pix:** a API da Shopee só traz o preço normal (o do cartão), não o "no Pix" do app; em Configurações → Preço parcelado e Pix, o % de desconto do Pix gera `{preco_pix}` (ex.: 5% → R$ 105,19 vira R$ 99,94). Sem o %, `{preco_pix}` fica vazio. Já vêm os 6 modelos do afiliado (Baixou muito, Achado relâmpago, Garimpo do dia, Alerta de oferta, Praticidade no dia a dia, Campeão de vendas) e o padrão **Sortear entre todos**. Parcelamento (nº de parcelas, sem juros) é informado na oferta ao agendar. Cada modelo pode ter **várias variações** — uma é sorteada a cada envio (mensagens menos repetidas). Escolha do modelo: o do agendamento → o do canal/grupo → o da categoria → o padrão. O link sempre vai no post, mesmo que o modelo esqueça o `{link}`.
- **Editar texto:** parte do modelo e edita livremente (os campos continuam funcionando).
- **Gerar com IA (Claude, Gemini, ChatGPT ou OpenRouter, opcional, só manual):** botão no agendamento e opção no agendamento em lote. A IA escreve com os campos (`{preco}`, `{cupom}`, `{link}`…), então preço, cupom e link são sempre os reais; o texto fica guardado na oferta (reaproveitado), há teto mensal e, se a IA falhar, vale o modelo pronto. O **modo automático nunca usa IA**. Em Configurações → Textos e IA escolha a IA: **Claude** (chave do console.anthropic.com; Opus 5.5 padrão, Sonnet 5.5 e Haiku 5.5 mais baratos) , **Google Gemini** (chave do aistudio.google.com; padrão `gemini-flash-latest`) ou **ChatGPT** (API da OpenAI, chave do platform.openai.com com crédito em Billing — a assinatura do ChatGPT Plus não vale para a API; padrão **automático**: o modelo “mini” mais recente liberado para a chave, conferido uma vez por dia, pela API Responses) ou **OpenRouter** (chave do openrouter.ai; uma chave só para GPT, Claude, Gemini, Llama, DeepSeek etc., inclusive os modelos gratuitos `:free`; padrão `openrouter/auto`, que deixa o OpenRouter escolher). No Gemini, no ChatGPT e no OpenRouter o botão **Carregar modelos da conta** lista os modelos de texto liberados para a chave. As chaves ficam guardadas só no servidor, e o tom de voz vale para todas. Plano: `PLANO_IA=0` desliga.

### Vendas, preço, modo automático e avisos

- **Link de afiliado visível:** na Programação cada post mostra o link de afiliado da Shopee (e o link curto com os cliques), com botão de copiar.
- **Compras fechadas:** o relatório de conversões da Shopee (`conversionReport`) é lido a cada 2 horas (últimos 30 dias) e no botão _Atualizar vendas_. Cada venda é ligada ao **canal** pelo Sub ID que o próprio sistema põe no link e à **oferta** pelo item. Relatórios mostram vendas, comissão estimada, valor vendido e conversão por canal, e os produtos que mais renderam. Canceladas não entram na soma.
- **Histórico de preço:** cada mudança de preço vinda da Shopee é guardada (`precos`, 180 dias). A oferta mostra **📉 caiu X%** e **menor preço em 30 dias**; dá para filtrar "Só quedas" e ordenar por maior queda.
- **Modo automático (opcional):** depois de cada busca automática, ofertas com categoria com canal e acima dos filtros (desconto, comissão, "só se o preço caiu") entram sozinhas na fila do canal da categoria, respeitando janela, intervalo, trava de duplicata e um **máximo por canal por dia**. No histórico aparecem como "Modo automático agendou".
- **Avisos no celular (ntfy):** WhatsApp caiu/voltou (checado a cada 5 min, só na mudança), post que não saiu depois de 3 tentativas (ou expirou com o WhatsApp fora), busca automática com erro e vendas novas. Tópico com botão "gerar" (nome difícil), token opcional guardado só no servidor e botão de teste.

### Agente de IA (operador da fila)

Menu **Agente de IA**. Ligado, ele roda a cada _N_ horas (e antes, se algum canal ficar quase sem fila) e:

1. **Diagnostica** até quando a fila de cada canal está coberta; se todos têm post para a meta (ex.: 12h), para aí sem gastar IA.
2. **Confere o estoque** da base para cada canal com falta (categorias do canal, desconto/comissão mínimos, sem repetir no canal por _X_ dias; ofertas nunca postadas primeiro).
3. **Busca nas lojas** se o estoque não basta: a IA escolhe as palavras-chave de cada categoria (até o máximo de buscas).
4. **Categoriza** as ofertas novas sem categoria.
5. **Escolhe e agenda**: a IA ordena as candidatas de cada canal seguindo as **instruções do afiliado** (texto livre) e o agente agenda no próximo horário livre até cobrir a meta, respeitando janela, intervalo, limite diário e trava de duplicata. Opcional: texto de cada post com IA.

O agente usa a IA configurada em Configurações e pode ter **modelo próprio** (campo “Modelo do agente”, do mesmo provedor): assim as legendas ficam num modelo barato e as decisões num mais forte. Vazio = o mesmo das legendas.

Sem chave de IA (ou se a IA falhar) segue pelas regras (palavras da categoria, categoria automática e nota). Cada execução fica no **diário** com o passo a passo; **Simular agora** mostra o que faria sem gravar nada. Se não conseguir cobrir a meta, avisa no ntfy. Enquanto ligado, substitui a busca automática e o modo automático. Plano: `PLANO_AGENTE=0` desliga.

### IA pessoal (Claude, ChatGPT, Gemini)

Menu **IA pessoal**. Cada usuário cria um **token** (mostrado uma vez; no banco fica só o hash) e liga a própria IA ao sistema para operar conversando: “busca air fryer com 40% de desconto”, “categoriza as sem categoria”, “agenda essas 3 para hoje à noite”, “cancela o post da TV”.

- **Claude** (claude.ai, app, Desktop) e **ChatGPT** (conector no modo desenvolvedor): conector personalizado com o endereço `https://<app>/mcp/<token>`.
- **ChatGPT — GPT personalizado**: Ações → importar `https://<app>/api/ia/openapi.json`, autenticação _Chave de API → Bearer_.
- **Gemini CLI / Claude Code / outros clientes MCP**: `https://<app>/mcp` com o cabeçalho `Authorization: Bearer <token>`.
- **REST** (n8n, Make, scripts): `POST /api/ia/<ferramenta>` com o mesmo cabeçalho.

Ferramentas: `resumo`, `listar_categorias`, `listar_canais`, `listar_modelos`, `listar_ofertas`, `ver_oferta`, `buscar_nas_lojas`, `importar_link`, `categorizar`, `mudar_status_oferta`, `previa_post`, `agendar`, `agendar_varias`, `ver_fila` e `acao_post` (cancelar, enviar agora, reagendar, editar texto). A IA age **como o dono do token** (perfil analista só consulta) e o que ela faz entra no histórico. Revogar o token corta o acesso na hora. Servidor MCP em HTTP simples (JSON, sem SSE). Plano: `PLANO_API=0` desliga.

### Mercado Livre

- **Dados pela API oficial**, que desde 2025 exige token em tudo. O afiliado cria uma aplicação em [developers.mercadolivre.com.br](https://developers.mercadolivre.com.br/devcenter) com a URI de redirect `https://SEU-DOMINIO/api/app/ml/callback`, cola o App ID e o Secret Key em Configurações → Mercado Livre e clica em **Conectar conta** (OAuth). O token (6 h) se renova sozinho.
- **Link de afiliado:** o Programa de Afiliados não tem API. Todo link gerado no Gerador de links leva a etiqueta da conta (`matt_word` e `matt_tool`). Basta colar **um** link gerado lá em “Etiqueta” (`meli.la/…` ou completo): o sistema guarda a etiqueta e monta o link de qualquer produto. Não há Sub ID por canal, e as vendas ficam só no portal do ML (os cliques continuam contados pelo encurtador).
- **Colar link:** anúncio (`produto.mercadolivre.com.br/MLB-…`), produto de catálogo (`/p/MLB…`, com o anúncio escolhido quando houver) e links curtos. O preço é o promocional vigente (`/items/{id}/sale_price`). Vêm título, foto, preço “de/por”, loja, loja oficial e frete grátis.
- **Busca:** a busca pública de anúncios (`/sites/MLB/search`) está bloqueada pelo ML (403) até para apps com token, então a busca usa o **catálogo** (`/products/search`) com o preço do anúncio ganhador. Precisa de palavra-chave e traz até 20 por página. Também pode entrar na **busca automática** (Configurações → Mercado Livre).
- **O ML não informa comissão, vendas nem nota:** os filtros desses três não barram ofertas do ML, e o modo automático ignora a comissão mínima para elas.
- Também funciona em **Fontes** (links do ML nos canais seguidos), na **conferência de preço antes de enviar** e nos **alertas da vitrine**.

### Amazon

- **Dados pela Creators API**, a API oficial do Associados que substituiu a PA-API 5 (desligada em 2026). Em Associates Central → Ferramentas → Creators API o afiliado cria uma credencial e cola em Configurações → Amazon: **Credential ID**, **Secret** (guardado só no servidor), **versão da credencial** (3.x usa Login with Amazon; 2.x, Cognito; o Brasil fica nas Américas, 3.1 ou 2.1) e a **tag de associado** (`…-20`). O token (1 h) é renovado sozinho.
- **Acesso:** a Amazon só libera a API para contas com vendas qualificadas recentes. Sem isso a API responde `InvalidAssociate` e a tela explica.
- **Colar link:** `/dp/`, `/gp/product/` e links curtos (`amzn.to`, `a.co`). Vêm título, foto, preço da oferta vencedora (buy box), preço "de", desconto, nota, vendedor ("vendido pela Amazon" conta como loja oficial) e o fim da oferta relâmpago.
- **Busca:** só com palavra-chave, 10 por página e até 10 páginas (limite da API). Entra na busca manual, na **pesquisa avançada**, na **busca automática** (Configurações → Automação clássica) e no **agente de IA**.
- **Link de afiliado:** `https://www.amazon.com.br/dp/ASIN?tag=SUA-TAG` (troca a tag de quem compartilhou). Não há Sub ID por canal.
- **A Amazon não informa comissão nem vendas pela API:** como no ML, esses filtros não barram ofertas da Amazon. Vendas só no painel do Associados.
- Também vale na **conferência de preço antes de enviar** e no botão Compartilhar do celular. Ainda não: Fontes e alertas da vitrine.

### Sem a API da loja (colar link e conferir)

Enquanto a API de uma loja não está configurada (ex.: o app do Mercado Livre ainda em aprovação), colar um link — ou usar o Compartilhar do celular — abre **Conferir o produto**: o sistema reconhece a loja e o produto (segue `meli.la`, `amzn.to`, `a.co`), tenta ler nome, foto e preço da página pública da loja (uma requisição só, identificada; se a loja pedir login ou captcha, nada é lido) e a pessoa confere/completa nome, foto (link ou enviada do celular), preço à vista, preço "de", parcelamento, cupom e vendedor. No Compartilhar, o nome já vem do texto compartilhado pelo app da loja.

- **Link:** se o link colado já é de afiliado (`meli.la`, `amzn.to`, ou com `matt_word` / `tag=`), é ele que vai nos posts. Senão, o link é montado com a etiqueta/tag configurada; sem nenhuma das duas, o sistema pede o link gerado no portal de afiliados.
- O preço digitado **não é conferido na loja** antes do envio. Para mudar, cole o link de novo (os dados digitados voltam preenchidos).

### Relâmpago

Aba de Ofertas para garimpar ofertas com filtros no estilo da Oferta Relâmpago do app da Shopee — categoria, desconto (30%+, 50%+, 70%+), faixa de preço, comissão, nota, loja oficial e **⏳ termina hoje** (pelo fim da promoção de cada item) — com ordenação por desconto, vendas, comissão, preço ou "termina primeiro". Nada é gravado até escolher: marque as ofertas e **Só importar** ou **Agendar** (no canal da categoria, no próximo horário livre ou a partir de um horário). A API de afiliados não tem uma lista própria de Oferta Relâmpago; a tela usa a busca de ofertas (várias páginas) e filtra.

### Fontes de ofertas (canais e grupos que você segue)

Canais que o número conectado **segue** e grupos de que ele **participa** (de outros afiliados) viram fonte de ofertas já filtradas (Ofertas → aba _Fontes_ → escolher na lista, ou colar o link do canal ou do convite do grupo — com o convite, o número entra no grupo). Grupos que são destino seus não aparecem.

- A cada 10 minutos o sistema lê as mensagens novas, pega os links da Shopee (completos ou encurtados), identifica o produto pela API e cria a oferta com o **seu link de afiliado**. O link e o texto de quem postou nunca são reaproveitados — o post sai com os seus modelos.
- O **cupom** citado na mensagem ("Cupom: ACHEI10") é aproveitado; links da Amazon/Mercado Livre ficam para quando essas integrações chegarem.
- Cada fonte pode ter **categoria fixa** (senão, automática pelo título) e ser pausada; mostra quantas ofertas já trouxe e o último erro.
- As ofertas entram como "Novas" (filtro **📡 Das fontes**), passando só pelos seus bloqueios de palavras/lojas — ou vão direto para a fila do canal da categoria se o **modo automático** estiver ligado.
- Na primeira leitura só entram as mensagens das últimas 24 h; um chat que é destino seu não pode ser fonte. Plano: `PLANO_FONTES=0` desliga.

### Confiança no que é postado

- **Conferência antes de enviar:** segundos antes de cada post o produto é consultado de novo na Shopee. Sumiu, promoção acabou ou o preço subiu mais que a tolerância (padrão 5%) → o post não sai e avisa (ntfy). Preço caiu → o texto é remontado com o preço novo. Texto editado à mão com preço diferente → pede revisão.
- **Modelos com condições:** cada modelo diz o que o texto promete (preço caiu, vendas mínimas, nota mínima, desconto mínimo, loja oficial, cupom, parcelamento). O padrão **Sortear entre os compatíveis** só usa modelos cuja promessa a oferta cumpre (ex.: "Campeão de vendas" só com 1.000+ vendas e nota 4,7+); escolhido à mão, a prévia avisa. O modelo **Oferta do dia (neutro)** não promete nada e serve de reserva.
- **Qualidade e nota:** filtros de nota mínima, vendas mínimas, só lojas oficiais, palavras e lojas bloqueadas (já vem com "réplica", "1ª linha"…). Cada oferta ganha uma **nota de 0 a 100** (desconto, comissão em R$, vendas, avaliação, queda de preço, loja oficial); o modo automático pega as de maior nota primeiro.

### Horários e teste A/B

- **Horários de pico:** além de "um post a cada X minutos", dá para definir horários fixos (geral ou por canal, ex.: `08:00, 12:00, 19:00, 21:00`) — cada canal recebe um post por horário, no primeiro horário livre.
- **Melhores horários:** Relatórios mostra os cliques por hora do dia e sugere os 4 horários de pico (botão para aplicar a todos os canais).
- **Teste A/B dos modelos:** cada post guarda o modelo e a variação usados; Relatórios mostra posts, cliques por post, vendas e comissão por modelo/variação (clique e venda atribuídos ao post mais recente daquele link).

### Proteção do número

- **Limite diário por número** (padrão 80): passou, o resto da fila vai para o dia seguinte.
- **Aquecimento:** quando um número novo é conectado, começa com 10 posts/dia e sobe 10 por dia até o limite (configurável).
- **Número reserva:** segunda sessão do WAHA (WAHA Core aceita várias); se o principal cair, o reserva assume os envios — precisa ser admin dos mesmos canais. Avisos no ntfy quando cada um cai/volta.

### Planos (para vender)

Os limites do plano vêm de variáveis no `.env` da instância, que o SaaS Hub preenche pelo plano vendido (Projetos → Planos → _Variáveis do plano_). Sem variável = sem limite.

| Variável              | Efeito                                                            |
| --------------------- | ----------------------------------------------------------------- |
| `PLANO_NOME`          | nome mostrado em Configurações                                    |
| `PLANO_MAX_CANAIS`    | canais/grupos ativos (canal novo além do limite entra desativado) |
| `PLANO_MAX_USUARIOS`  | logins da equipe                                                  |
| `PLANO_MAX_POSTS_DIA` | teto do limite diário de envio                                    |
| `PLANO_AUTOMATICO=0`  | desliga o modo automático                                         |
| `PLANO_VENDAS=0`      | desliga o relatório de compras fechadas                           |
| `PLANO_RESERVA=0`     | desliga o número reserva                                          |
| `PLANO_ALERTAS=0`     | desliga os alertas de preço da vitrine                            |
| `PLANO_AGENTE=0`      | desliga o agente de IA                                            |
| `PLANO_API=0`         | desliga a API para IA pessoal (MCP/REST)                          |

Sugestão: **Básico** (`PLANO_MAX_CANAIS=3; PLANO_MAX_USUARIOS=1; PLANO_MAX_POSTS_DIA=40; PLANO_AUTOMATICO=0; PLANO_VENDAS=0; PLANO_RESERVA=0`), **Pro** (`PLANO_MAX_CANAIS=10; PLANO_MAX_USUARIOS=3; PLANO_RESERVA=0`) e **Agência** (sem variáveis). Teste: `npm run test:plano`.

### Marca do cliente e vitrine pública

- **Marca:** logo e cor da marca (Configurações → Marca e vitrine) aparecem no painel, no login e na vitrine. A cor vira o destaque do tema, a menos que a pessoa escolha outro tema de propósito.
- **Vitrine (`/vitrine`, sem login):** ofertas das últimas 72 h (ou as aprovadas), filtro por categoria e botões "Receba as ofertas no WhatsApp" com o convite de cada canal — para link na bio do Instagram/TikTok. Cada oferta da vitrine tem link curto próprio (Sub ID `avulso`), então os cliques e as vendas dela aparecem separados dos canais.
- **Alertas de preço (“Me avise quando baixar”):** na vitrine, o visitante entra com o **Google**, confirma o **WhatsApp com um código** (enviado pelo número conectado; ninguém cadastra o número de outra pessoa) e cola o link de um produto da Shopee, com um preço desejado opcional. De hora em hora o sistema confere o preço (uma consulta por produto, mesmo com vários clientes de olho); quando cair o mínimo configurado (padrão 10% desde que começou a observar) ou chegar no preço desejado, gera o **link de afiliado** (Sub ID `alerta`) e avisa no WhatsApp da pessoa, dentro do horário de envio. Depois do aviso, só avisa de novo se cair mais (e no máximo a cada 12 h). Os clientes ficam na coleção `clientes`, separada da equipe, e não enxergam nada do painel. A equipe vê tudo em **Alertas da vitrine**.
  - **Configurar:** Configurações → Alertas de preço na vitrine. Crie no [Google Cloud → Credenciais](https://console.cloud.google.com/apis/credentials) um “ID do cliente OAuth” do tipo _Aplicativo da Web_ com o redirecionamento `https://SEU-DOMINIO/api/oauth2-redirect` e cole o Client ID e o Secret. Precisa da vitrine ligada e do endereço público (link base) preenchido.
  - **Cuidado com o número:** avisos vão para conversas individuais. Mantenha a queda mínima alta o bastante para não virar spam; quem remove o produto para de receber.

### Primeiros passos e demonstração

- **Primeiros passos:** o painel do dono mostra um checklist (Shopee, endereço dos links, WhatsApp, canais, canal de cada categoria, primeira oferta e, opcional, avisos) com o que falta e o link para resolver.
- **Modo demonstração (`APP_DEMO=1`):** para vender sem conectar nada — Shopee e WhatsApp são simulados dentro do servidor (nada sai), e na primeira vez a instância se preenche com 12 ofertas, 3 canais (Tech, Lar, Kids), 14 dias de posts, cliques e vendas, e alguns posts na fila. Uma faixa avisa que é demonstração.

### No celular

- **Instale como app** (menu → _Instalar no celular_, ou "Adicionar à tela inicial"): o painel vira um app (PWA) e aparece no **Compartilhar** do celular.
- **Do app da Shopee direto para a fila:** no produto, _Compartilhar → Ofertas_ abre o painel com o produto já lido; escolha a categoria (se precisar) e toque em **Agendar no canal da categoria**. Também dá para **Colar link** no painel (lê o link copiado).
- **Agendar em um toque (⚡)** em cada oferta: vai para o canal da categoria no próximo horário livre, sem abrir o editor.
- Navegação inferior com Painel, Ofertas, Programação, Relatórios e Mais; filtros em linha rolável; tabelas enxutas no celular.

### Equipe e papéis

| Papel        | Pode                                                                        |
| ------------ | --------------------------------------------------------------------------- |
| **Dono**     | Tudo + credenciais, conexão do WhatsApp, grupos, equipe e configurações     |
| **Editor**   | Buscar/aprovar/descartar ofertas, editar texto e categoria, agendar, enviar |
| **Analista** | Só ver ofertas, programação e relatórios                                    |

- O primeiro login (dono) nasce de `HUB_ADMIN_EMAIL`/`HUB_ADMIN_PASSWORD` (o SaaS Hub preenche na venda). O dono convida o resto em **Equipe** (senha gerada aparece uma vez, com mensagem pronta para copiar).
- **Permissão por grupo:** em _Ajustes do grupo_ o dono escolhe quais editores podem postar ali (nenhum marcado = todos).
- **Trabalho em equipe:** ofertas e programação atualizam ao vivo; ao abrir uma oferta para agendar, os outros veem "Fulano está editando"; a mesma oferta não é agendada duas vezes no mesmo grupo dentro de X horas (configurável, com "agendar mesmo assim").
- **Histórico** (só dono, 180 dias): quem buscou, importou, editou, agendou, cancelou, reenviou, mexeu em grupos, modelos, credenciais e acessos.
- Não dá para rebaixar/desativar o último dono; conta desativada não loga.

### Segurança

- O **Secret da Shopee** fica numa coleção sem nenhuma regra de API (`segredos`): só o servidor lê; o dono grava por rota própria e o painel só mostra "configurado".
- O WAHA não publica porta: só o app fala com ele, pela rede interna do compose, com `WAHA_API_KEY`.
- Posts, links e cliques só nascem/mudam pelas rotas do servidor, que conferem papel e permissão por grupo.

## Desenvolvimento

Precisa de Node 22 e do binário do [PocketBase 0.38](https://github.com/pocketbase/pocketbase/releases).

```bash
npm install
npm run build                         # o PocketBase local serve o build em /
PB_BIN=/caminho/pocketbase npm run pb # API + painel em http://127.0.0.1:8090 (dono@afiliados.local / teste1234)
npm run dev                           # opcional: painel com hot reload em :5173 (usa a API do :8090)
```

Sem credenciais reais, use os dublês da Shopee e do WAHA:

```bash
node tests/mock-servicos.mjs   # Shopee falsa (App ID 123 / Secret segredo) + WAHA falso em :8787
SHOPEE_API_URL=http://127.0.0.1:8787/graphql WAHA_URL=http://127.0.0.1:8787 WAHA_API_KEY=chave-waha \
  PB_BIN=/caminho/pocketbase npm run pb
```

### Testes

```bash
PB_BIN=/caminho/pocketbase npm run test:api   # ponta a ponta: PocketBase real + dublês (≈1 min, espera o cron)
npm run check                                 # tipos do painel
```

O teste sobe um PocketBase limpo e percorre: login do dono → credenciais (o Secret não vaza) → busca com filtros → link colado → sincronizar grupos/canais → prévia (linha vazia some) → agendar (trava de duplicata, subId por grupo) → permissões (analista só lê, editor barrado em grupo restrito, último dono protegido) → **envio real pelo cron** → clique de robô vs. pessoa → histórico.

## Deploy

### Pelo SaaS Hub (recomendado)

O molde está no SaaS Hub em `deploy/projetos/afiliados-hub.json` (serviço `app`, porta interna 8090, `WAHA_API_KEY={{segredo}}`, `APP_ORIGIN=https://{{dominio}}`, nome da empresa do cliente gravado nas configurações no primeiro deploy). Cadastre com `scripts/seed_projetos.mjs afiliados-hub`, gere a _deploy key_ e adicione-a como chave de leitura neste repositório.

### Manual

```bash
cp deploy/.env.example deploy/.env    # edite domínio, senhas e WAHA_API_KEY (openssl rand -hex 24)
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```

Aponte o domínio para `127.0.0.1:APP_PORT` no seu proxy (Caddy/Nginx) com HTTPS.

### Depois de subir

1. **Configurações → Shopee:** App ID e Secret (painel de afiliados da Shopee → Open API) → _Salvar e testar_.
2. **Configurações → Endereço dos links curtos:** o domínio público do painel (já vem de `APP_ORIGIN`).
3. **WhatsApp e canais → Conectar:** leia o QR code — ou use **Código no celular** (digita o número, o painel mostra um código de 8 letras e no WhatsApp: Aparelhos conectados → Conectar aparelho → Conectar com número de telefone) — com um **número dedicado** (nunca o pessoal) e torne esse número **admin do canal** (no canal: ⋮ → Informações do canal → Convidar admins) → cole o **link do canal** em _Adicionar canal_. Grupos: _Buscar grupos_ → ative os que recebem ofertas.
4. **Categorias:** escolha o canal de cada categoria (e ajuste as palavras de classificação).
5. Ligue a **busca automática** com as palavras-chave do nicho e comece a agendar.

## Novas lojas

O contrato de uma plataforma está em `pocketbase/pb_hooks/lib/plataformas/index.js` (`buscarOfertas`, `importarPorLink`, `gerarLinkAfiliado`, `produtoOuNulo`, `testar`). Prontas: Shopee, Mercado Livre e Amazon.

## Roteiro

Já entregue (saiu deste roteiro): texto com IA (Claude, Gemini, ChatGPT, OpenRouter), envio com imagem, Mercado Livre, Amazon, pesquisa avançada, vendas confirmadas × pendentes, agente de IA e preço no Pix.

Pendente:

- **Amazon:** testar com uma conta real liberada na Creators API; levar para Fontes e alertas da vitrine; tags diferentes por canal (o equivalente ao Sub ID).
- **Compras fechadas do Mercado Livre e da Amazon:** as APIs não dão as conversões do afiliado; caminho é importar o CSV do painel de cada um.
- **Telegram** como canal reserva (e canal extra) quando o WhatsApp cair.
- **Preço no Pix:** a API da Shopee não informa; hoje é por % configurado. Avaliar de novo se a Shopee passar a enviar o dado.

## Estrutura

```
pocketbase/pb_migrations/   esquema (coleções e regras por papel) e dados iniciais
pocketbase/pb_hooks/        rotas /api/app/*, encurtador /r/<código>, crons e regras extras
  lib/plataformas/          integrações (shopee.js) e o registro das próximas
  lib/fila.js               agendamento, janela de envio, despacho e link por grupo
  lib/modelo.js             modelos de post (campos, linhas vazias, variações)
  lib/waha.js               cliente do WAHA
src/                        painel (SvelteKit SPA)
deploy/                     docker-compose (app + WAHA), entrypoint e .env.example
tests/                      teste de ponta a ponta + dublês da Shopee e do WAHA
```
