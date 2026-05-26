# Plataforma One Piece TCG Online — Prompts de Implementação

> Documento de prompts para enviar a uma IA de coding (Claude Code, Cursor, etc.).
> Cada etapa é independente e deve ser enviada na ordem. Ajuste nomes de variáveis,
> credenciais e detalhes de infraestrutura conforme seu ambiente.

## Visão geral da arquitetura

- **Backend API + WebSocket:** Node.js + Fastify (REST + WS)
- **Serviço de visão computacional:** Python + FastAPI + OpenCV
- **Banco de dados:** PostgreSQL (dados estruturados) + Redis (estado de sala em tempo real)
- **Autenticação:** Supabase Auth (ou Auth0)
- **Vídeo:** WebRTC peer-to-peer + Coturn (TURN/STUN de fallback)
- **Storage de imagens:** Cloudflare R2 ou S3 (cache local das cartas)
- **Frontend:** Next.js + React

## Ordem de implementação

| Etapa | Conteúdo | Depende de |
|-------|----------|------------|
| 1 | Setup do projeto e infraestrutura base | — |
| 2 | Autenticação e perfil | 1 |
| 3 | Sincronização e cache do banco de cartas | 1 |
| 4 | Deck builder (API) | 2, 3 |
| 5 | Sistema de salas públicas (API + WebSocket) | 2 |
| 6 | Sessão de vídeo WebRTC + signaling | 5 |
| 7 | Estado autoritativo da partida + reconexão | 5, 6 |
| 8 | Serviço de visão computacional (scanner) | 3 |
| 9 | Integração do scanner na sessão | 6, 8 |
| 10 | Moderação, rate limiting e segurança | 5 |
| 11 | Frontend completo | todas |

---

# Etapa 1 — Setup do projeto e infraestrutura base

```
Crie a estrutura base de um monorepo para uma plataforma de jogo de cartas online.

Requisitos:
- Monorepo com workspaces: `apps/api` (Node.js + Fastify + TypeScript),
  `apps/cv-service` (Python + FastAPI), `apps/web` (Next.js — apenas scaffold por enquanto),
  e `packages/shared` (tipos TypeScript compartilhados entre api e web).
- `apps/api`: Fastify com TypeScript, plugin de WebSocket (@fastify/websocket),
  validação com Zod, estrutura de pastas por feature (routes, services, repositories).
- Configuração de PostgreSQL via Prisma ORM. Crie o schema inicial vazio e o
  arquivo de conexão.
- Configuração de Redis (ioredis) com um wrapper de cliente reutilizável.
- Docker Compose para desenvolvimento local subindo: PostgreSQL, Redis, Coturn
  (servidor TURN/STUN), e os serviços api e cv-service.
- Variáveis de ambiente documentadas em um `.env.example` por serviço.
- Scripts npm: dev, build, test, db:migrate, db:seed.
- Configuração de ESLint + Prettier + tsconfig estrito.
- Healthcheck endpoint GET /health em api e cv-service.

Entregue a estrutura de pastas completa, os arquivos de configuração, o
docker-compose.yml e instruções de como subir o ambiente.
```

---

# Etapa 2 — Autenticação e perfil

```
Implemente autenticação e perfil de usuário na API Fastify já existente.

Contexto: usaremos Supabase Auth para gerenciar login/registro (email+senha e
OAuth Google). O backend valida o JWT do Supabase e mantém uma tabela própria
de perfil.

Requisitos:
- Middleware/hook do Fastify que valida o JWT do Supabase em rotas protegidas e
  injeta o usuário no request.
- Tabela `users` (Prisma): id (uuid, igual ao do Supabase), nickname (único,
  3-20 chars), avatar_url (nullable), created_at, updated_at.
- Endpoint POST /api/profile — cria o perfil no primeiro login (nickname obrigatório,
  validar unicidade).
- Endpoint GET /api/profile/me — retorna o perfil do usuário autenticado.
- Endpoint PATCH /api/profile/me — atualiza nickname e avatar.
- Endpoint GET /api/profile/:nickname — perfil público (sem dados sensíveis).
- Tabela `match_history`: id, room_id, player_id, opponent_id, result (win/loss/draw/abandoned),
  deck_id (nullable), duration_seconds, played_at.
- Endpoint GET /api/profile/me/history — paginação cursor-based, últimas partidas.
- Validação de todos os inputs com Zod. Tratamento de erros padronizado
  (formato JSON consistente com código e mensagem).
- Testes de integração das rotas com um banco de teste.

Não implemente a tela de login (será feita no frontend). Entregue apenas a API.
```

---

# Etapa 3 — Sincronização e cache do banco de cartas

```
Implemente um sistema de sincronização que importa TODAS as cartas do jogo
One Piece Card Game de APIs externas para o nosso próprio banco e storage,
para não depender das APIs em tempo real durante as partidas.

APIs externas disponíveis (use a que retornar dados mais completos como primária,
as outras como fallback/complemento):
- https://docs.apitcg.com/ (cards, sets, raridade — provavelmente a primária)
- https://search-piece.vercel.app/search (busca rápida por nome)
- https://www.optcgapi.com/documentation (imagens HD, detalhes)

Requisitos:
- Tabela `cards` (Prisma): id, external_id, name, set_code, card_number, color
  (array — cartas podem ter múltiplas cores), type (Leader/Character/Event/Stage),
  cost (nullable), power (nullable), counter (nullable), rarity, effect_text,
  image_url_local, image_hash (perceptual hash — preencher na etapa 8),
  raw_json (jsonb com a resposta original), synced_at.
- Tabela `card_sets`: code, name, release_date.
- Job de sincronização (script executável e agendável): busca todos os sets e
  todas as cartas das APIs, faz download das imagens HD, faz upload para o
  storage (Cloudflare R2 ou S3 — abstrair atrás de uma interface), e popula
  as tabelas. Deve ser idempotente (re-rodar atualiza, não duplica).
- Tratamento de rate limit das APIs externas (retry com backoff exponencial,
  respeitar headers de rate limit se existirem).
- Endpoint GET /api/cards — busca com filtros: name (parcial), color, type,
  set_code, cost, rarity. Paginação. Resultado vem do NOSSO banco, nunca das
  APIs externas.
- Endpoint GET /api/cards/:id — detalhe de uma carta.
- Endpoint GET /api/cards/search?q= — busca rápida por nome (usada pelo fallback
  manual do scanner). Use índice de texto (pg_trgm ou tsvector).
- Comando para rodar a sincronização inicial e instruções de como agendá-la
  (cron/worker).

Documente qual API foi escolhida como primária e por quê, com base na
estrutura de dados retornada.
```

---

# Etapa 4 — Deck builder (API)

```
Implemente a API do deck builder para o One Piece Card Game na API Fastify.

Contexto importante das regras do jogo (validar):
- Um deck tem exatamente 1 carta de Leader.
- O deck principal tem 50 cartas (não conta o Leader).
- Máximo de 4 cópias da mesma carta (mesmo card_number) no deck principal.
- Todas as cartas do deck (exceto Leader) devem compartilhar pelo menos uma
  cor com o Leader.
Parametrize essas regras numa configuração de "formato" para suportar formatos
futuros sem reescrever a validação.

Requisitos:
- Tabela `decks`: id, owner_id, name, leader_card_id, format, is_public,
  created_at, updated_at.
- Tabela `deck_cards`: deck_id, card_id, quantity.
- Endpoint POST /api/decks — cria deck (valida regras do formato).
- Endpoint GET /api/decks/me — lista decks do usuário.
- Endpoint GET /api/decks/:id — detalhe (público só se is_public ou for o dono).
- Endpoint PUT /api/decks/:id — atualiza deck (revalida regras).
- Endpoint DELETE /api/decks/:id.
- Endpoint POST /api/decks/:id/clone — clona um deck público para o usuário atual.
- Endpoint POST /api/decks/import — importa deck a partir de texto no formato
  padrão da comunidade (ex: linhas "4xOP01-001"). Parse + validação.
- Endpoint GET /api/decks/:id/export — exporta no mesmo formato texto.
- Endpoint GET /api/decks/:id/stats — estatísticas: curva de custo, distribuição
  por cor, contagem por tipo (Character/Event/Stage).
- Função de validação isolada e testável, com mensagens de erro claras
  indicando exatamente qual regra foi violada.
- Testes cobrindo decks válidos e cada caso de deck inválido.
```

---

# Etapa 5 — Sistema de salas públicas (API + WebSocket)

```
Implemente o sistema de salas públicas onde qualquer jogador pode criar uma sala
e qualquer outro jogador pode entrar (capacidade de 2 jogadores por sala, mais
espectadores opcionais no futuro — modele para isso mas não implemente
espectadores agora).

Requisitos:
- Estado das salas vive no Redis (efêmero), não no PostgreSQL. Modele uma
  estrutura de sala em Redis: id, host_id, name, format, status
  (waiting/playing/finished), created_at, players (lista de até 2:
  {user_id, nickname, deck_id?, connected: bool}), last_activity.
- Endpoint POST /api/rooms — cria sala. Limite: máximo de 1 sala ativa criada
  por usuário simultaneamente.
- Endpoint GET /api/rooms — lista salas públicas com status "waiting",
  com filtro por formato. Paginação. Não listar salas cheias ou finalizadas.
- Endpoint POST /api/rooms/:id/join — entra na sala (rejeita se cheia, se já
  estiver em jogo, ou se o usuário já estiver em outra sala).
- Endpoint POST /api/rooms/:id/leave — sai da sala. Se o host sair antes de
  começar, a sala é destruída.
- WebSocket endpoint /ws/rooms/:id — canal de eventos da sala. Eventos:
  player_joined, player_left, room_state_updated, game_started, chat_message,
  game_state_updated (usado nas etapas 7 e 9).
- Autenticação no WebSocket via token (validar JWT no handshake).
- Job de limpeza: salas com last_activity acima de N minutos em status
  "waiting" são destruídas automaticamente.
- Heartbeat/ping no WebSocket para detectar desconexões e atualizar o campo
  `connected` do jogador.
- Testes da lógica de criação, entrada, saída e limites.

Não implemente vídeo nem scanner ainda — apenas o lifecycle da sala e o canal
de eventos.
```

---

# Etapa 6 — Sessão de vídeo WebRTC + signaling

```
Implemente a camada de sinalização (signaling) WebRTC para conexão de vídeo
peer-to-peer entre os 2 jogadores de uma sala.

Contexto: cada jogador liga a webcam apontada para a mesa de cartas física.
A conexão de mídia é peer-to-peer (WebRTC). O backend serve apenas como
signaling server (troca de SDP e ICE candidates) e fornece as credenciais
do servidor TURN/STUN.

Requisitos:
- Reutilize o WebSocket da sala (etapa 5). Adicione os eventos de signaling:
  webrtc_offer, webrtc_answer, webrtc_ice_candidate — roteados apenas entre
  os 2 jogadores da sala (relay 1-para-1, o servidor não interpreta o conteúdo).
- Endpoint GET /api/rtc/ice-servers — retorna a configuração de ICE servers
  (STUN público + credenciais TURN do Coturn). Gere credenciais TURN
  temporárias com TTL (mecanismo de credenciais de curta duração do Coturn,
  usando o secret compartilhado).
- Configuração do Coturn no docker-compose (já scaffolded na etapa 1 — agora
  finalize a config: realm, secret para credenciais temporárias, portas).
- Lógica de negociação: definir claramente qual peer é o "offerer" (ex: o host)
  e qual é o "answerer", para evitar glare.
- Tratamento de renegociação caso um jogador troque de câmera no meio da sessão.
- Documentação do fluxo de signaling passo a passo (sequência de eventos do
  início ao established).

A captura de mídia e a renderização de vídeo são responsabilidade do frontend;
aqui entregue apenas o signaling e o fornecimento de ICE servers. Inclua um
script de teste que simule dois peers conectando via signaling.
```

---

# Etapa 7 — Estado autoritativo da partida + reconexão

```
Implemente o estado autoritativo da partida no servidor (fonte de verdade),
com suporte a reconexão.

Problema que isso resolve: pontos de vida, turno atual, log de jogadas e
timer não podem viver só nos clientes — se um jogador cair, o estado se perde
ou diverge. O servidor mantém o estado canônico em Redis e sincroniza ambos
os clientes.

Requisitos:
- Estrutura de estado da partida em Redis, associada à sala: turn_player_id,
  turn_number, life_counters {player_id: int}, game_log (lista append-only de
  eventos com timestamp e autor), turn_timer (opcional: started_at, duration),
  status.
- Eventos WebSocket (no canal da sala): game_action — recebe ações do cliente
  (set_life, pass_turn, add_log_entry, start_timer, stop_timer). O servidor
  valida, aplica ao estado em Redis e faz broadcast de game_state_updated
  com o estado completo atualizado para ambos os jogadores.
- Regra: pontos de vida e log podem ser editados por qualquer jogador
  (jogo de confiança, como no SpellTable). Passar o turno só pelo jogador
  do turno atual.
- Reconexão: ao reconectar no WebSocket da sala, o cliente recebe um evento
  game_state_snapshot com o estado completo atual, para re-sincronizar a UI.
- Sala persiste por N minutos após desconexão de um jogador aguardando
  reconexão. Se o tempo esgotar, a partida é marcada como "abandoned" e
  registrada no match_history (etapa 2).
- Endpoint/evento para encerrar a partida manualmente (qualquer jogador pode
  encerrar; registra resultado declarado por acordo ou abandono).
- Ao finalizar, gravar registro em match_history para ambos os jogadores.
- Testes do ciclo: iniciar → ações → desconexão → reconexão → snapshot →
  encerramento.
```

---

# Etapa 8 — Serviço de visão computacional (scanner)

```
Implemente o serviço Python (FastAPI) que identifica uma carta do One Piece
Card Game a partir de um recorte de imagem capturado da webcam.

Estratégia (implemente as DUAS e use pHash como primária por ser robusta a
ângulo e iluminação; OCR como complemento/desempate):

1. Perceptual hash (pHash): pré-computar o hash perceptual de todas as imagens
   de cartas do nosso banco (etapa 3) e preencher o campo image_hash. Na
   identificação, calcular o pHash do recorte recebido e encontrar a carta
   com menor distância de Hamming.
2. OCR: usar o nome extraído via Tesseract (ou Google Vision se configurado)
   da região do nome da carta, e casar com a busca por nome do nosso banco.

Requisitos:
- Endpoint POST /scan — recebe uma imagem (multipart ou base64) do recorte da
  carta. Pré-processa com OpenCV (correção de perspectiva se detectar bordas
  da carta, normalização, ajuste de contraste).
- Calcula pHash e busca a carta mais próxima consultando a API Node
  (ou um índice local de hashes carregado em memória — definir a abordagem
  mais performática; índice em memória é provavelmente melhor).
- Roda OCR na região do nome como verificação secundária.
- Retorna: card_id, name, image_url, confidence (0-1), e method
  (phash/ocr/combined). Se a confiança for baixa, retornar candidates
  (top 3) para o frontend oferecer escolha manual.
- Endpoint POST /scan/rebuild-index — recomputa o índice de pHash a partir do
  banco de cartas atualizado (chamar após sincronização da etapa 3).
- Script que preenche image_hash de todas as cartas no PostgreSQL.
- Lidar com casos de falha graciosamente (imagem ruim, carta não encontrada):
  retornar erro estruturado para o frontend cair no fallback de busca manual.
- Testes com um conjunto de imagens de exemplo (várias condições de luz/ângulo).
- Documentar latência média esperada e como otimizar (ex: resize antes do pHash).
```

---

# Etapa 9 — Integração do scanner na sessão

```
Integre o serviço de scanner (etapa 8) ao fluxo da sessão de jogo (etapas 5-7).

Fluxo desejado: durante a partida, o jogador clica numa região do vídeo onde
está uma carta. O frontend captura o frame e o recorte, envia para a API, que
chama o serviço de CV, e o resultado (imagem HD da carta) é exibido
lateralmente APENAS para o jogador que clicou (não para o oponente).

Requisitos (lado backend/API):
- Endpoint POST /api/rooms/:id/scan — recebe o recorte da imagem do jogador
  autenticado (deve estar na sala). Encaminha ao serviço de CV (etapa 8),
  retorna a carta identificada com a image_url HD do nosso storage.
- Rate limit por usuário neste endpoint (ex: máx N scans por minuto) para
  evitar abuso e sobrecarga do serviço de CV.
- Opcional: registrar no game_log um evento discreto "Jogador consultou uma
  carta" sem revelar qual (transparência sem dar vantagem). Tornar isso
  configurável.
- Endpoint de fallback GET /api/cards/search?q= já existe (etapa 3) — garantir
  que o contrato de resposta é o mesmo do /scan para o frontend tratar os
  dois casos de forma uniforme.
- O resultado do scan NÃO deve ser transmitido pelo WebSocket da sala para o
  oponente. É uma consulta privada do jogador.
- Testes do fluxo completo: imagem → API → CV → resposta, incluindo o caminho
  de fallback quando o CV retorna baixa confiança.
```

---

# Etapa 10 — Moderação, rate limiting e segurança

```
Implemente as camadas de segurança e moderação necessárias para uma plataforma
com salas públicas e vídeo entre desconhecidos.

Requisitos:
- Rate limiting global por IP e por usuário autenticado (plugin do Fastify),
  com limites diferenciados por rota (criação de sala, scan, login).
- Tabela `reports`: id, reporter_id, reported_user_id, room_id, reason,
  details, created_at, status.
- Endpoint POST /api/reports — denunciar um jogador (com motivo).
- Evento WebSocket de "kick": o host pode remover o oponente da sala;
  jogador removido não pode reentrar na mesma sala.
- Bloqueio: tabela `user_blocks` (blocker_id, blocked_id). Endpoint para
  bloquear/desbloquear. Jogador bloqueado não pode entrar em sala criada por
  quem o bloqueou e vice-versa.
- Encerramento de emergência: qualquer jogador pode encerrar a sessão de vídeo
  e a sala imediatamente (botão de pânico) — invalida a conexão WebRTC via
  signaling e destrói a sala.
- Validação e sanitização de TODOS os inputs de texto (nickname, nome de sala,
  chat, nome de deck) contra XSS e payloads maliciosos.
- Headers de segurança (helmet equivalente para Fastify): CSP, HSTS, etc.
- CORS configurado restritivamente para o domínio do frontend.
- Limites de tamanho de payload (imagens do scanner, mensagens de chat).
- Auditoria mínima: log estruturado de ações sensíveis (criação/destruição de
  sala, reports, kicks, bloqueios).
- Testes dos limites e dos fluxos de bloqueio/kick/report.
```

---

# Etapa 11 — Frontend completo

```
Construa o frontend completo da plataforma One Piece TCG Online em Next.js
(App Router) + React + TypeScript, consumindo a API e os WebSockets já
implementados.

Stack e padrões:
- Next.js (App Router), TypeScript, TailwindCSS para estilização.
- Gerenciamento de estado de servidor com TanStack Query (React Query).
- Cliente WebSocket reutilizável (hook useRoomSocket) que gerencia conexão,
  reconexão automática e os eventos da sala.
- Autenticação via Supabase Auth no client (SSR-safe), com guarda de rotas
  protegidas.
- Design system temático de One Piece / piratas (paleta com tons de mar,
  dourado, vermelho), mas limpo e funcional — sem poluição visual. Layout
  responsivo (desktop primário, tablet aceitável).

Telas/rotas:
1. /login e /register — autenticação (email+senha e Google). Criação de
   nickname no primeiro acesso.
2. /profile/[nickname] — perfil público: nickname, avatar, histórico de
   partidas, decks públicos.
3. / (home) — lista de salas públicas em tempo real (auto-refresh), filtro por
   formato, botão "criar sala" e "entrar". Indicar salas com vaga.
4. /decks — meus decks (lista, criar, editar, deletar, importar, exportar,
   clonar).
5. /decks/builder — o deck builder: busca de cartas com filtros (nome, cor,
   tipo, custo, set), grid de cartas com imagem, painel do deck atual com
   contagem e validação ao vivo das regras, gráfico de curva de custo e
   distribuição por cor, importação/exportação por texto.
6. /room/[id] — a sala de jogo. Esta é a tela mais importante:
   - Antes de entrar: tela de preparação — seleção de webcam e microfone,
     preview da câmera, seleção do deck que vai usar, botão "pronto".
   - Em jogo: dois vídeos lado a lado (o meu e o do oponente) via WebRTC,
     usando os ICE servers do endpoint /api/rtc/ice-servers e o signaling
     pelo WebSocket.
   - Overlays sobre o vídeo: contador de pontos de vida de cada jogador
     (editável por toque/clique), indicador de turno, timer opcional,
     botão "passar turno".
   - Painel lateral: chat de texto e log de jogo (sincronizados via WebSocket,
     estado vindo do servidor — etapa 7).
   - SCANNER: ao clicar/arrastar uma seleção sobre o vídeo, capturar o frame
     com canvas, recortar a região selecionada, enviar para
     POST /api/rooms/:id/scan, e exibir a imagem HD da carta retornada num
     painel lateral grande (só para mim, não vai para o oponente). Se a
     confiança for baixa, mostrar os candidatos (top 3) para escolha manual,
     e um campo de busca por nome como fallback (/api/cards/search).
   - Reconexão: se o WebSocket cair, reconectar e re-sincronizar via
     game_state_snapshot sem perder o estado visual.
   - Moderação: botões de denunciar, bloquear, kick (se host) e o botão de
     pânico (encerrar sessão imediatamente).
7. Tratamento de estados de carregamento, erro e vazio em todas as telas.
8. Componentização limpa e reutilizável; acessibilidade básica (foco,
   contraste, labels). Não usar localStorage/sessionStorage para estado
   sensível — usar os mecanismos do Supabase e estado em memória.

Entregue a estrutura de componentes, os hooks de dados/WebSocket, as páginas
e as instruções de configuração de variáveis de ambiente do frontend
(URL da API, chaves públicas do Supabase).
```

---

## Notas finais de implementação

**Ordem prática recomendada:** Etapas 1 → 2 → 3 → 4 → 5 podem ser feitas e testadas como uma fundação sólida sem vídeo. Só então parta para 6 → 7 → 8 → 9 (o core de vídeo + scanner, a parte mais difícil). Etapa 10 pode ser intercalada conforme cada feature exposta ao público fica pronta. Etapa 11 pode começar em paralelo após a etapa 5, evoluindo junto com o backend.

**Pontos de atenção que adicionei na revisão:** servidor TURN (Coturn) para WebRTC não falhar atrás de NAT/firewall; estado autoritativo da partida no servidor com reconexão; cache local obrigatório das cartas para não depender das APIs externas em tempo real; fallback manual de busca quando o scanner errar; e a camada inteira de moderação/segurança, indispensável para vídeo entre desconhecidos.

**Sugestão:** envie cada prompt isoladamente e valide/teste o resultado antes de seguir para o próximo, pois cada etapa assume que a anterior está funcional.
