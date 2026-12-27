# Fotografias no Google Drive compartilhado

## Publicação

1. Revisar e executar no SQL Editor do projeto Delta CorteX a migration
   `migrations/20261222141349_fotografias_google_drive.sql`, antes de publicar o código.
   Ela não copia nem apaga arquivos; preserva os RPCs, IDs e políticas dos módulos existentes.
   Se o trigger de fotografias foi reorganizado no banco, a migration aborta para revisão.
2. Conferir na Vercel, para Production:
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: JSON integral da conta de serviço, somente no servidor.
   - `GOOGLE_DRIVE_ROOT_FOLDER_ID`: ID da pasta Fotografias em um Drive compartilhado.
   - `SUPABASE_SECRET_KEY`: credencial administrativa já utilizada no sistema.
   - `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: configuração existente.
3. Manter a Google Drive API habilitada e conceder à conta de serviço acesso de
   Administrador de conteúdo ao Drive compartilhado dedicado. Não é necessária
   delegação de domínio, login Google dos técnicos nem compartilhamento público.
4. Publicar pelo fluxo GitHub/Vercel habitual.
5. Entrar como administrador em Trabalho de Campo → Fotografias →
   **Armazenamento das fotografias — Google Drive** e usar **Verificar conexão**.

As novas fotos usam exclusivamente o Google Drive. Falta de credenciais, permissão ou
migration retorna erro controlado; não há fallback silencioso para o Storage cheio.
Para desenvolvimento local, configurar as mesmas variáveis em `.env.local`, sem
versionar esse arquivo. Não colocar o JSON da conta de serviço no repositório ou em public.

## Migração do acervo

- **Migrar fotos existentes** copia as fotografias, incluindo arquivos de registros
  logicamente excluídos. A integridade é conferida por tamanho, tipo e SHA-256.
- Os caminhos e IDs do Supabase permanecem; uma tabela de vínculos identifica o arquivo
  correspondente no Drive. As fotos antigas ainda não migradas continuam acessíveis.
- A cópia é retomável e não precisa terminar em uma única sessão. Pode ser interrompida
  após o arquivo atual e executada novamente. Falhas são apresentadas individualmente.
- Depois de validar as fotos no sistema, **Liberar espaço no Supabase** exige confirmação
  explícita e confere novamente a cópia no Drive e o hash do original antes de removê-lo
  fisicamente do Storage. Não exclui linhas, registros, fotos no Drive nem relatórios.
- PDFs, KMZ/KML e anexos de notificações continuam no Storage e não são migrados por esta ferramenta.
  O painel de consumo do Supabase pode levar algum tempo para refletir as remoções.
- Não apagar arquivos ou mover pastas do Drive manualmente: o acervo é necessário ao sistema.

## Operação e segurança

- Autenticação, perfis, troca obrigatória de senha e escopo por projeto são revalidados
  no servidor. A consulta da foto passa pelo RLS antes de acessar o vínculo privado.
- A migração consulta as tabelas de origem usando a sessão do administrador e seus
  grants/RLS existentes. A chave de serviço acessa somente os vínculos auxiliares e
  o Storage; não é necessário ampliar suas permissões sobre as tabelas de origem.
- As tabelas auxiliares têm RLS ativo e nenhum grant para anon/authenticated. Apenas
  o servidor acessa os IDs do Drive, as sessões de upload e as reservas de pastas.
- O JWT fixado pela fila offline é validado no servidor, mantendo a autoria durante envios.
- Fotos continuam no IndexedDB até a confirmação do registro inteiro pelo Supabase.
- Uploads usam blocos de 1 MiB e o offset confirmado pelo Google, respeitando o limite
  de requisição da Vercel. O limite de 50 MiB por foto preserva o limite anterior.
- Downloads são transmitidos em streaming, sem tornar os arquivos públicos. A aba
  Fotografias mantém filtros, miniaturas, agrupamento por visita e ZIP.
- Uploads e downloads passam pelas funções da Vercel: o tráfego continua sujeito
  aos limites e ao consumo do plano da Vercel e às quotas da API do Google Drive.
- As pastas principais usam o nome cadastrado do projeto; cada subpasta usa a data
  do trabalho em `AAAA_MM_DD`, sem alteração de fuso horário. Cada visita conserva
  sua pasta própria, inclusive quando dois trabalhos têm a mesma data.
- IDs estáveis de projeto e visita continuam sendo as chaves internas. Reservas
  de IDs previnem pastas/arquivos duplicados em tentativas simultâneas.
- Para atualizar o acervo já migrado, o administrador usa **Atualizar nomes das
  pastas existentes** no painel de armazenamento da aba Fotografias. A ação muda
  somente os nomes; não move arquivos, não troca IDs e não modifica permissões.
- Se o banco rejeitar um registro depois do envio, a cópia confirmada fica reservada
  para nova tentativa. Não há exclusão automática de arquivos órfãos.
- Não remover as tabelas auxiliares nem reverter o código para uma versão que leia
  fotos exclusivamente do Storage depois da migração/liberação dos originais.

## Verificações sem navegador

`npm run test:fotografias`, `npx tsc --noEmit`, ESLint dos arquivos alterados e
`npm run build -- --webpack`.

O teste de PostgreSQL é opcional no comando padrão. Para executá-lo sem alterar as
dependências do projeto, instale `@electric-sql/pglite@0.3.14` em uma pasta temporária e
defina `DELTA_PGLITE_MODULE` com o caminho absoluto desse módulo antes de rodar os testes.
Ele usa um banco em memória com dados fictícios e não conecta ao Supabase.

## Referências oficiais

- [Upload retomável no Drive](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Contas de serviço](https://developers.google.com/identity/protocols/oauth2/service-account)
- [IDs pré-gerados](https://developers.google.com/workspace/drive/api/guides/create-file#use_a_pre-generated_id_to_upload_files)
- [Limites de funções da Vercel](https://vercel.com/docs/functions/limitations)
