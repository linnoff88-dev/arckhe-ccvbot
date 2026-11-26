ï»¿# ARCKHÉccvbot

<div align="center">
  <img src="capa/logo.svg" alt="Arckhé AI" height="48" />
  <p><strong>Arckhé AI</strong></p>
</div>


Bot Telegram (`@ARCKHÉccvbot`) que serve de **cliente fino** da fila de vêÂ­deos
[mkivideos](../mkivideos). Recebe instruêÂ§êÂµes em texto (uma por linha = um job), traduz para
comandos da fila, acompanha o andamento e avisa quando cada vêÂ­deo fica pronto.

- Spec: [`docs/superpowers/specs/2026-07-16-ARCKHÉccvbot-design.md`](docs/superpowers/specs/2026-07-16-ARCKHÉccvbot-design.md)
- Plano: `docs/superpowers/plans/2026-07-16-ARCKHÉccvbot.md`
- Guia publicado (landing + passo a passo): https://linnoff88-dev.github.io/arckhe-/guia/

## 1. O que êÂ© / o que nêÂ£o êÂ©

O ARCKHÉccvbot **nêÂ£o renderiza vêÂ­deo nenhum**. Ele nêÂ£o tem motor de fila prêÂ³prio, nêÂ£o sabe
gerar roteiro, imagem ou narraêÂ§êÂ£o ê¢â¬â tudo isso êÂ© feito pelo daemon **mkivideos**, que roda como
serviêÂ§o systemd separado e êÂ© o dono de verdade da fila (`video_jobs`), do worker e do render.

O bot faz trêÂªs coisas:

1. **Traduz** uma instruêÂ§êÂ£o de texto (formato semi-estruturado, ou texto livre interpretado por
   Claude) em um comando `mkivideos add`.
2. **Consulta** a fila (posiêÂ§êÂ£o, status, stats) via CLI/API do mkivideos.
3. **Vigia** os jobs que ele mesmo enfileirou e avisa no Telegram quando terminam ê¢â¬â com nome,
   caminho, duraêÂ§êÂ£o, destino e (se pedido) a narraêÂ§êÂ£o em texto.

E o bot **nunca cria conteêÂºdo fora de uma skill registrada**: uma instruêÂ§êÂ£o que nêÂ£o mapeia para
nenhuma das skills em `config/skills.json` êÂ© recusada com explicaêÂ§êÂ£o, nunca "inventada" via
texto livre.

## 2. DependêÂªncias

| DependêÂªncia | Por quêÂª |
|---|---|
| **Node** | testado com Node 24 (`v24.13.0` no ambiente de desenvolvimento); `tsconfig.json` compila para `ES2022`/`NodeNext`, entêÂ£o qualquer Node ê¢â°Â¥ 20 (LTS ativo) deve funcionar. O guia publicado recomenda Node 20+. |
| **npm** | instala as dependêÂªncias e roda os scripts do `package.json`. |
| **DUAS instêÂ¢ncias do daemon mkivideos rodando** ê¢â¬â `mkivideos.service` (`systemctl --user status mkivideos`, fila de vêÂ­deo: `explicativo`/`curso`/`demo`, dashboard `:3142`) **e** `mkitexto.service` (`systemctl --user status mkitexto`, fila de texto: `transcrever`/`dublar` via ARCKHÉvox, dashboard `:3143`) | sêÂ£o o motor das duas filas e donos do render/download. O bot faz `ping()` (`GET /api/stats` de cada dashboard) SEPARADAMENTE por fila antes de aceitar uma instruêÂ§êÂ£o ê¢â¬â se sêÂ³ uma das duas estiver fora do ar, o bot **recusa apenas as instruêÂ§êÂµes dessa fila** e segue aceitando normalmente as da outra. RepositêÂ³rio: [`~/projetos/mkivideos`](../mkivideos) (mesmo binêÂ¡rio pras duas instêÂ¢ncias, sêÂ³ o `MKIVIDEOS_DB`/dashboard mudam ê¢â¬â ver seêÂ§êÂ£o 8 "Instalar o `mkitexto.service`" abaixo). |
| **CLI `claude`** | usado em dois pontos: (1) o bot chama `claude --model opus -p <prompt>` para interpretar texto livre que nêÂ£o bate no parser leve (`src/interpret.ts`); (2) o prêÂ³prio agente de render do mkivideos roda como uma sessêÂ£o `claude -p` ê¢â¬â êÂ© essa sessêÂ£o, sem `--allowedTools`, que dêÂ¡ ao vêÂ­deo acesso êÂ  web quando a flag `pesquisa` êÂ© usada, e que baixa/transcreve via ARCKHÉvox para `transcrever`/`dublar`. Sem o `claude` no PATH, nada disso funciona. |
| **Skills instaladas** ê¢â¬â vêÂ­deo: `video-explicativo`, `videos-cursos-ARCKHÉ`, `video-demonstrativo`; texto: os scripts do **ARCKHÉvox** (`~/projetos/ARCKHÉvox`, download + Whisper local + dublagem) | o bot sêÂ³ **nomeia** essas skills nos comandos que manda pro mkivideos/mkitexto (`config/skills.json`, campo `queue` decide qual fila); quem precisa têÂª-las instaladas e utilizêÂ¡veis êÂ© o agente de render, nêÂ£o o bot. |
| **Token de bot do Telegram** (`@BotFather`) + **seu chat id** | credenciais de acesso ê¢â¬â ver seêÂ§êÂ£o de instalaêÂ§êÂ£o para como obter cada um. |
| **Pastas `yt-pub-lives<N>`** | sêÂ³ sêÂ£o necessêÂ¡rias se vocêÂª usar o campo `livesN` (destino) numa instruêÂ§êÂ£o. Sem elas, o vêÂ­deo fica no output padrêÂ£o da skill mesmo. |
| **`better-sqlite3`, `dotenv`, `grammy`** (deps de produêÂ§êÂ£o) | `grammy` êÂ© o client de Telegram (long-polling); `dotenv` carrega o `.env`; `better-sqlite3` guarda o estado local (`job id ê¢â â chat id/flags`) num `state.db` ê¢â¬â êÂ© um binêÂ¡rio nativo, entêÂ£o `npm i` compila um addon C++ para a sua plataforma (precisa de toolchain de build; em geral jêÂ¡ vem pronto via prebuilt binary do pacote). |

## 3. InstalaêÂ§êÂ£o passo a passo

```bash
git clone <url-do-repo> ARCKHÉccvbot
cd ARCKHÉccvbot
npm i
cp .env.example .env
```

Edite o `.env` preenchendo pelo menos `TELEGRAM_BOT_TOKEN` e `ALLOWED_CHAT_IDS` (ver tabela
completa na seêÂ§êÂ£o 4). O token vem do **@BotFather** no Telegram (`/newbot` ou `/token` num bot
jêÂ¡ existente).

### Descobrindo seu chat id

**Cuidado com a armadilha**: o bot **exige** `ALLOWED_CHAT_IDS` para sequer subir (ver
`src/config.ts` ê¢â¬â `loadConfig` lanêÂ§a erro se a variêÂ¡vel estiver ausente). Ou seja, vocêÂª **nêÂ£o
consegue** descobrir seu chat id rodando o bot e olhando o log dele, porque ele nem inicia sem
essa variêÂ¡vel jêÂ¡ preenchida.

O jeito que funciona êÂ© perguntar direto pra API do Telegram, usando o prêÂ³prio token do bot:

1. Mande qualquer mensagem para o seu bot no Telegram (ele ainda nêÂ£o vai responder, tudo bem).
2. Rode:

   ```bash
   curl "https://api.telegram.org/bot<SEU-TOKEN>/getUpdates?timeout=25"
   ```

   Note o `?timeout=25` ê¢â¬â êÂ© um long-poll. Um `getUpdates` simples (sem `timeout`) costuma
   voltar vazio; o long-poll êÂ© o que confiavelmente traz o update com a sua mensagem.
3. No JSON de resposta, o chat id estêÂ¡ em `result[0].message.chat.id`.

Preencha `ALLOWED_CHAT_IDS` com esse nêÂºmero (ou vêÂ¡rios, separados por vêÂ­rgula, se mais de uma
pessoa/chat vai falar com o bot).

### Build e execuêÂ§êÂ£o manual (teste rêÂ¡pido)

```bash
npm run build
npm run start     # roda dist/index.js
# ou, sem buildar, direto do TypeScript:
npm run dev        # tsx src/index.ts
```

### InstalaêÂ§êÂ£o como serviêÂ§o systemd (uso contêÂ­nuo)

```bash
mkdir -p ~/.config/systemd/user
cp deploy/ARCKHÉccvbot.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now ARCKHÉccvbot
```

Ver a seêÂ§êÂ£o 4 (**OperaêÂ§êÂ£o do serviêÂ§o**) para o que cada comando faz, como deixar o bot
realmente sempre ativo (inclusive depois de deslogar/reiniciar a mêÂ¡quina) e o dia a dia de
reiniciar/parar/depurar.

### Instalar o `mkitexto.service` (segunda fila, texto)

O bot fala com DUAS instêÂ¢ncias do daemon mkivideos ê¢â¬â a fila de vêÂ­deo (`mkivideos.service`, jêÂ¡
citada acima) e uma segunda instêÂ¢ncia, **`mkitexto.service`**, dedicada êÂ s skills `transcrever`/
`dublar` (minutos, contra ~15min de um render ê¢â¬â por isso sêÂ£o filas separadas, ver seêÂ§êÂ£o "Duas
filas" do spec). O unit file e o passo a passo de instalaêÂ§êÂ£o de `mkitexto.service` vivem no
repositêÂ³rio do prêÂ³prio daemon, [`~/projetos/mkivideos`](../mkivideos) (fora do escopo deste repo
ê¢â¬â o `ARCKHÉccvbot` sêÂ³ êÂ© CLIENTE das duas filas, nunca dono delas). Depois de instalado e ativo
(`systemctl --user status mkitexto`), o bot jêÂ¡ enxerga a segunda fila automaticamente via
`MKITEXTO_DB`/`MKITEXTO_DASH` no `.env` (defaults jêÂ¡ apontam pro banco/porta certos ê¢â¬â ver seêÂ§êÂ£o 5).
Sem `mkitexto.service` no ar, o bot continua funcionando normalmente para a fila de vêÂ­deo; sêÂ³ as
instruêÂ§êÂµes `transcrever:`/`dublar:` ficam recusadas com "fila indisponêÂ­vel" atêÂ© o serviêÂ§o subir.

## 4. OperaêÂ§êÂ£o do serviêÂ§o (systemd --user)

O `deploy/ARCKHÉccvbot.service` roda `node ~/projetos/ARCKHÉccvbot/dist/index.js`
(`ExecStart=/usr/bin/node %h/projetos/ARCKHÉccvbot/dist/index.js`), com `WorkingDirectory` no
repo e um `PATH` explêÂ­cito ê¢â¬â necessêÂ¡rio porque uma unit de usuêÂ¡rio do systemd **nêÂ£o herda o
PATH do seu shell**, e o bot chama `claude` e `node` via shell-out (`execFile`).

### Deixar o bot sempre ativo (sobe sozinho no boot, volta sozinho se cair)

```bash
mkdir -p ~/.config/systemd/user
cp deploy/ARCKHÉccvbot.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now ARCKHÉccvbot
loginctl enable-linger $USER
```

- `daemon-reload` ê¢â¬â recarrega as units do systemd de usuêÂ¡rio depois de copiar/editar o arquivo.
- `enable` ê¢â¬â êÂ© o que faz o bot **subir sozinho** em todo boot/login (registra a unit em
  `WantedBy=default.target`, presente no `deploy/ARCKHÉccvbot.service`). `--now` jêÂ¡ inicia o
  processo imediatamente, sem esperar o prêÂ³ximo boot.
- `Restart=on-failure` + `RestartSec=10` (jêÂ¡ no unit) ê¢â¬â êÂ© o que faz o bot **voltar sozinho** se
  o processo morrer (exceêÂ§êÂ£o nêÂ£o tratada, `node` crashou etc.): o systemd tenta de novo 10s
  depois.
- **`loginctl enable-linger $USER` êÂ© o passo fêÂ¡cil de esquecer, e importa de verdade.** Uma
  unit `--user` normalmente sêÂ³ existe enquanto **vocêÂª tem uma sessêÂ£o de login aberta** ê¢â¬â sem
  linger, o bot **morre quando vocêÂª desloga** e **nêÂ£o sobe num boot sem ninguêÂ©m logado** (ex.:
  reboot da mêÂ¡quina sem abrir sessêÂ£o grêÂ¡fica/SSH). Com o linger habilitado para o seu usuêÂ¡rio,
  o systemd mantêÂ©m os serviêÂ§os `--user` rodando independente de sessêÂ£o. Sem esse passo, `enable
  --now` sobe o bot agora, mas ele nêÂ£o sobrevive ao prêÂ³ximo logout/reboot como vocêÂª provavelmente
  espera.

Conferir que estêÂ¡ ativo:

```bash
systemctl --user status ARCKHÉccvbot
```

### Dia a dia: reiniciar, parar, depurar

```bash
systemctl --user restart ARCKHÉccvbot   # reinicia
systemctl --user stop ARCKHÉccvbot      # para
systemctl --user start ARCKHÉccvbot     # inicia de novo (sem reiniciar boot/enable)
systemctl --user disable --now ARCKHÉccvbot   # para de subir sozinho E para agora
```

- **Depois de mudar cêÂ³digo-fonte**, o restart sozinho nêÂ£o basta ê¢â¬â o serviêÂ§o roda `dist/`, nêÂ£o
  `src/`: rode `npm run build && systemctl --user restart ARCKHÉccvbot`.
- **Depois de mudar sêÂ³ o `.env`**, um `systemctl --user restart ARCKHÉccvbot` jêÂ¡ êÂ© suficiente
  (o `.env` êÂ© lido no boot do processo, via `loadConfig`/`dotenv/config`, nêÂ£o precisa rebuild).
- Logs ao vivo:

  ```bash
  journalctl --user -u ARCKHÉccvbot -f      # log do systemd (stdout/stderr)
  tail -f ARCKHÉccvbot.log                   # arquivo de log prêÂ³prio do bot (LOG_FILE), com rotaêÂ§êÂ£o (ver seêÂ§êÂ£o 5)
  ```

### Se o serviêÂ§o nêÂ£o sobe

O erro aparece no `journalctl --user -u ARCKHÉccvbot -f`. As causas mais comuns:

- **VariêÂ¡vel obrigatêÂ³ria faltando no `.env`** ê¢â¬â `loadConfig` (`src/config.ts`) lanêÂ§a
  `variêÂ¡vel obrigatêÂ³ria ausente no .env: <NOME>` explicitamente, entêÂ£o o motivo costuma estar
  ali mesmo no log, sem precisar adivinhar.
- **Daemon mkivideos fora do ar** ê¢â¬â o bot ainda assim sobe (ele nêÂ£o depende do mkivideos para
  iniciar), mas toda instruêÂ§êÂ£o vai ser recusada com "fila mkivideos indisponêÂ­vel" atêÂ© o
  `systemctl --user status mkivideos` voltar a ficar ativo.

## 5. ConfiguraêÂ§êÂ£o ê¢â¬â variêÂ¡veis do `.env`

Todas as variêÂ¡veis abaixo sêÂ£o lidas em `src/config.ts` (`loadConfig`). As marcadas como
**obrigatêÂ³ria** fazem o bot **lanêÂ§ar erro no boot** se ausentes.

| VariêÂ¡vel | ObrigatêÂ³ria? | Default | O que êÂ© |
|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | **sim** | ê¢â¬â | token do bot, do @BotFather. |
| `ALLOWED_CHAT_IDS` | **sim** | ê¢â¬â | ids de chat autorizados a falar com o bot, separados por vêÂ­rgula. Qualquer chat fora dessa lista êÂ© **ignorado em silêÂªncio** (sêÂ³ logado). Entradas malformadas sêÂ£o descartadas silenciosamente (`Number.isFinite`) ê¢â¬â se a lista ficar vazia por um typo, o bot sobe mas nêÂ£o responde a ninguêÂ©m. |
| `MKIVIDEOS_DIR` | nêÂ£o | `/home/nmaldaner/projetos/mkivideos` | onde fica o repo do mkivideos ê¢â¬â usado para chamar `dist/cli.js` via `node`, compartilhado pelas DUAS filas. |
| `MKIVIDEOS_DB` | nêÂ£o | `/home/nmaldaner/projetos/mkivideos/mkivideos.db` | banco SQLite da **fila de vêÂ­deo**, passado como env `MKIVIDEOS_DB` para o CLI invocado. |
| `MKIVIDEOS_DASH` | nêÂ£o | `http://localhost:3142` | URL base do dashboard/API da **fila de vêÂ­deo** (`/api/stats`, `/api/video-jobs`). |
| `MKITEXTO_DB` | nêÂ£o | `/home/nmaldaner/projetos/mkivideos/mkitexto.db` | banco SQLite da **fila de texto** (`transcrever`/`dublar`) ê¢â¬â mesmo binêÂ¡rio, banco separado. |
| `MKITEXTO_DASH` | nêÂ£o | `http://localhost:3143` | URL base do dashboard/API da **fila de texto**. |
| `MKIVIDEOS_TOKEN` | **sim** | ê¢â¬â (sem default no cêÂ³digo, de propêÂ³sito) | token de autenticaêÂ§êÂ£o da API dos dois dashboards (mesmo token pras duas filas). O cêÂ³digo comenta explicitamente que essa credencial **vive sêÂ³ no `.env`**, nunca em cêÂ³digo-fonte. |
| `POLL_INTERVAL_SECONDS` | nêÂ£o | `60` | intervalo (em segundos) do watcher que pergunta ao mkivideos o status dos jobs em andamento. |
| `STATE_DB` | nêÂ£o | `/home/nmaldaner/projetos/ARCKHÉccvbot/state.db` | SQLite local prêÂ³prio do bot: mapeia `job id ê¢â â chat id + destino + flags (pesquisa/narraêÂ§êÂ£o)`. êâ° o que permite retomar o watcher depois de um restart. |
| `PROJETOS_DIR` | nêÂ£o | `/home/nmaldaner/projetos` | raiz onde o bot procura as pastas `yt-pub-lives<N>` para resolver o campo `livesN`. |
| `NARRACOES_DIR` | nêÂ£o | `/home/nmaldaner/projetos/ARCKHÉccvbot/narracoes` | pasta onde o bot grava o caminho que pede ao agente de render para salvar a narraêÂ§êÂ£o em texto (flag `narracao`/`texto`). **NêÂ£o pode conter espaêÂ§o** ê¢â¬â se contiver, o submit falha com erro explêÂ­cito em vez de gerar um job corrompido. |
| `LOG_FILE` | nêÂ£o | `/home/nmaldaner/projetos/ARCKHÉccvbot/ARCKHÉccvbot.log` | arquivo de log prêÂ³prio do bot (alêÂ©m de stdout/stderr). |
| `LOG_MAX_BYTES` | nêÂ£o | `5000000` | tamanho mêÂ¡ximo do `LOG_FILE` antes de rotacionar; mantêÂ©m exatamente **um** backup (`<arquivo>.1`), nunca mais que isso. |

## 6. Como usar

### Formato das instruêÂ§êÂµes

Uma linha = uma instruêÂ§êÂ£o = um job. VêÂ¡rias linhas na mesma mensagem enfileiram vêÂ¡rios jobs de
uma vez.

```
<skill>: <assunto ou link> [| campo] [| campo] ...
```

- `<skill>` precisa ser um comando registrado em `config/skills.json` (hoje: `explicativo`,
  `curso`, `demo`, `transcrever`, `dublar`, `reel`) ê¢â¬â case-insensitive.
- O que vem logo depois do `:` (antes do primeiro `|`) êÂ© o assunto/link, obrigatêÂ³rio. Vazio
  ê¢â â recusa com mensagem explicando o motivo.
- Os demais campos, separados por `|`, podem vir em **qualquer ordem**.

Campos aceitos (`src/parser.ts`):

| Campo | SinêÂ´nimos | Efeito |
|---|---|---|
| `9:16` | `vertical` | formato Shorts/Reels (default êÂ© `16:9`/horizontal). |
| `16:9` | `horizontal` | forêÂ§a horizontal explicitamente (raramente necessêÂ¡rio, jêÂ¡ êÂ© o default). |
| `pesquisa` | `pesquisar` | anexa ao input do job uma instruêÂ§êÂ£o para o agente de render pesquisar o assunto na web antes de escrever o roteiro. |
| `narracao` | `narraêÂ§êÂ£o`, `texto` | pede que a narraêÂ§êÂ£o completa (texto do roteiro falado) tambêÂ©m seja entregue, alêÂ©m do vêÂ­deo. |
| `modulo <valor>` | ê¢â¬â | rêÂ³tulo de mêÂ³dulo (skill `curso`). O `<valor>` **nêÂ£o pode conter espaêÂ§o** ê¢â¬â o CLI do mkivideos re-junta e re-splita o argv, e um valor com espaêÂ§o corromperia o comando. Ex.: `modulo t1m1`. |
| `curso <valor>` | ê¢â¬â | rêÂ³tulo de curso, mesma regra de "sem espaêÂ§o". Ex.: `curso skillsx`. |
| `lives<N>` | ê¢â¬â | destino em `~/projetos/yt-pub-lives<N>/imports/videos/`. SêÂ³ aceito se a pasta `yt-pub-lives<N>` existir; senêÂ£o a instruêÂ§êÂ£o êÂ© recusada listando os destinos vêÂ¡lidos encontrados. Para todo comando **exceto `reel`**, isso MOVE o vêÂ­deo pronto (`--pasta` passado ao mkivideos). Para `reel`, ver seêÂ§êÂ£o "reel: avatar ê¢â â vêÂ­deo" abaixo ê¢â¬â êÂ© CêâPIA por default. |
| `mover` | ê¢â¬â | sêÂ³ tem efeito na skill `reel`: troca o default de CêâPIA para MOVER o resultado pro destino `lives<N>`. Ignorado por qualquer outra skill. |
| `visuais` | ê¢â¬â | sêÂ³ tem efeito na skill `reel`: usa o Modo 3 (visuais) da skill `reel-edita-ARCKHÉ` em vez do explicador (Modo 2, default). |

Qualquer campo que nêÂ£o bata em nenhuma dessas formas ê¢â â a linha inteira êÂ© **recusada** com
`campo desconhecido: "<texto>"`.

### Exemplos reais

```
explicativo: O que êÂ© RAG | 9:16 | lives3
explicativo: ComputaêÂ§êÂ£o quêÂ¢ntica | pesquisa | lives2
explicativo: O que êÂ© RAG | narracao
curso: https://linnoff88-dev.github.io/arckhe-/ | modulo t1m1
curso: https://linnoff88-dev.github.io/arckhe-/ | curso skillsx | modulo t1m1
demo: https://app.exemplo.com | lives7
reel: /home/nmaldaner/projetos/output/avatar/avatar.mp4 | lives3
reel: /home/nmaldaner/projetos/output/avatar/avatar.mp4 | lives3 | mover
reel: /home/nmaldaner/projetos/output/avatar/avatar.mp4 | visuais
```

### `reel`: avatar ê¢â â vêÂ­deo 9:16 empilhado (skill `reel-edita-ARCKHÉ`)

O `input` do comando `reel` **nêÂ£o êÂ© um assunto/link ê¢â¬â êÂ© o caminho de um MP4 de avatar HeyGen**.
Duas formas de mandar esse avatar:

- **caminho no texto** (forma primêÂ¡ria) ê¢â¬â `reel: /caminho/para/avatar.mp4 | lives3`. Avatares
  costumam passar dos 20 MB que o Telegram permite um bot baixar, entêÂ£o o caminho no disco êÂ© a
  via confiêÂ¡vel. O bot recusa na hora, com mensagem clara, se o arquivo nêÂ£o existir.
- **anexo** ê¢â¬â sêÂ³ funciona **<20 MB**. Mande o `.mp4` anexado com a legenda **`reel`** (bare, sem
  `assunto:`) ou `reel | lives3 | mover` ê¢â¬â o caminho baixado vira o input automaticamente.

**CêÂ³pia por default, move sêÂ³ com `mover`** ê¢â¬â diferente de toda outra skill do bot (que sempre
MOVE via `--pasta`). A skill `reel-edita-ARCKHÉ` escreve o resultado em
`~/projetos/output/<slug>/`; se um destino `lives<N>` foi pedido, êÂ© o **watcher do bot** (nêÂ£o o
CLI do mkivideos) quem copia (default, mantêÂ©m o original) ou move (com `| mover`) o arquivo pra
lêÂ¡ depois do job terminar `done`. Sem destino nenhum, o reel fica sêÂ³ em `~/projetos/output/`. A
mensagem de conclusêÂ£o diz o que realmente aconteceu: `ê°Å¸ââ¹ copiado para lives3` / `ê°Å¸âÂ¦ movido para
lives3` ê¢â¬â ou, se a cêÂ³pia/move falhar, avisa a falha sem nunca perder o caminho original.

Mensagem com dois jobs de uma vez:

```
explicativo: O que êÂ© RAG | 9:16
demo: https://app.exemplo.com | lives7
```

### Texto livre

Qualquer linha que nêÂ£o bata no formato acima (nêÂ£o comeêÂ§a com `<skill>:` reconhecido) êÂ©
acumulada e mandada, junto com as demais linhas livres da mensagem, para `claude --model opus
-p` interpretar (`src/interpret.ts`). O prompt instrui o Claude a:

- extrair **todo pedido que mapeia** para uma skill registrada e gerar o job correspondente;
- reportar em `ignorado` a parte do pedido que nêÂ£o mapeia (ex.: "e me manda por e-mail") **sem**
  bloquear o resto ê¢â¬â a resposta ao usuêÂ¡rio mostra `ê¢Å¡Â ê¯Â¸Â nêÂ£o vou fazer: <ignorado>` junto com a
  confirmaêÂ§êÂ£o dos jobs que foram enfileirados;
- sêÂ³ recusar o pedido **inteiro** (`RECUSAR: <motivo>`) quando nada nele mapear para nenhuma
  skill registrada.

Ou seja: texto livre nunca "inventa" um vêÂ­deo fora das trêÂªs skills ê¢â¬â ele sêÂ³ encaixa o pedido no
que jêÂ¡ existe, ou avisa que nêÂ£o vai fazer.

### Comandos

| Comando | Faz |
|---|---|
| `/fila` | lista jobs `running` + `queued` com posiêÂ§êÂ£o na fila. |
| `/status [id]` | detalhe de um job especêÂ­fico; sem `id`, mostra visêÂ£o geral + estatêÂ­sticas. |
| `/cancelar <id>` | cancela um job ainda na fila. |
| `/enviar <id>` | manda o `.mp4` no chat, **se ê¢â°Â¤ 50 MB** (limite do prêÂ³prio Telegram); acima disso, responde sêÂ³ o caminho do arquivo no disco. |
| `/skills` | lista as skills registradas, descriêÂ§êÂ£o e exemplo de cada uma. |
| `/help` (ou `/start`) | ajuda completa: formato, campos, exemplos, comandos. |

## 7. O que acontece depois que vocêÂª manda

```
Telegram ê¢â â parser.ts ê¢â â queue-client.ts (mkivideos add) ê¢â â daemon mkivideos ê¢â â watcher.ts (poll)
```

1. **Antes de qualquer coisa**, o bot chama `ping()` no dashboard do mkivideos
   (`GET /api/stats`). Se falhar, a mensagem inteira êÂ© recusada com "fila mkivideos
   indisponêÂ­vel" ê¢â¬â nada êÂ© enfileirado silenciosamente.
2. Cada instruêÂ§êÂ£o vêÂ¡lida vira um comando `mkivideos add <mkiSkill> <input> --silencioso
   [--vertical] [--pasta <dest>] [--curso <valor>] [--modulo <valor>]` (`src/skills.ts`,
   `buildAddArgs`). O bot sempre passa `--silencioso` porque êÂ© ele mesmo ê¢â¬â via watcher ê¢â¬â quem
   avisa a conclusêÂ£o, nêÂ£o o mkivideos.
3. O daemon mkivideos **serializa** o render (concorrêÂªncia 1, FIFO) ê¢â¬â êÂ© ele quem de fato
   dispara o agente `claude -p` que escreve o roteiro, gera as cenas e renderiza o vêÂ­deo.
4. O `watcher.ts` do bot faz **poll a cada `POLL_INTERVAL_SECONDS` (default 60s)** nos jobs que
   ele mesmo submeteu (rastreados em `STATE_DB`). Quando um job muda para um status terminal:
   - **`done`**: mensagem com nome/skill, caminho do arquivo (`result_path`), duraêÂ§êÂ£o
     (calculada de `started_at`/`finished_at`, ou omitida se algum timestamp faltar), e ê¢â¬â se um
     destino `livesN` foi pedido ê¢â¬â se o arquivo realmente caiu dentro daquela pasta (o watcher
     **verifica de fato** com `path.relative`, nêÂ£o assume; o `--pasta` êÂ© passado ao mkivideos,
     que êÂ© quem move o arquivo, mas o bot confirma o resultado antes de afirmar sucesso). Se
     `narracao` foi pedida, avisa se o arquivo de narraêÂ§êÂ£o existe (e manda a seguir) ou admite
     que o agente nêÂ£o gerou o arquivo ê¢â¬â nunca afirma entrega que nêÂ£o aconteceu.
   - **`failed`**: mensagem com o motivo resumido do erro (atêÂ© 500 caracteres) e um lembrete de
     `/status <id>` para o detalhe completo.
   - **`canceled`**: aviso simples de cancelamento.
5. Um restart do bot nêÂ£o perde nada: o watcher retoma do que estêÂ¡ pendente no `STATE_DB` ê¢â¬â nêÂ£o
   hêÂ¡ estado em memêÂ³ria.

### 7.1. Skills `reel`/`reellinnoff88-dev`: o watcher COPIA, nêÂ£o êÂ© o `--pasta` do mkivideos

Diferente das outras skills, `reel`/`reellinnoff88-dev` **nunca recebem `--pasta`** no comando
`mkivideos add` (`src/skills.ts`) ê¢â¬â quem move/copia o arquivo pro destino (`livesN`) êÂ© o
**prêÂ³prio watcher** (`applyReelDest` em `watcher.ts`), a partir do `result_path` que o
mkivideos gravou no job:

```
mkivideos: renders/mkivideo-<id>-16.mp4        (result_path, relativo por padrêÂ£o)
              ê¢ââ
              ê¢âÂ¼ watcher.ts ê¢â â applyReelDest(result_path, dest, mover)
yt-pub-lives<N>/imports/videos/mkivideo-<id>-16.mp4
```

**Isso sêÂ³ funciona se `result_path` for absoluto.** O `mkivideos` grava exatamente o que o
worker resolveu (`MKIVIDEOS_RENDER_DIR`, default `'renders'` relativo ê¢â¬â ver README do
mkivideos) ê¢â¬â se o worker rodar sem esse env var absoluto, o `result_path` fica relativo, o
que o **prêÂ³prio worker** resolve bem (mesmo cwd), mas o **watcher deste bot nêÂ£o** (`cwd`
diferente) ê¢â â `copyFileSync` falha com `ENOENT` mesmo com o `.mp4` existindo de verdade.
**Incidente real (2026-07-19)**: subir o worker do mkivideos via `nohup` direto (pulando o
unit systemd, que define `MKIVIDEOS_RENDER_DIR` absoluto) quebrou a entrega de 5 reels em
sequêÂªncia. LiêÂ§êÂ£o: **o mkivideos sêÂ³ deve ser (re)iniciado via `systemctl --user restart
mkivideos.service`**, nunca `nohup`/`node dist/cli.js` cru, mesmo sêÂ³ pra aplicar um build
novo.

## 8. Adicionar uma skill nova

O registro de skills êÂ© plugêÂ¡vel via `config/skills.json`, sem mudar cêÂ³digo:

```json
{
  "command": "meucomando",
  "mkiSkill": "explicativo",
  "description": "descriêÂ§êÂ£o curta que aparece em /skills e /help",
  "example": "meucomando: assunto | 9:16"
}
```

Depois de editar, reinicie o bot (`systemctl --user restart ARCKHÉccvbot` ou `npm run dev`/
`npm run start`).

**AtenêÂ§êÂ£o**: o campo `mkiSkill` precisa ser um valor que o **mkivideos** jêÂ¡ reconhece. Hoje o
tipo `VideoJob['skill']` em `~/projetos/mkivideos/src/types.ts` êÂ© a union literal
`'explicativo' | 'curso' | 'demo'` ê¢â¬â **sêÂ³ esses trêÂªs valores**. Ou seja, registrar uma skill
nova aqui (ex.: um futuro comando de carrossel) sêÂ³ funciona de ponta a ponta se o mkivideos
tambêÂ©m ganhar suporte a esse valor ê¢â¬â editar sêÂ³ `config/skills.json` nêÂ£o basta para uma skill
verdadeiramente nova, apenas para expor um **comando novo** no Telegram que aponte para uma das
trêÂªs skills jêÂ¡ existentes no mkivideos (com uma descriêÂ§êÂ£o/exemplo diferentes).

## 9. Limites e pegadinhas conhecidos

- **`pesquisa` nêÂ£o bloqueia o bot.** A pesquisa acontece *dentro* do job de render (o agente do
  mkivideos roda `claude -p` sem `--allowedTools`, com acesso êÂ  web), nêÂ£o no bot. O submit no
  Telegram êÂ© instantêÂ¢neo; o que muda êÂ© que o job em si demora mais para terminar.
- **`curso`/`modulo` nêÂ£o podem ter espaêÂ§o.** O CLI do mkivideos re-junta o argv recebido e
  re-splita por espaêÂ§o internamente ê¢â¬â um valor com espaêÂ§o corromperia o job. O bot recusa a
  instruêÂ§êÂ£o em vez de arriscar um job quebrado.
- **`/enviar` tem teto de 50 MB** (limite do prêÂ³prio Telegram para bots). Acima disso, o bot
  responde sêÂ³ o caminho do arquivo no disco.
- **`ALLOWED_CHAT_IDS` malformado falha fechado, em silêÂªncio.** Um id invêÂ¡lido na lista êÂ©
  descartado (`Number.isFinite`); se sobrar uma lista vazia, o bot sobe normalmente mas nêÂ£o
  responde a ninguêÂ©m, sem aviso ê¢â¬â vale conferir a variêÂ¡vel se o bot "nêÂ£o responder" depois de
  configurado (item conhecido em `docs/V2-BACKLOG.md`).
- **`--pasta` êÂ© o êÂºnico slot de argv sem guarda de espaêÂ§o** (`src/skills.ts`). SêÂ³ alcanêÂ§êÂ¡vel via
  `PROJETOS_DIR`, que êÂ© configuraêÂ§êÂ£o de operador, nêÂ£o entrada de usuêÂ¡rio ê¢â¬â mas êÂ© um resêÂ­duo
  documentado no backlog.
- **Um token `--` dentro do assunto êÂ© engolido** pelo parser de flags do mkivideos (ex.:
  `explicativo: comparar --vertical vs horizontal` ativa o modo vertical e perde o texto
  literal `--vertical`). CosmêÂ©tico, sêÂ³ afeta quem jêÂ¡ estêÂ¡ na allowlist.
- **Skill de carrossel ainda nêÂ£o existe** ê¢â¬â estêÂ¡ fora do lanêÂ§amento, depende de uma peêÂ§a do
  `timesmkt3` que ainda nêÂ£o foi construêÂ­da (ver `docs/V2-BACKLOG.md`).

## 10. Desenvolvimento

```bash
npm test          # vitest run ê¢â¬â 88 testes, 10 arquivos, todos passando neste momento
npm run build      # tsc ê¢â¬â compila src/ para dist/ (ES2022/NodeNext)
npm run dev         # tsx src/index.ts ê¢â¬â roda direto do TypeScript, sem build
```

Os testes ficam junto do cêÂ³digo-fonte em `src/*.test.ts` (um arquivo de teste por mêÂ³dulo:
`bot`, `config` ê¢â¬â via os demais ê¢â¬â, `dests`, `help`, `interpret`, `parser`, `queue-client`,
`skills`, `state`, `watcher`).

Mapa da documentaêÂ§êÂ£o:

- Spec: [`docs/superpowers/specs/2026-07-16-ARCKHÉccvbot-design.md`](docs/superpowers/specs/2026-07-16-ARCKHÉccvbot-design.md)
- Plano: `docs/superpowers/plans/2026-07-16-ARCKHÉccvbot.md`
- Backlog v2 (itens adiados, nêÂ£o bugs): [`docs/V2-BACKLOG.md`](docs/V2-BACKLOG.md)
- Guia publicado (landing + passo a passo, GitHub Pages): https://linnoff88-dev.github.io/arckhe-/guia/

## 11. SeguranêÂ§a

- **Allowlist êÂ© a êÂºnica barreira de acesso.** Todo update do Telegram passa por um middleware
  que confere `chat.id` contra `ALLOWED_CHAT_IDS`; fora da lista, a mensagem êÂ© **ignorada em
  silêÂªncio** (sem resposta ao remetente) e sêÂ³ fica registrada no log.
- **`.env` nunca êÂ© versionado** (`.gitignore`) e nenhuma credencial vive em cêÂ³digo-fonte ê¢â¬â
  `MKIVIDEOS_TOKEN`, por exemplo, êÂ© declarado sem default justamente para forêÂ§ar que a
  credencial exista sêÂ³ no `.env` local.
- O token do bot e qualquer segredo **nunca sêÂ£o escritos no log** (`src/log.ts` sêÂ³ grava
  instruêÂ§êÂ£o truncada, ids de chat/job e mensagens de erro).

---

<div align="center">
  <img src="capa/logo.svg" alt="Arckhé AI" height="32" />
  <p><strong>Arckhé AI</strong></p>
</div>