[![arckhe-ccvbot — ARCKHÉ AI](capa/capa.png)](https://linnoff88-dev.github.io/arckhe-ccvbot/)

# inemaccvbot

Bot Telegram (`@inemaccvbot`) que serve de **cliente fino** da fila de vÃ­deos
[mkivideos](https://linnoff88-dev.github.io/arckhe-ccvbot/). Recebe instruÃ§Ãµes em texto (uma por linha = um job), traduz para
comandos da fila, acompanha o andamento e avisa quando cada vÃ­deo fica pronto.

- Spec: [`docs/superpowers/specs/2026-07-16-inemaccvbot-design.md`](docs/superpowers/specs/2026-07-16-inemaccvbot-design.md)
- Plano: `docs/superpowers/plans/2026-07-16-inemaccvbot.md`
- Guia publicado (landing + passo a passo): https://linnoff88-dev.github.io/arckhe-ccvbot/guia/

## 1. O que Ã© / o que nÃ£o Ã©

O inemaccvbot **nÃ£o renderiza vÃ­deo nenhum**. Ele nÃ£o tem motor de fila prÃ³prio, nÃ£o sabe
gerar roteiro, imagem ou narraÃ§Ã£o â€” tudo isso Ã© feito pelo daemon **mkivideos**, que roda como
serviÃ§o systemd separado e Ã© o dono de verdade da fila (`video_jobs`), do worker e do render.

O bot faz trÃªs coisas:

1. **Traduz** uma instruÃ§Ã£o de texto (formato semi-estruturado, ou texto livre interpretado por
   Claude) em um comando `mkivideos add`.
2. **Consulta** a fila (posiÃ§Ã£o, status, stats) via CLI/API do mkivideos.
3. **Vigia** os jobs que ele mesmo enfileirou e avisa no Telegram quando terminam â€” com nome,
   caminho, duraÃ§Ã£o, destino e (se pedido) a narraÃ§Ã£o em texto.

E o bot **nunca cria conteÃºdo fora de uma skill registrada**: uma instruÃ§Ã£o que nÃ£o mapeia para
nenhuma das skills em `config/skills.json` Ã© recusada com explicaÃ§Ã£o, nunca "inventada" via
texto livre.

## 2. DependÃªncias

| DependÃªncia | Por quÃª |
|---|---|
| **Node** | testado com Node 24 (`v24.13.0` no ambiente de desenvolvimento); `tsconfig.json` compila para `ES2022`/`NodeNext`, entÃ£o qualquer Node â‰¥ 20 (LTS ativo) deve funcionar. O guia publicado recomenda Node 20+. |
| **npm** | instala as dependÃªncias e roda os scripts do `package.json`. |
| **DUAS instÃ¢ncias do daemon mkivideos rodando** â€” `mkivideos.service` (`systemctl --user status mkivideos`, fila de vÃ­deo: `explicativo`/`curso`/`demo`, dashboard `:3142`) **e** `mkitexto.service` (`systemctl --user status mkitexto`, fila de texto: `transcrever`/`dublar` via inemavox, dashboard `:3143`) | sÃ£o o motor das duas filas e donos do render/download. O bot faz `ping()` (`GET /api/stats` de cada dashboard) SEPARADAMENTE por fila antes de aceitar uma instruÃ§Ã£o â€” se sÃ³ uma das duas estiver fora do ar, o bot **recusa apenas as instruÃ§Ãµes dessa fila** e segue aceitando normalmente as da outra. RepositÃ³rio: [`~/projetos/mkivideos`](https://linnoff88-dev.github.io/arckhe-ccvbot/) (mesmo binÃ¡rio pras duas instÃ¢ncias, sÃ³ o `MKIVIDEOS_DB`/dashboard mudam â€” ver seÃ§Ã£o 8 "Instalar o `mkitexto.service`" abaixo). |
| **CLI `claude`** | usado em dois pontos: (1) o bot chama `claude --model opus -p <prompt>` para interpretar texto livre que nÃ£o bate no parser leve (`src/interpret.ts`); (2) o prÃ³prio agente de render do mkivideos roda como uma sessÃ£o `claude -p` â€” Ã© essa sessÃ£o, sem `--allowedTools`, que dÃ¡ ao vÃ­deo acesso Ã  web quando a flag `pesquisa` Ã© usada, e que baixa/transcreve via inemavox para `transcrever`/`dublar`. Sem o `claude` no PATH, nada disso funciona. |
| **Skills instaladas** â€” vÃ­deo: `video-explicativo`, `videos-cursos-arckhe`, `video-demonstrativo`; texto: os scripts do **inemavox** (`~/projetos/inemavox`, download + Whisper local + dublagem) | o bot sÃ³ **nomeia** essas skills nos comandos que manda pro mkivideos/mkitexto (`config/skills.json`, campo `queue` decide qual fila); quem precisa tÃª-las instaladas e utilizÃ¡veis Ã© o agente de render, nÃ£o o bot. |
| **Token de bot do Telegram** (`@BotFather`) + **seu chat id** | credenciais de acesso â€” ver seÃ§Ã£o de instalaÃ§Ã£o para como obter cada um. |
| **Pastas `yt-pub-lives<N>`** | sÃ³ sÃ£o necessÃ¡rias se vocÃª usar o campo `livesN` (destino) numa instruÃ§Ã£o. Sem elas, o vÃ­deo fica no output padrÃ£o da skill mesmo. |
| **`better-sqlite3`, `dotenv`, `grammy`** (deps de produÃ§Ã£o) | `grammy` Ã© o client de Telegram (long-polling); `dotenv` carrega o `.env`; `better-sqlite3` guarda o estado local (`job id â†” chat id/flags`) num `state.db` â€” Ã© um binÃ¡rio nativo, entÃ£o `npm i` compila um addon C++ para a sua plataforma (precisa de toolchain de build; em geral jÃ¡ vem pronto via prebuilt binary do pacote). |

## 3. InstalaÃ§Ã£o passo a passo

```bash
git clone <url-do-repo> inemaccvbot
cd inemaccvbot
npm i
cp .env.example .env
```

Edite o `.env` preenchendo pelo menos `TELEGRAM_BOT_TOKEN` e `ALLOWED_CHAT_IDS` (ver tabela
completa na seÃ§Ã£o 4). O token vem do **@BotFather** no Telegram (`/newbot` ou `/token` num bot
jÃ¡ existente).

### Descobrindo seu chat id

**Cuidado com a armadilha**: o bot **exige** `ALLOWED_CHAT_IDS` para sequer subir (ver
`src/config.ts` â€” `loadConfig` lanÃ§a erro se a variÃ¡vel estiver ausente). Ou seja, vocÃª **nÃ£o
consegue** descobrir seu chat id rodando o bot e olhando o log dele, porque ele nem inicia sem
essa variÃ¡vel jÃ¡ preenchida.

O jeito que funciona Ã© perguntar direto pra API do Telegram, usando o prÃ³prio token do bot:

1. Mande qualquer mensagem para o seu bot no Telegram (ele ainda nÃ£o vai responder, tudo bem).
2. Rode:

   ```bash
   curl "https://api.telegram.org/bot<SEU-TOKEN>/getUpdates?timeout=25"
   ```

   Note o `?timeout=25` â€” Ã© um long-poll. Um `getUpdates` simples (sem `timeout`) costuma
   voltar vazio; o long-poll Ã© o que confiavelmente traz o update com a sua mensagem.
3. No JSON de resposta, o chat id estÃ¡ em `result[0].message.chat.id`.

Preencha `ALLOWED_CHAT_IDS` com esse nÃºmero (ou vÃ¡rios, separados por vÃ­rgula, se mais de uma
pessoa/chat vai falar com o bot).

### Build e execuÃ§Ã£o manual (teste rÃ¡pido)

```bash
npm run build
npm run start     # roda dist/index.js
# ou, sem buildar, direto do TypeScript:
npm run dev        # tsx src/index.ts
```

### InstalaÃ§Ã£o como serviÃ§o systemd (uso contÃ­nuo)

```bash
mkdir -p ~/.config/systemd/user
cp deploy/inemaccvbot.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now inemaccvbot
```

Ver a seÃ§Ã£o 4 (**OperaÃ§Ã£o do serviÃ§o**) para o que cada comando faz, como deixar o bot
realmente sempre ativo (inclusive depois de deslogar/reiniciar a mÃ¡quina) e o dia a dia de
reiniciar/parar/depurar.

### Instalar o `mkitexto.service` (segunda fila, texto)

O bot fala com DUAS instÃ¢ncias do daemon mkivideos â€” a fila de vÃ­deo (`mkivideos.service`, jÃ¡
citada acima) e uma segunda instÃ¢ncia, **`mkitexto.service`**, dedicada Ã s skills `transcrever`/
`dublar` (minutos, contra ~15min de um render â€” por isso sÃ£o filas separadas, ver seÃ§Ã£o "Duas
filas" do spec). O unit file e o passo a passo de instalaÃ§Ã£o de `mkitexto.service` vivem no
repositÃ³rio do prÃ³prio daemon, [`~/projetos/mkivideos`](https://linnoff88-dev.github.io/arckhe-ccvbot/) (fora do escopo deste repo
â€” o `inemaccvbot` sÃ³ Ã© CLIENTE das duas filas, nunca dono delas). Depois de instalado e ativo
(`systemctl --user status mkitexto`), o bot jÃ¡ enxerga a segunda fila automaticamente via
`MKITEXTO_DB`/`MKITEXTO_DASH` no `.env` (defaults jÃ¡ apontam pro banco/porta certos â€” ver seÃ§Ã£o 5).
Sem `mkitexto.service` no ar, o bot continua funcionando normalmente para a fila de vÃ­deo; sÃ³ as
instruÃ§Ãµes `transcrever:`/`dublar:` ficam recusadas com "fila indisponÃ­vel" atÃ© o serviÃ§o subir.

## 4. OperaÃ§Ã£o do serviÃ§o (systemd --user)

O `deploy/inemaccvbot.service` roda `node ~/projetos/inemaccvbot/dist/index.js`
(`ExecStart=/usr/bin/node %h/projetos/inemaccvbot/dist/index.js`), com `WorkingDirectory` no
repo e um `PATH` explÃ­cito â€” necessÃ¡rio porque uma unit de usuÃ¡rio do systemd **nÃ£o herda o
PATH do seu shell**, e o bot chama `claude` e `node` via shell-out (`execFile`).

### Deixar o bot sempre ativo (sobe sozinho no boot, volta sozinho se cair)

```bash
mkdir -p ~/.config/systemd/user
cp deploy/inemaccvbot.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now inemaccvbot
loginctl enable-linger $USER
```

- `daemon-reload` â€” recarrega as units do systemd de usuÃ¡rio depois de copiar/editar o arquivo.
- `enable` â€” Ã© o que faz o bot **subir sozinho** em todo boot/login (registra a unit em
  `WantedBy=default.target`, presente no `deploy/inemaccvbot.service`). `--now` jÃ¡ inicia o
  processo imediatamente, sem esperar o prÃ³ximo boot.
- `Restart=on-failure` + `RestartSec=10` (jÃ¡ no unit) â€” Ã© o que faz o bot **voltar sozinho** se
  o processo morrer (exceÃ§Ã£o nÃ£o tratada, `node` crashou etc.): o systemd tenta de novo 10s
  depois.
- **`loginctl enable-linger $USER` Ã© o passo fÃ¡cil de esquecer, e importa de verdade.** Uma
  unit `--user` normalmente sÃ³ existe enquanto **vocÃª tem uma sessÃ£o de login aberta** â€” sem
  linger, o bot **morre quando vocÃª desloga** e **nÃ£o sobe num boot sem ninguÃ©m logado** (ex.:
  reboot da mÃ¡quina sem abrir sessÃ£o grÃ¡fica/SSH). Com o linger habilitado para o seu usuÃ¡rio,
  o systemd mantÃ©m os serviÃ§os `--user` rodando independente de sessÃ£o. Sem esse passo, `enable
  --now` sobe o bot agora, mas ele nÃ£o sobrevive ao prÃ³ximo logout/reboot como vocÃª provavelmente
  espera.

Conferir que estÃ¡ ativo:

```bash
systemctl --user status inemaccvbot
```

### Dia a dia: reiniciar, parar, depurar

```bash
systemctl --user restart inemaccvbot   # reinicia
systemctl --user stop inemaccvbot      # para
systemctl --user start inemaccvbot     # inicia de novo (sem reiniciar boot/enable)
systemctl --user disable --now inemaccvbot   # para de subir sozinho E para agora
```

- **Depois de mudar cÃ³digo-fonte**, o restart sozinho nÃ£o basta â€” o serviÃ§o roda `dist/`, nÃ£o
  `src/`: rode `npm run build && systemctl --user restart inemaccvbot`.
- **Depois de mudar sÃ³ o `.env`**, um `systemctl --user restart inemaccvbot` jÃ¡ Ã© suficiente
  (o `.env` Ã© lido no boot do processo, via `loadConfig`/`dotenv/config`, nÃ£o precisa rebuild).
- Logs ao vivo:

  ```bash
  journalctl --user -u inemaccvbot -f      # log do systemd (stdout/stderr)
  tail -f inemaccvbot.log                   # arquivo de log prÃ³prio do bot (LOG_FILE), com rotaÃ§Ã£o (ver seÃ§Ã£o 5)
  ```

### Se o serviÃ§o nÃ£o sobe

O erro aparece no `journalctl --user -u inemaccvbot -f`. As causas mais comuns:

- **VariÃ¡vel obrigatÃ³ria faltando no `.env`** â€” `loadConfig` (`src/config.ts`) lanÃ§a
  `variÃ¡vel obrigatÃ³ria ausente no .env: <NOME>` explicitamente, entÃ£o o motivo costuma estar
  ali mesmo no log, sem precisar adivinhar.
- **Daemon mkivideos fora do ar** â€” o bot ainda assim sobe (ele nÃ£o depende do mkivideos para
  iniciar), mas toda instruÃ§Ã£o vai ser recusada com "fila mkivideos indisponÃ­vel" atÃ© o
  `systemctl --user status mkivideos` voltar a ficar ativo.

## 5. ConfiguraÃ§Ã£o â€” variÃ¡veis do `.env`

Todas as variÃ¡veis abaixo sÃ£o lidas em `src/config.ts` (`loadConfig`). As marcadas como
**obrigatÃ³ria** fazem o bot **lanÃ§ar erro no boot** se ausentes.

| VariÃ¡vel | ObrigatÃ³ria? | Default | O que Ã© |
|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | **sim** | â€” | token do bot, do @BotFather. |
| `ALLOWED_CHAT_IDS` | **sim** | â€” | ids de chat autorizados a falar com o bot, separados por vÃ­rgula. Qualquer chat fora dessa lista Ã© **ignorado em silÃªncio** (sÃ³ logado). Entradas malformadas sÃ£o descartadas silenciosamente (`Number.isFinite`) â€” se a lista ficar vazia por um typo, o bot sobe mas nÃ£o responde a ninguÃ©m. |
| `MKIVIDEOS_DIR` | nÃ£o | `/home/nmaldaner/projetos/mkivideos` | onde fica o repo do mkivideos â€” usado para chamar `dist/cli.js` via `node`, compartilhado pelas DUAS filas. |
| `MKIVIDEOS_DB` | nÃ£o | `/home/nmaldaner/projetos/mkivideos/mkivideos.db` | banco SQLite da **fila de vÃ­deo**, passado como env `MKIVIDEOS_DB` para o CLI invocado. |
| `MKIVIDEOS_DASH` | nÃ£o | `http://localhost:3142` | URL base do dashboard/API da **fila de vÃ­deo** (`/api/stats`, `/api/video-jobs`). |
| `MKITEXTO_DB` | nÃ£o | `/home/nmaldaner/projetos/mkivideos/mkitexto.db` | banco SQLite da **fila de texto** (`transcrever`/`dublar`) â€” mesmo binÃ¡rio, banco separado. |
| `MKITEXTO_DASH` | nÃ£o | `http://localhost:3143` | URL base do dashboard/API da **fila de texto**. |
| `MKIVIDEOS_TOKEN` | **sim** | â€” (sem default no cÃ³digo, de propÃ³sito) | token de autenticaÃ§Ã£o da API dos dois dashboards (mesmo token pras duas filas). O cÃ³digo comenta explicitamente que essa credencial **vive sÃ³ no `.env`**, nunca em cÃ³digo-fonte. |
| `POLL_INTERVAL_SECONDS` | nÃ£o | `60` | intervalo (em segundos) do watcher que pergunta ao mkivideos o status dos jobs em andamento. |
| `STATE_DB` | nÃ£o | `/home/nmaldaner/projetos/inemaccvbot/state.db` | SQLite local prÃ³prio do bot: mapeia `job id â†” chat id + destino + flags (pesquisa/narraÃ§Ã£o)`. Ã‰ o que permite retomar o watcher depois de um restart. |
| `PROJETOS_DIR` | nÃ£o | `/home/nmaldaner/projetos` | raiz onde o bot procura as pastas `yt-pub-lives<N>` para resolver o campo `livesN`. |
| `NARRACOES_DIR` | nÃ£o | `/home/nmaldaner/projetos/inemaccvbot/narracoes` | pasta onde o bot grava o caminho que pede ao agente de render para salvar a narraÃ§Ã£o em texto (flag `narracao`/`texto`). **NÃ£o pode conter espaÃ§o** â€” se contiver, o submit falha com erro explÃ­cito em vez de gerar um job corrompido. |
| `LOG_FILE` | nÃ£o | `/home/nmaldaner/projetos/inemaccvbot/inemaccvbot.log` | arquivo de log prÃ³prio do bot (alÃ©m de stdout/stderr). |
| `LOG_MAX_BYTES` | nÃ£o | `5000000` | tamanho mÃ¡ximo do `LOG_FILE` antes de rotacionar; mantÃ©m exatamente **um** backup (`<arquivo>.1`), nunca mais que isso. |

## 6. Como usar

### Formato das instruÃ§Ãµes

Uma linha = uma instruÃ§Ã£o = um job. VÃ¡rias linhas na mesma mensagem enfileiram vÃ¡rios jobs de
uma vez.

```
<skill>: <assunto ou link> [| campo] [| campo] ...
```

- `<skill>` precisa ser um comando registrado em `config/skills.json` (hoje: `explicativo`,
  `curso`, `demo`, `transcrever`, `dublar`, `reel`) â€” case-insensitive.
- O que vem logo depois do `:` (antes do primeiro `|`) Ã© o assunto/link, obrigatÃ³rio. Vazio
  â†’ recusa com mensagem explicando o motivo.
- Os demais campos, separados por `|`, podem vir em **qualquer ordem**.

Campos aceitos (`src/parser.ts`):

| Campo | SinÃ´nimos | Efeito |
|---|---|---|
| `9:16` | `vertical` | formato Shorts/Reels (default Ã© `16:9`/horizontal). |
| `16:9` | `horizontal` | forÃ§a horizontal explicitamente (raramente necessÃ¡rio, jÃ¡ Ã© o default). |
| `pesquisa` | `pesquisar` | anexa ao input do job uma instruÃ§Ã£o para o agente de render pesquisar o assunto na web antes de escrever o roteiro. |
| `narracao` | `narraÃ§Ã£o`, `texto` | pede que a narraÃ§Ã£o completa (texto do roteiro falado) tambÃ©m seja entregue, alÃ©m do vÃ­deo. |
| `modulo <valor>` | â€” | rÃ³tulo de mÃ³dulo (skill `curso`). O `<valor>` **nÃ£o pode conter espaÃ§o** â€” o CLI do mkivideos re-junta e re-splita o argv, e um valor com espaÃ§o corromperia o comando. Ex.: `modulo t1m1`. |
| `curso <valor>` | â€” | rÃ³tulo de curso, mesma regra de "sem espaÃ§o". Ex.: `curso skillsx`. |
| `lives<N>` | â€” | destino em `~/projetos/yt-pub-lives<N>/imports/videos/`. SÃ³ aceito se a pasta `yt-pub-lives<N>` existir; senÃ£o a instruÃ§Ã£o Ã© recusada listando os destinos vÃ¡lidos encontrados. Para todo comando **exceto `reel`**, isso MOVE o vÃ­deo pronto (`--pasta` passado ao mkivideos). Para `reel`, ver seÃ§Ã£o "reel: avatar â†’ vÃ­deo" abaixo â€” Ã© CÃ“PIA por default. |
| `mover` | â€” | sÃ³ tem efeito na skill `reel`: troca o default de CÃ“PIA para MOVER o resultado pro destino `lives<N>`. Ignorado por qualquer outra skill. |
| `visuais` | â€” | sÃ³ tem efeito na skill `reel`: usa o Modo 3 (visuais) da skill `reel-edita-arckhe` em vez do explicador (Modo 2, default). |

Qualquer campo que nÃ£o bata em nenhuma dessas formas â†’ a linha inteira Ã© **recusada** com
`campo desconhecido: "<texto>"`.

### Exemplos reais

```
explicativo: O que Ã© RAG | 9:16 | lives3
explicativo: ComputaÃ§Ã£o quÃ¢ntica | pesquisa | lives2
explicativo: O que Ã© RAG | narracao
curso: https://linnoff88-dev.github.io/arckhe-skillsx/ | modulo t1m1
curso: https://linnoff88-dev.github.io/arckhe-skillsx/ | curso skillsx | modulo t1m1
demo: https://app.exemplo.com | lives7
reel: /home/nmaldaner/projetos/output/avatar/avatar.mp4 | lives3
reel: /home/nmaldaner/projetos/output/avatar/avatar.mp4 | lives3 | mover
reel: /home/nmaldaner/projetos/output/avatar/avatar.mp4 | visuais
```

### `reel`: avatar â†’ vÃ­deo 9:16 empilhado (skill `reel-edita-arckhe`)

O `input` do comando `reel` **nÃ£o Ã© um assunto/link â€” Ã© o caminho de um MP4 de avatar HeyGen**.
Duas formas de mandar esse avatar:

- **caminho no texto** (forma primÃ¡ria) â€” `reel: /caminho/para/avatar.mp4 | lives3`. Avatares
  costumam passar dos 20 MB que o Telegram permite um bot baixar, entÃ£o o caminho no disco Ã© a
  via confiÃ¡vel. O bot recusa na hora, com mensagem clara, se o arquivo nÃ£o existir.
- **anexo** â€” sÃ³ funciona **<20 MB**. Mande o `.mp4` anexado com a legenda **`reel`** (bare, sem
  `assunto:`) ou `reel | lives3 | mover` â€” o caminho baixado vira o input automaticamente.

**CÃ³pia por default, move sÃ³ com `mover`** â€” diferente de toda outra skill do bot (que sempre
MOVE via `--pasta`). A skill `reel-edita-arckhe` escreve o resultado em
`~/projetos/output/<slug>/`; se um destino `lives<N>` foi pedido, Ã© o **watcher do bot** (nÃ£o o
CLI do mkivideos) quem copia (default, mantÃ©m o original) ou move (com `| mover`) o arquivo pra
lÃ¡ depois do job terminar `done`. Sem destino nenhum, o reel fica sÃ³ em `~/projetos/output/`. A
mensagem de conclusÃ£o diz o que realmente aconteceu: `ðŸ“‹ copiado para lives3` / `ðŸ“¦ movido para
lives3` â€” ou, se a cÃ³pia/move falhar, avisa a falha sem nunca perder o caminho original.

Mensagem com dois jobs de uma vez:

```
explicativo: O que Ã© RAG | 9:16
demo: https://app.exemplo.com | lives7
```

### Texto livre

Qualquer linha que nÃ£o bata no formato acima (nÃ£o comeÃ§a com `<skill>:` reconhecido) Ã©
acumulada e mandada, junto com as demais linhas livres da mensagem, para `claude --model opus
-p` interpretar (`src/interpret.ts`). O prompt instrui o Claude a:

- extrair **todo pedido que mapeia** para uma skill registrada e gerar o job correspondente;
- reportar em `ignorado` a parte do pedido que nÃ£o mapeia (ex.: "e me manda por e-mail") **sem**
  bloquear o resto â€” a resposta ao usuÃ¡rio mostra `âš ï¸ nÃ£o vou fazer: <ignorado>` junto com a
  confirmaÃ§Ã£o dos jobs que foram enfileirados;
- sÃ³ recusar o pedido **inteiro** (`RECUSAR: <motivo>`) quando nada nele mapear para nenhuma
  skill registrada.

Ou seja: texto livre nunca "inventa" um vÃ­deo fora das trÃªs skills â€” ele sÃ³ encaixa o pedido no
que jÃ¡ existe, ou avisa que nÃ£o vai fazer.

### Comandos

| Comando | Faz |
|---|---|
| `/fila` | lista jobs `running` + `queued` com posiÃ§Ã£o na fila. |
| `/status [id]` | detalhe de um job especÃ­fico; sem `id`, mostra visÃ£o geral + estatÃ­sticas. |
| `/cancelar <id>` | cancela um job ainda na fila. |
| `/enviar <id>` | manda o `.mp4` no chat, **se â‰¤ 50 MB** (limite do prÃ³prio Telegram); acima disso, responde sÃ³ o caminho do arquivo no disco. |
| `/skills` | lista as skills registradas, descriÃ§Ã£o e exemplo de cada uma. |
| `/help` (ou `/start`) | ajuda completa: formato, campos, exemplos, comandos. |

## 7. O que acontece depois que vocÃª manda

```
Telegram â†’ parser.ts â†’ queue-client.ts (mkivideos add) â†’ daemon mkivideos â†’ watcher.ts (poll)
```

1. **Antes de qualquer coisa**, o bot chama `ping()` no dashboard do mkivideos
   (`GET /api/stats`). Se falhar, a mensagem inteira Ã© recusada com "fila mkivideos
   indisponÃ­vel" â€” nada Ã© enfileirado silenciosamente.
2. Cada instruÃ§Ã£o vÃ¡lida vira um comando `mkivideos add <mkiSkill> <input> --silencioso
   [--vertical] [--pasta <dest>] [--curso <valor>] [--modulo <valor>]` (`src/skills.ts`,
   `buildAddArgs`). O bot sempre passa `--silencioso` porque Ã© ele mesmo â€” via watcher â€” quem
   avisa a conclusÃ£o, nÃ£o o mkivideos.
3. O daemon mkivideos **serializa** o render (concorrÃªncia 1, FIFO) â€” Ã© ele quem de fato
   dispara o agente `claude -p` que escreve o roteiro, gera as cenas e renderiza o vÃ­deo.
4. O `watcher.ts` do bot faz **poll a cada `POLL_INTERVAL_SECONDS` (default 60s)** nos jobs que
   ele mesmo submeteu (rastreados em `STATE_DB`). Quando um job muda para um status terminal:
   - **`done`**: mensagem com nome/skill, caminho do arquivo (`result_path`), duraÃ§Ã£o
     (calculada de `started_at`/`finished_at`, ou omitida se algum timestamp faltar), e â€” se um
     destino `livesN` foi pedido â€” se o arquivo realmente caiu dentro daquela pasta (o watcher
     **verifica de fato** com `path.relative`, nÃ£o assume; o `--pasta` Ã© passado ao mkivideos,
     que Ã© quem move o arquivo, mas o bot confirma o resultado antes de afirmar sucesso). Se
     `narracao` foi pedida, avisa se o arquivo de narraÃ§Ã£o existe (e manda a seguir) ou admite
     que o agente nÃ£o gerou o arquivo â€” nunca afirma entrega que nÃ£o aconteceu.
   - **`failed`**: mensagem com o motivo resumido do erro (atÃ© 500 caracteres) e um lembrete de
     `/status <id>` para o detalhe completo.
   - **`canceled`**: aviso simples de cancelamento.
5. Um restart do bot nÃ£o perde nada: o watcher retoma do que estÃ¡ pendente no `STATE_DB` â€” nÃ£o
   hÃ¡ estado em memÃ³ria.

### 7.1. Skills `reel`/`reellinnoff88-dev`: o watcher COPIA, nÃ£o Ã© o `--pasta` do mkivideos

Diferente das outras skills, `reel`/`reellinnoff88-dev` **nunca recebem `--pasta`** no comando
`mkivideos add` (`src/skills.ts`) â€” quem move/copia o arquivo pro destino (`livesN`) Ã© o
**prÃ³prio watcher** (`applyReelDest` em `watcher.ts`), a partir do `result_path` que o
mkivideos gravou no job:

```
mkivideos: renders/mkivideo-<id>-16.mp4        (result_path, relativo por padrÃ£o)
              â”‚
              â–¼ watcher.ts â†’ applyReelDest(result_path, dest, mover)
yt-pub-lives<N>/imports/videos/mkivideo-<id>-16.mp4
```

**Isso sÃ³ funciona se `result_path` for absoluto.** O `mkivideos` grava exatamente o que o
worker resolveu (`MKIVIDEOS_RENDER_DIR`, default `'renders'` relativo â€” ver README do
mkivideos) â€” se o worker rodar sem esse env var absoluto, o `result_path` fica relativo, o
que o **prÃ³prio worker** resolve bem (mesmo cwd), mas o **watcher deste bot nÃ£o** (`cwd`
diferente) â†’ `copyFileSync` falha com `ENOENT` mesmo com o `.mp4` existindo de verdade.
**Incidente real (2026-07-19)**: subir o worker do mkivideos via `nohup` direto (pulando o
unit systemd, que define `MKIVIDEOS_RENDER_DIR` absoluto) quebrou a entrega de 5 reels em
sequÃªncia. LiÃ§Ã£o: **o mkivideos sÃ³ deve ser (re)iniciado via `systemctl --user restart
mkivideos.service`**, nunca `nohup`/`node dist/cli.js` cru, mesmo sÃ³ pra aplicar um build
novo.

## 8. Adicionar uma skill nova

O registro de skills Ã© plugÃ¡vel via `config/skills.json`, sem mudar cÃ³digo:

```json
{
  "command": "meucomando",
  "mkiSkill": "explicativo",
  "description": "descriÃ§Ã£o curta que aparece em /skills e /help",
  "example": "meucomando: assunto | 9:16"
}
```

Depois de editar, reinicie o bot (`systemctl --user restart inemaccvbot` ou `npm run dev`/
`npm run start`).

**AtenÃ§Ã£o**: o campo `mkiSkill` precisa ser um valor que o **mkivideos** jÃ¡ reconhece. Hoje o
tipo `VideoJob['skill']` em `~/projetos/mkivideos/src/types.ts` Ã© a union literal
`'explicativo' | 'curso' | 'demo'` â€” **sÃ³ esses trÃªs valores**. Ou seja, registrar uma skill
nova aqui (ex.: um futuro comando de carrossel) sÃ³ funciona de ponta a ponta se o mkivideos
tambÃ©m ganhar suporte a esse valor â€” editar sÃ³ `config/skills.json` nÃ£o basta para uma skill
verdadeiramente nova, apenas para expor um **comando novo** no Telegram que aponte para uma das
trÃªs skills jÃ¡ existentes no mkivideos (com uma descriÃ§Ã£o/exemplo diferentes).

## 9. Limites e pegadinhas conhecidos

- **`pesquisa` nÃ£o bloqueia o bot.** A pesquisa acontece *dentro* do job de render (o agente do
  mkivideos roda `claude -p` sem `--allowedTools`, com acesso Ã  web), nÃ£o no bot. O submit no
  Telegram Ã© instantÃ¢neo; o que muda Ã© que o job em si demora mais para terminar.
- **`curso`/`modulo` nÃ£o podem ter espaÃ§o.** O CLI do mkivideos re-junta o argv recebido e
  re-splita por espaÃ§o internamente â€” um valor com espaÃ§o corromperia o job. O bot recusa a
  instruÃ§Ã£o em vez de arriscar um job quebrado.
- **`/enviar` tem teto de 50 MB** (limite do prÃ³prio Telegram para bots). Acima disso, o bot
  responde sÃ³ o caminho do arquivo no disco.
- **`ALLOWED_CHAT_IDS` malformado falha fechado, em silÃªncio.** Um id invÃ¡lido na lista Ã©
  descartado (`Number.isFinite`); se sobrar uma lista vazia, o bot sobe normalmente mas nÃ£o
  responde a ninguÃ©m, sem aviso â€” vale conferir a variÃ¡vel se o bot "nÃ£o responder" depois de
  configurado (item conhecido em `docs/V2-BACKLOG.md`).
- **`--pasta` Ã© o Ãºnico slot de argv sem guarda de espaÃ§o** (`src/skills.ts`). SÃ³ alcanÃ§Ã¡vel via
  `PROJETOS_DIR`, que Ã© configuraÃ§Ã£o de operador, nÃ£o entrada de usuÃ¡rio â€” mas Ã© um resÃ­duo
  documentado no backlog.
- **Um token `--` dentro do assunto Ã© engolido** pelo parser de flags do mkivideos (ex.:
  `explicativo: comparar --vertical vs horizontal` ativa o modo vertical e perde o texto
  literal `--vertical`). CosmÃ©tico, sÃ³ afeta quem jÃ¡ estÃ¡ na allowlist.
- **Skill de carrossel ainda nÃ£o existe** â€” estÃ¡ fora do lanÃ§amento, depende de uma peÃ§a do
  `timesmkt3` que ainda nÃ£o foi construÃ­da (ver `docs/V2-BACKLOG.md`).

## 10. Desenvolvimento

```bash
npm test          # vitest run â€” 88 testes, 10 arquivos, todos passando neste momento
npm run build      # tsc â€” compila src/ para dist/ (ES2022/NodeNext)
npm run dev         # tsx src/index.ts â€” roda direto do TypeScript, sem build
```

Os testes ficam junto do cÃ³digo-fonte em `src/*.test.ts` (um arquivo de teste por mÃ³dulo:
`bot`, `config` â€” via os demais â€”, `dests`, `help`, `interpret`, `parser`, `queue-client`,
`skills`, `state`, `watcher`).

Mapa da documentaÃ§Ã£o:

- Spec: [`docs/superpowers/specs/2026-07-16-inemaccvbot-design.md`](docs/superpowers/specs/2026-07-16-inemaccvbot-design.md)
- Plano: `docs/superpowers/plans/2026-07-16-inemaccvbot.md`
- Backlog v2 (itens adiados, nÃ£o bugs): [`docs/V2-BACKLOG.md`](docs/V2-BACKLOG.md)
- Guia publicado (landing + passo a passo, GitHub Pages): https://linnoff88-dev.github.io/arckhe-ccvbot/guia/

## 11. SeguranÃ§a

- **Allowlist Ã© a Ãºnica barreira de acesso.** Todo update do Telegram passa por um middleware
  que confere `chat.id` contra `ALLOWED_CHAT_IDS`; fora da lista, a mensagem Ã© **ignorada em
  silÃªncio** (sem resposta ao remetente) e sÃ³ fica registrada no log.
- **`.env` nunca Ã© versionado** (`.gitignore`) e nenhuma credencial vive em cÃ³digo-fonte â€”
  `MKIVIDEOS_TOKEN`, por exemplo, Ã© declarado sem default justamente para forÃ§ar que a
  credencial exista sÃ³ no `.env` local.
- O token do bot e qualquer segredo **nunca sÃ£o escritos no log** (`src/log.ts` sÃ³ grava
  instruÃ§Ã£o truncada, ids de chat/job e mensagens de erro).

---

Projeto ARCKHÉ