# Publicar o CRM na internet

Sobe o CRM, a Evolution API e o HTTPS num servidor só. O Supabase continua na nuvem.
Os exemplos usam `crm.superclean.net.br`; troque `IP` pelo endereço do servidor.

## 1. Contratar o servidor

VPS com **Ubuntu 24.04**, **4 GB de memória** e servidor no Brasil. Anote o IP e a senha de `root`.

## 2. Apontar o domínio

No painel onde fica o DNS do `superclean.net.br`, crie um registro **A**: nome `crm`, valor `IP`.
Não mexa nos outros registros: eles são do site. A mudança pode levar algumas horas.

## 3. Fechar o cadastro público (antes de abrir o CRM)

No painel do Supabase, em **Authentication**:

- **Sign In / Providers**: desligue **Allow new users to sign up**. Sem isso, qualquer pessoa cria conta no seu CRM. Ligue de novo só enquanto alguém da equipe se cadastra.
- **URL Configuration**: coloque `https://crm.superclean.net.br` em **Site URL** e `https://crm.superclean.net.br/**` em **Redirect URLs**. Sem isso, o e-mail de trocar a senha abre o endereço errado.

## 4. Gerar o arquivo de chaves (no seu computador)

Na pasta `wacrm`, no PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\preparar-env.ps1 -Dominio crm.superclean.net.br
```

Ele cria o `deploy\.env` com as chaves que você já usa. Esse arquivo tem senhas: não mande para ninguém nem suba no GitHub.

## 5. Preparar o servidor

Entre com `ssh root@IP` e rode:

```sh
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
curl -fsSL https://get.docker.com | sh
git clone -b feat/evolution-api-provider https://github.com/MatheusSilva013/wacrm /opt/wacrm
```

O código precisa estar no GitHub antes do `git clone`.

## 6. Enviar as chaves (no seu computador)

```powershell
scp .\deploy\.env root@IP:/opt/wacrm/deploy/.env
```

## 7. Ligar tudo (no servidor)

```sh
chmod 600 /opt/wacrm/deploy/.env
cd /opt/wacrm/deploy && docker compose up -d --build
```

Demora alguns minutos na primeira vez. Depois abra `https://crm.superclean.net.br`.

## 8. Conectar o WhatsApp

Se este número já estiver conectado na Evolution do seu computador, desconecte lá antes.

1. No seu computador, abra um túnel para o painel da Evolution e deixe a janela aberta:

   ```powershell
   ssh -L 8081:127.0.0.1:8080 root@IP
   ```

2. Abra `http://localhost:8081/manager`. A chave é a `EVOLUTION_API_KEY` do `deploy\.env`.
3. Crie a instância com o nome que está em `EVOLUTION_INSTANCE` (hoje, `meu-whatsapp`) e leia o QR Code.
4. No servidor, rode `sh /opt/wacrm/deploy/webhook.sh`.
5. No CRM, em **Configurações → WhatsApp**, clique em **Vincular a esta conta**.

## 9. Ligar a Google Agenda (opcional)

Sem isto, o botão **Agendar** abre a agenda já preenchida e você toca em Salvar. Com isto, ele lança sozinho.

1. Entre em https://script.google.com com a conta da agenda e crie um projeto.
2. Apague o que estiver lá, cole o conteúdo de `deploy/google-agenda.gs` e salve.
3. **Implantar > Nova implantação > App da Web**. Executar como: **Eu**. Quem pode acessar: **Qualquer pessoa**.
4. Autorize o acesso à agenda e copie o link que termina em `/exec`. Quem tiver esse link consegue criar eventos na sua agenda: trate como senha.
5. Coloque a linha `GOOGLE_AGENDA_URL=` seguida do link no `.env` do servidor (e no `.env.local` deste computador) e reinicie o CRM.

## Dia a dia

| O que | Comando, dentro de `/opt/wacrm/deploy` |
|---|---|
| Atualizar o CRM | `git pull && docker compose up -d --build` |
| Ver se está tudo no ar | `docker compose ps` |
| Ver erros do CRM | `docker compose logs --tail 100 app` |

Nunca rode `docker compose down -v`: o `-v` apaga a conexão do WhatsApp.
