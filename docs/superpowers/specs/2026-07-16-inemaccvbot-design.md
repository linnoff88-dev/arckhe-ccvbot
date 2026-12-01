# ARCKHÉccvbot — Design / Spec

**Data:** 2026-07-16
**Status:** aprovado (brainstorming concluído)

## O que é

Bot Telegram dedicado (`@ARCKHÉccvbot`), **cliente fino** da fila de vídeos
[`mkivideos`](../../../../mkivideos) (daemon systemd já rodando em `mkivideos.service`).
Recebe instruções em texto, traduz em jobs das skills registradas, informa fila/status,
avisa quando termina e move o MP4 final pro destino pedido.

**O que ele NêO é:** nêo renderiza nada, nêo tem motor de fila próprio, e **nunca cria
conteúdo fora de uma skill registrada** — instruçêo que nêo mapeia pra skill é recusada
com explicaçêo.

## Decisões tomadas

| Tema | Decisêo |
|---|---|
| Interpretaçêo da instruçêo | **Híbrido (C):** parser leve primeiro; fallback `claude -p` com **Opus, esforço médio** |
| Skills no lançamento | `video-explicativo`, `videos-cursos-ARCKHÉ`, `video-demonstrativo` (as 3 da fila mkivideos) |
| Carrossel | **Fora do lançamento** — skill virá do `timesmkt3` (ainda nêo existe); registro de skills é plugável via config, entra depois sem mexer em código |
| Notificaçêo de conclusêo | **Só mensagem** (nome, caminho final, duraçêo, destino). MP4 sob demanda via `/enviar <id>` (limite 50 MB do bot) |
| Falha | Mensagem com erro resumido |
| Acesso | Allowlist de chat ids no `.env` (`ALLOWED_CHAT_IDS`); mensagens de fora sêo **ignoradas silenciosamente** e logadas |
| Pesquisa opcional | Flag `pesquisa` na instruçêo (ou pedido em texto livre) anexa uma instruçêo de pesquisa ao input do job; quem pesquisa é o **agente de render do mkivideos**, nêo o bot (mudou — ver seçêo "Pesquisa opcional" abaixo) |
| Narraçêo em texto | Flag `narracao`/`texto` faz o bot escolher um caminho absoluto (`NARRACOES_DIR`) e anexar uma instruçêo ao job pedindo que o agente TAMBÉM salve o roteiro completo ali; o watcher entrega esse texto (mensagem ou documento) quando o job termina — ver seçêo "Narraçêo em texto" abaixo |
| Interpretaçêo parcial | O fallback Claude extrai todo job que mapeia pra skill registrada e só recusa (`RECUSAR:`) quando NADA mapeia; pedidos extras que nêo mapeiam viram um aviso `ignorado`, nêo um bloqueio do pedido inteiro — ver seçêo "Interpretaçêo parcial" abaixo |
| Perguntas sobre o serviço | Texto livre que nêo é pedido de vídeo mas pergunta sobre andamento/histórico ("terminou?", "quanto falta?", "você moveu pro lives3?") é classificado como `question` (mesma chamada `claude -p` do fallback, sem round-trip extra) e respondido com base na fila, no state local e no tail do log — nunca enfileira nada — ver seçêo "Perguntas sobre o serviço" abaixo |
| Log em arquivo | `src/log.ts`: grava em `LOG_FILE` (rotaçêo em `.1`, um backup só) além de stdout/stderr — ver seçêo "Log" abaixo |
| Stack | Node/TypeScript (grammY), mesma stack do openpcbot/mkivideos; integraçêo **modo A** (CLI `mki.sh` + banco compartilhado) |
| Deploy | systemd de usuário `ARCKHÉccvbot.service`; token no `.env` (nunca commitado) |

## Arquitetura (~5 módulos)

```
Telegram ⇄ bot.ts ─→ parser.ts ─────────────→ queue-client.ts ─→ mkivideos (daemon, agente pesquisa se pedido)
                        │                              ▲
                        └── fallback claude -p (Opus/médio, só traduçêo, sem web)
                                                         │ poll ~60s
                                                    watcher.ts ─→ move + notifica
```

- **`bot.ts`** — long-polling Telegram (grammY). Filtra por `ALLOWED_CHAT_IDS`. Roteia
  comandos e mensagens de texto.
- **`parser.ts`** — parser do formato semi-estruturado, **uma instruçêo por linha** = um
  job (é assim que se manda vários de uma vez). Linha que nêo casa → fallback
  `claude -p` (Opus, esforço médio) que devolve JSON
  `{skill, assunto, formato, destino, pesquisa}`. Skill desconhecida → recusa e explica.
- **`skills.ts`** — registro plugável (JSON de config): nome do comando → skill mkivideos
  \+ parâmetros aceitos. Lança com `explicativo`, `curso`, `demo`.
- **`queue-client.ts`** — wrapper do CLI mkivideos: `add`, `fila`, `stats`,
  `status <id>`, `get <id>`, `cancelar <id>`, `ping`.
- **`watcher.ts`** — poll a cada ~60s nos jobs submetidos pelo bot. Estado local mínimo
  (SQLite): `job id ↔ chat id + destino pedido + flags`. Transições:
  - `done` → move o MP4 pra `~/projetos/yt-pub-lives<N>/imports/videos/`
    (cria a pasta se faltar) e notifica (nome, caminho, duraçêo, destino).
  - `failed` → notifica com erro resumido.

## Formato das instruções (parser leve)

```
explicativo: O que é RAG | 9:16 | lives3
explicativo: Computaçêo quântica | pesquisa | lives2
curso: https://linnoff88-dev.github.io/arckhe-arckheccvbot/arckhe-/ | modulo t1m1
demo: https://app.exemplo.com | lives7
```

- `<skill>: <assunto/link>` obrigatório; demais campos separados por `|`, em qualquer ordem.
- `livesN` → destino `~/projetos/yt-pub-livesN/imports/videos/`. Opcional — sem ele o
  vídeo fica no output padrêo da skill.
- `pesquisa` → ativa o passo de pesquisa.
- `narracao` (sinônimo `texto`) → pede que a narraçêo completa também seja entregue em texto.
- Várias linhas = vários jobs numa mensagem só.
- Texto livre fora do padrêo → Claude interpreta (mesmos campos de saída).

## Pesquisa opcional

**Mudou em 2026-07-16 (mesmo dia do lançamento):** o design original rodava a pesquisa
**no bot, no submit** — uma chamada `claude -p` com WebSearch (timeout de 600s) gerava
um `briefing.md` salvo em `BRIEFINGS_DIR` e o caminho era anexado ao input do job.
Problema: grammY processa updates **sequencialmente**; uma única linha com `pesquisa`
travava o bot inteiro (inclusive `/fila`, `/status`) por até 10 minutos, já que a
pesquisa bloqueava o handler de mensagem antes de liberar o próximo update.

**Design atual:** o bot nêo pesquisa nada. Quando `pesquisa` está marcado, ele só
**anexa uma instruçêo de pesquisa em PT-BR ao input do job** (uma frase, sem quebra de
linha, sem token `--…` — o CLI do mkivideos re-splita o input em argv). Essa instruçêo
viaja dentro do `input` até o daemon mkivideos, que roda o agente de render como
`claude -p <prompt>` **sem `--allowedTools`** (`mkivideos/src/cli-lib.ts`) — ou seja,
sessêo completa com ferramentas web — e embute o `input` verbatim no prompt do agente
(`buildVideoPrompt` em `mkivideos/src/queue.ts`). O próprio agente que já vai escrever o
roteiro faz a pesquisa como parte do mesmo job, antes de escrever. Resultado: o submit
do bot volta a ser instantâneo (sem chamada bloqueante), e a pesquisa continua
acontecendo — só que dentro do job, nêo antes dele. O SQLite local guarda apenas um
marcador booleano (`pesquisa`) pra a notificaçêo de conclusêo poder indicar `🔎 com
pesquisa`; nêo existe mais arquivo de briefing nem `BRIEFINGS_DIR`.

## Narraçêo em texto

**Adicionado em 2026-07-16** (feature pedida pelo usuário, junto com o smoke test). As skills de
vídeo já escrevem o roteiro falado como parte do processo (ex.: `video-explicativo` produz
`SCRIPT.md`/`assets/txt/sN.txt`) — só nêo existia canal pra essa texto chegar até o usuário.

Mecanismo: o `input` do job viaja verbatim pro prompt do agente de render
(`buildVideoPrompt` em `mkivideos/src/queue.ts`), que roda como sessêo `claude -p` completa com
acesso a filesystem. Entêo o **bot** (nêo o mkivideos) escolhe de antemêo um caminho absoluto e
instrui o agente a salvar a narraçêo ali:

- Flag `narracao` (sinônimo `texto`) no parser e no fallback Claude (`interpret.ts`).
- No `submit()` (`bot.ts`), quando `narracao=true`: gera `<NARRACOES_DIR>/<timestamp>-<slug>.txt`
  (slug do assunto, sem espaço/acento), cria o diretório (`mkdirSync`), e anexa ao `input` do job
  uma frase em PT-BR pedindo pro agente TAMBÉM salvar a narraçêo completa (texto puro, em ordem de
  cena) nesse caminho exato. Mesma restriçêo da instruçêo de pesquisa: uma frase só, sem quebra de
  linha, sem token começando com `--` (o CLI do mkivideos re-splita o input em argv). O caminho nêo
  pode ter espaço — se `NARRACOES_DIR` tiver espaço, o submit falha com erro claro em vez de gerar
  um job corrompido.
- **Por que o bot escolhe o caminho, e nêo o mkivideos**: quando `--pasta` é um diretório, o
  mkivideos renderiza pra `renders/<name>.mp4` e só move o `.mp4` pro destino — um arquivo escrito
  do lado seria abandonado. O bot escolhendo um caminho absoluto de antemêo evita qualquer
  acoplamento com os internos de render/move do mkivideos.
- `state.ts` guarda `narracao_path` (nullable) por job.
- `watcher.ts`: quando um job termina em `done` com `narracao_path` setado, checa se o arquivo
  existe. Se sim, a mensagem de conclusêo avisa "enviando a seguir" e o watcher chama o dep
  opcional `sendNarration(chatId, path)` — a decisêo entre mandar como mensagem (texto cabe em
  ~3500 chars, com folga do limite de 4096 do Telegram) ou como documento é feita na implementaçêo
  desse dep (`index.ts`, `bot.api.sendMessage`/`sendDocument`). Se o arquivo nêo existe (agente
  ignorou a instruçêo), a mensagem de conclusêo diz isso explicitamente — nunca afirma que a
  narraçêo foi entregue quando nêo foi. Falha ao entregar a narraçêo é best-effort: nunca derruba
  nem atrasa o aviso principal de conclusêo, que já foi persistido antes.

## Transcriçêo opcional (flag `transcrever`)

**Adicionado em 2026-07-17.** Até aqui o bot respondia "nêo transcrevo o áudio original de
vídeos" a qualquer pergunta de capacidade — verdade só das *skills registradas* do mkivideos, nêo
do ecossistema: o `ARCKHÉvox` (`~/projetos/ARCKHÉvox`) já baixa vídeo (`baixar_v1.py`, TikTok/
Instagram/YouTube/+1000 sites) e transcreve com Whisper local (`transcrever_v1.py`), e o
`openpcbot` (sibling) já delega isso pro agente de render.

**Mesmo padrêo de `pesquisa`/`narracao` — nenhuma skill nova no mkivideos, nenhuma mudança no
mkivideos.** O `input` do job viaja verbatim pro prompt do agente de render (`buildVideoPrompt`
em `mkivideos/src/queue.ts`), que roda como sessêo `claude -p` completa (sem `--allowedTools`,
`mkivideos/src/cli-lib.ts`) com acesso a filesystem e ferramentas — inclusive pra rodar os
scripts do ARCKHÉvox. Uma instruçêo embutida no `input` chega até esse agente, que decide como
executar.

- Flag `transcrever` (sinônimos `transcricao`/`transcriçêo`) no parser (`parser.ts`) e no
  fallback Claude (`interpret.ts`), default `false`.
- No `submit()` (`bot.ts`), quando `transcrever=true`, anexa ao `input` do job uma frase em
  PT-BR (`TRANSCRIPTION_INSTRUCTION`) instruindo o agente a, ANTES de escrever o roteiro, baixar
  o áudio do link de origem e transcrever localmente com o ARCKHÉvox (`baixar_v1.py` +
  `transcrever_v1.py`, Whisper local, em `~/projetos/ARCKHÉvox`) e usar essa transcriçêo como base
  factual do vídeo. Mesma restriçêo das instruções de pesquisa/narraçêo: uma frase só, sem quebra
  de linha, sem token começando com `--` (o CLI do mkivideos re-splita o input em argv). Combina
  livremente com `pesquisa`/`narracao`/`livesN` na mesma instruçêo.
- `state.ts` guarda `transcrever` (booleano) por job — mesmo padrêo de `pesquisa` — só pra a
  notificaçêo de conclusêo poder indicar `🎙️ com transcriçêo pedida`.
- **Honestidade**: a transcriçêo acontece DENTRO do job de render, fora da visibilidade do bot.
  Se o ARCKHÉvox falhar, o JOB falha e aparece via `/status`/`/enviar` como qualquer outra falha —
  o bot nunca afirma que uma transcriçêo foi produzida, só que foi *pedida* (`watcher.ts`:
  "com transcriçêo pedida", nêo "transcrito com sucesso").
- `help.ts`/`skillsText`/`helpText` (a mesma fonte real usada por `/help`, `/skills`, e pela
  resposta de perguntas de capacidade em `answer.ts`) documentam a flag — a resposta a "você
  consegue transcrever o áudio de um reel?" deixou de negar a capacidade.

## Skill `reel` e destino cópia-vs-move (`mover`)

**Adicionado em 2026-07-17.** O daemon `mkivideos` ganhou a skill `reel-edita-ARCKHÉ`
(`~/projetos/mkivideos`, commit `eaa02c7`, READ-ONLY pro bot): a partir de um MP4 de avatar
HeyGen, monta um reel 9:16 empilhado. Só com o avatar gera o explicador (Modo 2, default); com
`visuais` usa o Modo 3 (visuais) em vez do explicador; avatar+explicador juntos = só compose
(Modo 1, nêo exposto pelo bot).

- `config/skills.json`: `reel` → `mkiSkill: "reel"`, `queue: "video"` (é render pesado, serializa
  na mesma fila do `explicativo`, NêO ganhou fila própria).
- **Input é o CAMINHO do MP4 de avatar** (nêo um assunto/link como as outras skills), passado de
  duas formas:
  - **caminho no texto** (`reel: /home/.../avatar.mp4 | lives3`) — forma primária, já que avatares
    HeyGen costumam passar de 20 MB (limite de download de bot do Telegram).
  - **anexo** — o usuário manda o `.mp4` com legenda **`reel`** (bare, sem `assunto:` — o "input"
    do job é o próprio arquivo) ou `reel | campos`; só funciona <20 MB. `bot.ts`
    (`reelCaptionLine`) detecta esse formato ANTES do fluxo genérico de anexo (que anexaria o
    caminho como NOTA ao input de outra instruçêo — aqui o caminho É o input).
  - `parser.ts` valida `existsSync(input)` pra `skill === 'reel'` antes de aceitar a instruçêo —
    caminho inexistente é recusado com mensagem clara; a forma anexo sempre passa (o arquivo já
    foi baixado antes do parse).
- Campos do `reel`: `livesN` (destino), `mover` (move em vez de copiar), `visuais` (Modo 3).
  `submit()` (`bot.ts`) anexa ao `input` do job UMA frase (`reelInstruction`, mesma restriçêo de
  pesquisa/narraçêo/transcriçêo: sem quebra de linha, sem token `--…`) reforçando o caminho do
  avatar e, se `visuais`, embutindo a troca pro Modo 3 na MESMA frase.

**Cópia por default, move só com `mover`** — a primeira vez que o bot passa a diferenciar os
dois. Todo comando anterior (`explicativo`/`curso`/`demo`/`transcrever`/`dublar`) continua
passando `--pasta <dest>` pro CLI do mkivideos, que MOVE o resultado — comportamento inalterado.
Para `reel`, `buildAddArgs` (`skills.ts`) NUNCA passa `--pasta` (mesmo com `dest` setado): a
skill escreve em `~/projetos/output/<slug>/` (convençêo própria) e é o **watcher do bot**
(`watcher.ts`, `applyReelDest`) quem copia ou move o artefato depois do job chegar em `done`:

- sem `mover` (default): `copyFileSync` de `result_path` pra `<dest>/<basename>` — mantém o
  original, cria o diretório de destino se faltar (`mkdirSync recursive`).
- com `mover`: copia e depois `unlinkSync` no original (mesmo efeito líquido de mover).
- sem destino nenhum: watcher nêo mexe em nada, o reel fica só em `~/projetos/output/`.
- **idempotência de MOVE**: se uma tick anterior já moveu o arquivo mas o `notify` falhou depois
  (o job continua pendente até o notify ter sucesso — mesma garantia once-only de sempre), a tick
  seguinte detecta que o original sumiu e o destino já existe, e trata como sucesso sem tentar de
  novo.
- a mensagem de conclusêo (`doneMessage`) SEMPRE reflete o resultado real: `📋 copiado para
  lives3` / `📦 movido para lives3` (sucesso) ou `⚠️ falha ao copiar/mover para lives3: <erro> —
  arquivo original em <path>` (falha — nunca afirma sucesso que nêo aconteceu, e o caminho
  original nunca é perdido da mensagem).
- `state.ts`: coluna nova `mover` (booleano, default `false`) em `tracked_jobs`, migraçêo aditiva
  (`ALTER TABLE ... ADD COLUMN`, diferente da recriaçêo usada pra `queue` — aqui nêo há PK
  envolvida, entêo é segura sem perda de dado). `TrackedJob.mover` mirra como `dest`/`pesquisa` já
  sêo rastreados.

### Modo pasta (batch) do `/reel`

**Adicionado em 2026-07-18.** `/reel <caminho>` aceita um DIRETÓRIO em vez de um MP4 — enfileira
UM job de reel por vídeo dentro da pasta, aplicando a MESMA descriçêo/flags (`visuais`/`mover`/
`livesN`/descriçêo livre) a todos. Nêo reimplementa enfileiramento: cada arquivo passa pelo MESMO
`submit()` do modo arquivo único, num loop.

- Detecçêo: `isDirectoryPath()` (`bot.ts`) — `statSync(path).isDirectory()`, `false` em vez de
  lançar se o caminho nêo existir/nêo puder ser acessado. Só entra em modo pasta se `skill ===
  'reel'` e o path resolvido for diretório; path de arquivo segue o fluxo de sempre, inalterado.
- Listagem: `listVideoFiles()` — `readdirSync` NêO recursivo (só topo), filtra extensões
  `.mp4 .mov .m4v .webm` (case-insensitive), ignora dotfiles/ocultos, ordena por nome (ordem
  estável de enfileiramento).
- `submitReelFolder()` (`bot.ts`, exportada) faz UM `ping()` pra fila inteira (nêo 1 por vídeo,
  reusa a mesma cache `ensurePing` de `processInstructionText`), chama `submit()` pra cada arquivo
  (mesmo `Instruction`, só trocando `input` pelo caminho do vídeo) e monta a resposta-resumo.
- Resposta: `📥 N reels na fila: V#X…V#Y` (intervalo de ids, nunca lista N refs — evita estourar
  os 4096 do Telegram mesmo com muitos jobs; `safeReply` ainda protege o resto da mensagem).
- Pasta vazia (zero vídeos): resposta clara, nada enfileirado.
- Acima de `REEL_BATCH_WARN_THRESHOLD` (30, const em `bot.ts`): ainda enfileira todos, mas
  prepende um aviso — a fila serializa (concorrência 1) e cada reel é um render longo.
- Erro de permissêo ao ler a pasta (`readdirSync` lança): resposta `❌` clara, nêo derruba o
  processo.
- Cada reel enfileirado é um job independente (próprio V#, própria linha em `tracked_jobs`) — a
  fila já serializa (concorrência 1), entêo "um por vez" é automático, sem nenhum agendamento
  novo no bot.
- `help.ts` documenta o modo pasta na seçêo do `reel`.

## Duas filas (`mkivideos` + `mkitexto`) e ids prefixados

**Adicionado em 2026-07-17.** As skills `transcrever` e `dublar` (novas, delegam ao `ARCKHÉvox` —
download + Whisper local + dublagem IA) rodam em **minutos**, contra ~15min de um render. Com uma
única fila FIFO de concorrência 1, "me dá o texto desse reel" esperava horas atrás de renders —
inaceitável pra um pedido que deveria ser quase instantâneo. Uma segunda fila também isola
restart/falha: um travamento na fila de vídeo nêo derruba a de texto, e vice-versa.

**Duas instâncias do MESMO daemon `mkivideos`** (código idêntico, sem fork):

| | fila de vídeo | fila de texto |
|---|---|---|
| systemd | `mkivideos.service` | `mkitexto.service` |
| dashboard | `http://localhost:3142` | `http://localhost:3143` |
| DB (`MKIVIDEOS_DB`) | `mkivideos.db` | `mkitexto.db` |
| skills | `explicativo`, `curso`, `demo` (render) | `transcrever`, `dublar` (ARCKHÉvox) |

Mesmo binário (`MKIVIDEOS_DIR`) e mesmo token (`MKIVIDEOS_TOKEN`) pras duas — só DB e dashboard
mudam. `Config` ganhou `mkiTextoDb`/`mkiTextoDash` (`.env`: `MKITEXTO_DB`, `MKITEXTO_DASH`,
defaults `~/projetos/mkivideos/mkitexto.db` e `http://localhost:3143`). `MKIVIDEOS_TOKEN`
continua **sem default no código** — só existe no `.env`.

**Roteamento é SEMPRE table lookup, nunca decisêo do modelo.** `config/skills.json` ganhou o
campo `queue: "video" | "texto"` em cada entrada; `SkillDef.queue` é a ÚNICA fonte usada por
`bot.ts` (`queueForSkill(skill, defs)`) pra decidir qual `QueueClient` (`deps.videoClient` /
`deps.textoClient`) recebe o `add()` — nem o parser nem o fallback Claude decidem isso; eles só
produzem `instr.skill`, que é sempre a mesma string cadastrada em `skills.json`.

**Ids sêo por-DB — `#1` existe nas duas filas.** Antes disso um `jobId` sozinho identificava um
job sem ambiguidade; com dois bancos, um `V#48` e um `T#48` sêo jobs completamente diferentes que
por acaso têm o mesmo número. Mudanças:

- `state.ts`: `TrackedJob` ganhou `queue: 'video' | 'texto'`; a chave primária da tabela
  `tracked_jobs` virou o PAR `(queue, job_id)` — nêo dá pra alterar a PK de uma tabela existente
  com `ALTER TABLE` no SQLite, e como essa tabela é só um CACHE de rastreamento (a fila real vive
  no daemon mkivideos, nunca é fonte de verdade), a migraçêo é "detecta schema antigo (sem coluna
  `queue`) → `DROP TABLE` + recria limpo" em vez de uma migraçêo de dados. Perda aceitável em dev;
  nêo existe estado de produçêo acumulado nessa tabela que precise sobreviver.
- **`src/jobref.ts` (módulo novo)**: `formatJobRef({queue, jobId})` → `"V#48"` / `"T#7"` — o id
  user-facing usado em TODA notificaçêo e resposta de comando. `parseJobRef(raw)` aceita `V5`,
  `V#5`, `v5`, `v#5` (case-insensitive, `#` opcional). `resolveJobArg(arg, tracked)` resolve o
  argumento de `/status`/`/cancelar`/`/enviar`:
  - id **prefixado** → sempre inequívoco, resolve direto (nem precisa estar rastreado).
  - id **nu** → só resolve se bater com exatamente UMA fila entre os jobs rastreados do chat
    (`StateStore.forChat`); se nêo achar nenhum, ou achar em duas, **nunca adivinha** — devolve
    `notfound`/`ambiguous` e o comando responde pedindo pra especificar o prefixo, sem agir em
    nenhuma das duas.
- `watcher.ts`: `WatcherDeps.queues: QueueSource[]` (um `{queue, jobs, jobById}` por fila) — o
  `tick()` agrupa os jobs pendentes por fila e só consulta o `jobs()`/`jobById()` da fila
  correspondente (um jobId de vídeo nunca é buscado na fila de texto). Falha de poll numa fila nêo
  afeta a outra. `doneMessage`/`failMessage` usam `formatJobRef` com `tracked.queue` — toda
  notificaçêo mostra o id prefixado.
- `bot.ts`: `/fila` e `/status` (sem argumento) mostram as DUAS filas lado a lado, rotuladas (🎬
  vídeo / 📝 texto). `/status`, `/cancelar`, `/enviar` com argumento passam por
  `resolveJobArg`/`formatJobRef` antes de tocar em qualquer `QueueClient`.
- `answer.ts`: `buildAnswerContext` recebe os DOIS clientes e devolve `{video, texto}` (cada um
  com `filaText`/`statsText`/`unreachable` independente) em vez de um único bloco — uma fila fora
  do ar nêo apaga a informaçêo da outra na resposta a uma pergunta em texto livre.
- **Gate do `ping()` é por fila, nêo global**: `processInstructionText` mantém um `ensurePing`
  memoizado por `Queue` (no máximo 1 ping por fila por mensagem) — um submit de vídeo funciona
  normalmente mesmo com a fila de texto fora do ar, e vice-versa; só a instruçêo daquela fila
  específica é recusada com aviso claro.

**Naming caveat — NêO foi "corrigido" (proposta rejeitada):** `transcrever` existe de duas formas
que parecem a mesma coisa mas nêo sêo:
- **CAMPO** de um job de VÍDEO (`explicativo: <link> | transcrever`) — o vídeo usa o áudio de
  origem como base factual, mas o resultado ainda é um vídeo.
- **SKILL** própria, fila de TEXTO (`transcrever: <link>`) — nêo gera vídeo nenhum, devolve só o
  texto falado.

Sêo distinguíveis por posiçêo no parser (skill = antes do `:`; campo = depois do `|`) e o parser
já trata os dois corretamente sem ambiguidade de código — só de nome. Renomear foi cogitado e
**recusado** pelo usuário; a mitigaçêo é `/help` explicar a diferença numa linha clara em vez de
mexer no código.

## Interpretaçêo parcial

**Corrigido em 2026-07-16** (bug do smoke test): um pedido como `<url> crie um vídeo explicativo
... e me retorne os vídeos e a narraçêo em texto` batia no fallback Claude, que via a parte "e a
narraçêo em texto" como algo fora do escopo das skills e recusava o pedido **inteiro**, sem
enfileirar nada — mesmo a parte do vídeo mapeando perfeitamente pra skill `explicativo`.

Root cause: o prompt antigo dizia "se o pedido NêO mapear pra nenhuma skill, responda RECUSAR" e o
Claude interpretava "tem uma parte extra" como "nêo mapeia".

Fix: o prompt agora instrui o Claude a extrair todo job que consiga mapear e reservar `RECUSAR:`
só pra quando **nada** no pedido mapeia pra skill registrada (ex.: "jogue xadrez comigo"). O
contrato de resposta aceita dois formatos — o array simples de sempre, OU um envelope
`{"jobs": [...], "ignorado": "<texto curto ou null>"}` — pra o Claude poder reportar o que nêo vai
fazer sem bloquear o que dá pra fazer. `interpretFreeText` devolve `{ok:true, instrs, ignorado?}`
e `bot.ts` acrescenta uma linha `⚠️ nêo vou fazer: <ignorado>` na resposta, junto com a confirmaçêo
normal dos jobs enfileirados. Com a feature de narraçêo (acima), o próprio exemplo do smoke test
deixou de precisar de `ignorado`: "vídeo + narraçêo em texto" agora mapeia integralmente pra
`explicativo` com `narracao: true`.

A regra que nêo mudou: o bot nunca cria conteúdo fora de uma skill registrada — enfileirar o que
mapeia e recusar o resto respeita isso tanto quanto recusar o pedido inteiro respeitava.

## Perguntas sobre o serviço

**Adicionado em 2026-07-16/17** (feature pedida pelo usuário: "quero que ele responda quando
alguém perguntar algo relacionado com o serviço, tipo terminou, vc copiou ou moveu, quanto falta —
como vc tem o log pode saber de coisas feitas").

Antes, QUALQUER texto livre que nêo casasse com o parser leve caía direto em `interpretFreeText`,
que só sabia extrair jobs de vídeo ou recusar. Uma pergunta como "terminou?" virava uma recusa
("nêo deu: ..."), o que é errado — o bot já tem tudo que precisa pra responder.

**Classificaçêo (`interpret.ts`):** o mesmo prompt/chamada `claude -p` do fallback agora também
classifica o texto em 3 categorias antes de decidir o formato de resposta — pedido de vídeo,
pergunta sobre o serviço, ou nem um nem outro (`RECUSAR:`). Isso é feito **numa única chamada**,
sem round-trip extra: o prompt pede ao Claude que responda `{"pergunta": "<texto da pergunta>"}`
quando for categoria 2, mantendo os formatos já existentes (`{"jobs":[...], "ignorado":...}` e o
array legado) pra categoria 1. `interpretFreeText` devolve um union discriminado:

```ts
type InterpretResult =
  | { ok: true; kind: 'jobs'; instrs: Instruction[]; ignorado?: string }
  | { ok: true; kind: 'question'; question: string }
  | { ok: false; error: string };
```

**Resposta (`src/answer.ts`, módulo novo):**
- `buildAnswerContext(chatId, client, state, logFile, tailLines=150)` junta os fatos disponíveis:
  `fila()`/`stats()` ao vivo do `QueueClient` (se a fila estiver acessível), os jobs rastreados
  **desse chat** via `StateStore.forChat(chatId)` (novo método — nunca inclui jobs de outro chat,
  mesmo allowlisted), e o **tail do log** via `readLogTail()`. `readLogTail` nunca lê o arquivo
  inteiro pra memória — abre um file descriptor e lê só os últimos `chunkBytes` (default
  200 KB, bem abaixo do teto de 5 MB do log) a partir do fim, corta a primeira linha (pode estar
  truncada no meio) e mantém só as últimas `maxLines` (default 150), truncando linhas individuais
  muito compridas. Tolerante a log ausente/vazio/ilegível — nunca lança.
- `answerQuestion(question, ctx, run: ClaudeRunner)` manda um prompt pro `ClaudeRunner` injetado
  pedindo resposta em PT-BR, curta e factual, **só com base no contexto fornecido** — instruído a
  dizer explicitamente quando nêo sabe, em vez de inventar, e a nunca expor caminhos de `.env`,
  tokens/credenciais, ou o log cru (resume em linguagem natural). Reusa o mesmo `ClaudeRunner`
  injetado em `deps.claude` — nenhum teste dispara o binário `claude` real.
- **`bot.ts`**: quando `interpret()` devolve `kind: 'question'`, chama `buildAnswerContext` +
  `answerQuestion` e responde com o texto — nunca cai no caminho de `submit()`, entêo uma pergunta
  **nunca enfileira nada** (uma das 4 garantias de "nada é criado fora de uma skill registrada").
  Pergunta e resposta (truncadas) sêo logadas.
- **Gate do `ping()` nêo bloqueia perguntas**: antes, um único `ping()` no topo do handler
  `message:text` recusava a mensagem inteira ("fila indisponível") sempre que o mkivideos estava
  fora do ar, mesmo pra uma pergunta — que nêo depende da fila viva (log + state local já bastam).
  Agora o `ping()` é checado **sob demanda** (helper `ensurePing()`, memoizado por mensagem — no
  máximo uma chamada) só quando existe de fato um job pra submeter (linha estruturada `skill:` ou
  resultado `kind:'jobs'` do fallback). Uma pergunta é respondida mesmo com a fila fora do ar;
  `buildAnswerContext` marca `queueUnreachable: true` nesse caso e o prompt instrui o Claude a
  avisar isso na resposta em vez de inventar dados da fila.

## Log

**Adicionado em 2026-07-16.** Antes disso o bot só escrevia em stdout e nunca registrava as
instruções recebidas — durante o smoke test isso tornou um bug real difícil de diagnosticar.

`src/log.ts` (sem dependência nova): grava linhas com timestamp em `LOG_FILE` **e** ainda em
stdout/stderr (`console.log`/`console.error`), entêo `journalctl` continua funcionando sob
systemd. Guarda de tamanho: antes de cada append, se o arquivo já passou de `LOG_MAX_BYTES`, ele é
renomeado pra `<file>.1` (substituindo qualquer `.1` anterior) e um arquivo novo começa vazio —
mantém exatamente UM backup, nunca mais, entêo o disco fica limitado a ~2× o máximo. Nunca lança
pro chamador: se o log em disco falhar (disco cheio, permissêo), o erro é engolido e o bot segue
rodando. Configuraçêo: `LOG_FILE` (default `<projeto>/ARCKHÉccvbot.log`), `LOG_MAX_BYTES` (default
5.000.000). O token do bot e qualquer segredo nunca sêo logados.

Pontos instrumentados: início do bot, cada instruçêo recebida (chat id + texto truncado), cada
resultado de enfileiramento (job id ou erro), cada recusa + motivo, cada notificaçêo enviada ou
falha, tentativas de acesso nêo autorizado (antes só `console.warn` no middleware de allowlist), e
erros capturados por `bot.catch()`.

## Documentos anexados (bug: anexo ficava sem resposta nenhuma)

**Corrigido em 2026-07-17.** Um `.md` (ou qualquer outro arquivo) mandado como anexo caía direto
no vazio: `bot.ts` só registrava `bot.on('message:text')`, e um documento chega como
`message:document` — o handler nunca disparava, o usuário nêo recebia nem erro nem confirmaçêo
(indistinguível de o bot ter travado).

**Handler novo (`bot.on('message:document')`):**
- Passa pelo mesmo `bot.use()` de allowlist (roda antes de todo handler) — chat fora da lista
  continua sem NENHUMA resposta, igual ao texto.
- Loga chat id, nome do arquivo e tamanho (nunca o token).
- Tamanho: recusa (`❌`) acima de 5 MB **sem baixar nada** — o `file_size` já vem no update do
  Telegram, entêo o cap é checado antes de qualquer chamada de rede (é um anexo de instruçêo,
  texto, nêo mídia grande).
- Sem legenda: nunca inventa um job — responde perguntando o que fazer com o arquivo e lista
  `/skills`.
- Com legenda: baixa o arquivo (`src/media.ts`, `downloadDocument` injetado — mesmo padrêo de
  `ClaudeRunner`/`QueueClient`: implementaçêo real só em `index.ts`, testes usam fake, nenhum
  teste bate na API do Telegram) pra `ANEXOS_DIR` (config nova, default
  `<projeto>/anexos`), com nome sanitizado + prefixo de timestamp (`src/media.ts`,
  `sanitizeAnexoFilename`/`anexoFilename`): `basename()` mata path traversal, remove espaço e
  acento, tira qualquer `-` do início do nome (evita virar um token `--flag` quando o CLI do
  mkivideos re-splita o input em argv), mantém a extensêo original em minúsculo.
- A legenda + o caminho baixado reusam o MESMO pipeline do texto (`processInstructionText`,
  funçêo interna compartilhada entre `message:text` e `message:document` — nêo existe um segundo
  caminho de submit): se a legenda casar o formato estrito (`explicativo: ...`), vira job
  estruturado; senêo vai pro fallback Claude como texto livre. Em ambos os casos, uma frase é
  anexada ao "input" do job resolvido (`documentInstruction`, mesma restriçêo de
  `RESEARCH_INSTRUCTION`/`narrationInstruction`: uma frase só, sem quebra de linha, sem token
  `--…`) apontando o agente de render pro caminho absoluto do arquivo como fonte/base do vídeo.
- `ANEXOS_DIR` com espaço no caminho recusa o anexo com erro claro (mesma guarda que
  `NARRACOES_DIR`).

## Perguntas sobre capacidades (bug: recusadas mesmo sendo respondíveis)

**Corrigido em 2026-07-17.** Uma pergunta como "você consegue transcrever o áudio de um reel do
Instagram?" caía em `RECUSAR:` — o classificador (`interpret.ts`) só sabia 3 categorias (pedido de
vídeo, pergunta sobre fila/jobs, ou recusa) e uma pergunta sobre CAPACIDADE do bot nêo casava com
nenhuma, apesar do bot ter tudo que precisa pra responder (skills registradas + texto do `/help`).

**Fix:** a categoria 2 do prompt de classificaçêo (`buildInterpretPrompt`) foi ampliada pra cobrir
"pergunta sobre o serviço/jobs OU sobre as capacidades do bot (o que ele consegue ou nêo fazer)" —
mesmo formato de resposta `{"pergunta": ...}`, sem novo `kind` no union (menos superfície). `
RECUSAR:` continua reservado só pra quando nada mapeia pra skill E nêo é pergunta de nenhum tipo
(ex.: "jogue xadrez comigo").

`buildAnswerContext` (`src/answer.ts`) ganhou os parâmetros `defs`/`dests` e um campo novo
`capabilitiesText` (= `skillsText(defs)` + `helpText(defs, dests)`, a MESMA fonte real usada pelos
comandos `/skills` e `/help`) — assim a resposta de "o que você sabe fazer" é sempre ancorada nas
skills de verdade, nunca inventada. O prompt de `buildAnswerPrompt` instrui o Claude a responder
com base SOMENTE nessa seçêo quando a pergunta for de capacidade, e a dizer PLANAMENTE o que ele
NêO faz em vez de prometer algo fora das skills registradas.

## Comandos

| Comando | Açêo |
|---|---|
| `/fila` | running + queued com posiçêo, das DUAS filas (vídeo + texto) |
| `/status [id]` | id prefixado (`V#12`/`T#7`) → detalhe desse job; sem id → visêo geral + stats das DUAS filas |
| `/cancelar <id>` | cancela job ainda na fila (id prefixado) |
| `/enviar <id>` | manda o arquivo no chat (id prefixado; ≤50 MB, acima responde só o caminho) |
| `/skills` | lista as skills registradas, com a fila de cada uma |
| `/help` | ajuda: formato das instruções, exemplos, as duas filas, ids prefixados, todos os comandos |
| (texto) | uma instruçêo por linha → um job por linha, roteado pra fila da skill |

Ids sem prefixo (`/status 5`) resolvem automaticamente **só** se o número for único entre os jobs
rastreados do chat; se existir em vídeo e em texto ao mesmo tempo, o bot pergunta qual em vez de
adivinhar (ver seçêo "Duas filas" acima).

## Configuraçêo (`.env`, fora do git)

```
TELEGRAM_BOT_TOKEN=...
ALLOWED_CHAT_IDS=123456789          # separados por vírgula
MKIVIDEOS_DIR=~/projetos/mkivideos  # binário/CLI compartilhado pelas duas filas
MKIVIDEOS_DB=~/projetos/mkivideos/mkivideos.db      # fila de vídeo
MKIVIDEOS_DASH=http://localhost:3142                # fila de vídeo
MKITEXTO_DB=~/projetos/mkivideos/mkitexto.db        # fila de texto
MKITEXTO_DASH=http://localhost:3143                 # fila de texto
MKIVIDEOS_TOKEN=...                 # mesmo token pras duas filas; sem default no código
POLL_INTERVAL_SECONDS=60
NARRACOES_DIR=~/projetos/ARCKHÉccvbot/narracoes  # default; sem espaço no caminho
ANEXOS_DIR=~/projetos/ARCKHÉccvbot/anexos        # default; documentos anexados por usuário, sem espaço no caminho
LOG_FILE=~/projetos/ARCKHÉccvbot/ARCKHÉccvbot.log
LOG_MAX_BYTES=5000000
```

## Erros e casos-limite

- mkivideos fora do ar (`ping` falha) → responde na hora "fila indisponível", nêo perde a
  instruçêo silenciosamente.
- Destino `livesN` inexistente (ex.: `lives99`) → recusa no submit listando os válidos
  (descobertos por glob em `~/projetos/yt-pub-lives*`).
- Move falha (disco, permissêo) → notifica falha do move mas mantém o caminho original
  do vídeo na mensagem.
- Fallback Claude nêo mapeia pra skill registrada → recusa com explicaçêo + `/help`.
- Restart do bot → watcher retoma dos jobs pendentes no SQLite local (nada em memória).

## Testes

- **vitest**: parser (formato, múltiplas linhas, campos em ordem variada, destino
  inválido, flag pesquisa), mapeamento `livesN` → caminho, registro de skills.
- **Smoke manual**: fluxo ponta a ponta com 1 job real (submit → fila → done → move →
  notificaçêo) e 1 recusa (skill inexistente).

## Fora de escopo (agora)

- Skill de carrossel (aguarda `timesmkt3`); entra depois via config.
- Cliente HTTP v2 do mkivideos (quando existir `POST /jobs`, trocar o wrapper é isolado
  em `queue-client.ts`).
- Dashboard próprio (o mkivideos já tem).
