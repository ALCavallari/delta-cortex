/* eslint-disable @typescript-eslint/no-require-imports -- Testes CommonJS com carregamento isolado de módulos TypeScript. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');

function carregar(arquivo, dependencias = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, Buffer, Blob, Response, Request, Headers, URL, URLSearchParams, AbortSignal,
    Uint8Array, TextEncoder, crypto: crypto.webcrypto, process: { env: {} },
    require: nome => nome === 'server-only' ? {} : nome in dependencias ? dependencias[nome] :
      nome === './pastas' ? carregar('src/lib/google-drive/pastas.ts', dependencias, globals) : require(nome), ...globals });
  return exports;
}
function consulta(data, error = null) {
  const q = { data, error };
  for (const metodo of ['select','eq','is','gt','order','limit','in','single','maybeSingle','update']) q[metodo] = () => q;
  return q;
}
function driveBase(globals = {}) { return carregar('src/lib/google-drive/drive.ts', {}, globals); }

test('nomes de pastas preservam o projeto e usam a data civil do trabalho em AAAA_MM_DD', () => {
  const pastas = carregar('src/lib/google-drive/pastas.ts', { './acesso': {}, './drive': driveBase() });
  assert.equal(pastas.nomePastaProjeto(' PCH São Jerônimo '), 'PCH São Jerônimo');
  assert.equal(pastas.nomePastaData('2026-01-02'), '2026_01_02');
  assert.equal(pastas.nomePastaData('2024-02-29'), '2024_02_29');
  for (const data of ['2026-02-29','2026-02-30','2026-13-01','2026-01-02T00:00:00Z','']) assert.throws(() => pastas.nomePastaData(data));
  assert.throws(() => pastas.nomePastaProjeto(' '));
});

test('atualiza pastas existentes pelo mesmo ID e consulta nomes/datas com a sessão autorizada', async () => {
  const renomeadas = [];
  const origem = { from: tabela => {
    assert(['projetos','visitas_sistematicas'].includes(tabela));
    return consulta(tabela === 'projetos' ? { nome: 'PCH São Jerônimo' } : { projeto_id: 'p', data_visita: '2026-01-02' });
  }};
  const servidor = { from: tabela => {
    assert.equal(tabela, 'fotografias_drive_pastas');
    const q = consulta(null);
    q.eq = (_coluna,chave) => { q.data = { drive_folder_id: chave === 'root/projeto/p' ? 'mesmo-projeto-id' : 'mesma-visita-id' }; return q; };
    return q;
  }};
  const pastas = carregar('src/lib/google-drive/pastas.ts', {
    './acesso': { bancoFotosServidor: () => servidor },
    './drive': { ...driveBase(), configuracaoDrive: () => ({ pasta: 'root' }), renomearPastaDrive: async (...dados) => renomeadas.push(dados) },
  });
  await pastas.atualizarPastaExistente(origem, 'projeto', 'p');
  await pastas.atualizarPastaExistente(origem, 'visita', 'v');
  assert.deepEqual(renomeadas, [['mesmo-projeto-id','PCH São Jerônimo','root'],['mesma-visita-id','2026_01_02','mesmo-projeto-id']]);
});

test('pasta já criada é renomeada sem mudar o pai, trocar IDs ou mover arquivos', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = { GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ type: 'service_account', client_email: 'teste@example.invalid',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }), GOOGLE_DRIVE_ROOT_FOLDER_ID: 'root' };
  let nome = 'id-antigo'; let patches = 0;
  const drive = driveBase({ process: { env }, fetch: async (url, init) => {
    if (String(url).includes('oauth2.googleapis.com')) return Response.json({ access_token: 'token-simulado', expires_in: 3600 });
    if (init.method === 'POST') {
      assert.equal(JSON.parse(init.body).id, 'id-fixo');
      return new Response(null, { status: 409 });
    }
    if (init.method === 'PATCH') {
      assert(String(url).includes('/files/id-fixo?'));
      assert.deepEqual(JSON.parse(init.body), { name: 'Projeto Real' });
      nome = JSON.parse(init.body).name; patches++;
      return Response.json({ id: 'id-fixo', name: nome });
    }
    return Response.json({ id: 'id-fixo', name: nome, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] });
  }});
  await drive.criarPastaDrive('id-fixo','Projeto Real','root');
  await drive.criarPastaDrive('id-fixo','Projeto Real','root');
  assert.equal(patches, 1, 'Reexecutar a organização é idempotente');
});

test('organização de pastas só aceita administrador e não recebe IDs externos do navegador', async () => {
  let organizou = false;
  const origem = {};
  const rota = carregar('src/app/api/fotografias/pastas/route.ts', {
    '@/lib/google-drive/acesso': { acessoFotos: async (_r,escrita,admin) => { assert(escrita); assert(admin); return { banco: origem }; },
      idFotoValido: v => typeof v === 'string' && /^[\w-]+$/.test(v), respostaErroFotos: e => { throw e; } },
    '@/lib/google-drive/drive': { ...driveBase(), conferirPastaDrive: async () => {} },
    '@/lib/google-drive/pastas': { atualizarPastaExistente: async (banco,tipo,id) => {
      assert.equal(banco, origem); assert.equal(tipo, 'visita'); assert.equal(id, 'v'); organizou = true; return '2026_01_02';
    } },
  });
  const resposta = await rota.POST(new Request('https://delta.invalid/api/fotografias/pastas', { method: 'POST', body: JSON.stringify({
    tipo: 'visita', id: 'v', nome: 'nome-forjado', drive_folder_id: 'externo', pai: 'outro-drive',
  }) }));
  assert.equal(resposta.status, 200); assert(organizou);
});

test('configuração ausente bloqueia o Drive e não expõe credenciais', () => {
  const drive = driveBase();
  assert.throws(() => drive.configuracaoDrive(), e => e.status === 503 && e.message.includes('GOOGLE_SERVICE_ACCOUNT_JSON'));
});
test('assinatura real das imagens é conferida, inclusive rejeitando SVG', () => {
  const drive = driveBase();
  assert(drive.assinaturaImagem(Uint8Array.from([255,216,255,0]), 'image/jpeg'));
  assert(drive.assinaturaImagem(Uint8Array.from([137,80,78,71,13,10,26,10]), 'image/png'));
  assert(!drive.assinaturaImagem(Buffer.from('<svg onload="..."/>'), 'image/jpeg'));
  assert(!drive.assinaturaImagem(Buffer.from('<svg/>'), 'image/svg+xml'));
});
test('não envia tokens para outro host e não aceita cópia com checksum divergente', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = { GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ type: 'service_account', client_email: 'teste@example.invalid',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }), GOOGLE_DRIVE_ROOT_FOLDER_ID: 'pasta-teste' };
  const urls = [];
  const drive = driveBase({ process: { env }, fetch: async (url, init) => {
    urls.push(String(url));
    if (String(url).includes('oauth2.googleapis.com')) return Response.json({ access_token: 'token-simulado', expires_in: 3600 });
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer token-simulado');
    return Response.json({ id: 'file', size: '3', mimeType: 'image/jpeg', sha256Checksum: 'b'.repeat(64) });
  }});
  await assert.rejects(drive.solicitarDrive('https://outro-host.invalid/arquivo'), e => e.status === 500);
  assert.equal(urls.length, 0);
  await assert.rejects(drive.conferirArquivoDrive('file', 3, 'image/jpeg', 'a'.repeat(64)), e => e.status === 409);
  assert.equal(urls.length, 2);
});

function acessoSimulado({ perfil = 'tecnico', senha = 'liberado', claims = { sub: 'usuario-a', role: 'authenticated', session_id: 's1' }, recuperando = false } = {}) {
  let validou = false;
  const banco = { auth: { getClaims: async token => { validou = token === 'token-fixo'; return { data: { claims }, error: null }; } } };
  const modulo = carregar('src/lib/google-drive/acesso.ts', {
    '@supabase/supabase-js': { createClient: () => banco },
    'next/headers': { cookies: async () => ({ get: () => recuperando ? { value: 's1' } : undefined }) },
    '@/lib/supabase/server': { criarClienteServidor: async () => banco },
    '@/lib/supabase/config': { supabaseConfig: () => ({ url: 'https://teste.invalid', key: 'publica-simulada' }) },
    '@/lib/supabase/session': { COOKIE_RECUPERACAO: 'recovery', lerEstadoSenha: async () => senha, sessaoVerificada: async () => claims },
    '@/lib/supabase/perfil': { lerPerfil: async () => perfil }, './drive': driveBase(),
  });
  return { modulo, validou: () => validou };
}
const request = () => new Request('https://delta.invalid/api/fotografias/envios', { method: 'POST', headers: { Authorization: 'Bearer token-fixo', Origin: 'https://delta.invalid' } });
test('valida o JWT fixado na fila offline e preserva a autoria', async () => {
  const acesso = acessoSimulado();
  assert.equal((await acesso.modulo.acessoFotos(request(), true)).usuarioId, 'usuario-a');
  assert(acesso.validou());
});
test('bloqueia sessão inválida, troca de senha pendente, recuperação e contas inativas', async () => {
  for (const contexto of [{ claims: null }, { senha: 'pendente' }, { recuperando: true }, { perfil: null }]) {
    const acesso = acessoSimulado(contexto);
    await assert.rejects(acesso.modulo.acessoFotos(request(), true), e => [401,403].includes(e.status));
  }
});
test('cliente/leitor não enviam fotos; técnico não migra; origem externa é rejeitada', async () => {
  for (const perfil of ['cliente','leitor']) await assert.rejects(acessoSimulado({ perfil }).modulo.acessoFotos(request(), true), e => e.status === 403);
  await assert.rejects(acessoSimulado().modulo.acessoFotos(request(), true, true), e => e.status === 403);
  await assert.rejects(acessoSimulado().modulo.acessoFotos(new Request('https://delta.invalid/api/fotografias/envios', {
    method: 'POST', headers: { Origin: 'https://externo.invalid' },
  }), true), e => e.status === 403);
});
test('visita e registro de outro projeto não podem receber fotografia', async () => {
  const dados = [
    { id: 'v', projeto_id: 'projeto-a', status: 'em_andamento', criado_em: '2026-12-01' },
    { projeto_id: 'projeto-b' },
  ];
  const banco = { from: () => consulta(dados.shift()) };
  const envios = carregar('src/lib/google-drive/envios.ts', { './acesso': {}, './drive': driveBase() });
  await assert.rejects(envios.conferirVisitaEnvio(banco, 'v', 'outra-visita', 'registro'), e => e.status === 403);
});
test('retoma a partir do último byte confirmado pelo Drive', async () => {
  const drive = driveBase();
  const envios = carregar('src/lib/google-drive/envios.ts', { './acesso': {}, './drive': {
    ...drive, metadadosDrive: async () => null,
    solicitarDrive: async () => new Response(null, { status: 308, headers: { Range: 'bytes=0-1048575' } }),
  }});
  const estado = await envios.estadoEnvio({ upload_id: 'u', sessao_url: 'https://www.googleapis.com/upload/session', tamanho_bytes: 2 * 1024 * 1024, storage_path: 'path' });
  assert.equal(estado.offset, 1024 * 1024);
  assert.equal(estado.concluido, false);
});
test('o navegador não pode definir autor, caminho ou modo de migração do envio', async () => {
  let recebido;
  const rota = carregar('src/app/api/fotografias/envios/route.ts', {
    '@/lib/google-drive/acesso': { acessoFotos: async () => ({ banco: {}, usuarioId: 'usuario-real' }),
      idFotoValido: v => typeof v === 'string' && /^[\w-]+$/.test(v), respostaErroFotos: e => { throw e; } },
    '@/lib/google-drive/drive': driveBase(),
    '@/lib/google-drive/envios': { conferirVisitaEnvio: async () => 'projeto-real',
      criarEnvio: async d => { recebido = d; return {}; }, estadoEnvio: async () => ({ offset: 0 }) },
  });
  await rota.POST(new Request('https://delta.invalid/api/fotografias/envios', { method: 'POST', body: JSON.stringify({
    fotoId: 'f', registroId: 'r', visitaId: 'v', operacionalId: 'v', tamanho: 4, tipo: 'image/jpeg', hash: 'a'.repeat(64),
    path: 'caminho-forjado', migracao: true, usuarioId: 'outro-usuario', projetoId: 'outro-projeto',
  }) }));
  assert.equal(recebido.usuarioId, 'usuario-real'); assert.equal(recebido.projetoId, 'projeto-real');
  assert.equal(recebido.path, undefined); assert.equal(recebido.migracao, undefined);
});
test('não confirma upload quando a verificação de integridade falha', async () => {
  let escreveu = false; const drive = driveBase();
  const envios = carregar('src/lib/google-drive/envios.ts', {
    './acesso': { bancoFotosServidor: () => { escreveu = true; return {}; } },
    './drive': { ...drive, solicitarDrive: async () => new Response(null, { status: 200 }),
      conferirArquivoDrive: async () => { throw new drive.ErroFotos('integridade', 409); } },
  });
  await assert.rejects(envios.enviarBloco({ sessao_url: 'url', tamanho_bytes: 4, tipo_mime: 'image/jpeg' }, 0, Uint8Array.from([255,216,255,0])), e => e.status === 409);
  assert.equal(escreveu, false);
});
test('RLS negando a fotografia impede consulta privilegiada e download no Drive', async () => {
  let privilegiado = false;
  const rota = carregar('src/app/api/fotografias/[id]/route.ts', {
    '@/lib/google-drive/acesso': { acessoFotos: async () => ({ banco: { from: () => consulta(null) } }),
      bancoFotosServidor: () => { privilegiado = true; }, idFotoValido: () => true,
      respostaErroFotos: e => Response.json({}, { status: e.status }) },
    '@/lib/google-drive/drive': driveBase(),
  });
  assert.equal((await rota.GET(new Request('https://delta.invalid/api/fotografias/id'), { params: Promise.resolve({ id: 'id' }) })).status, 404);
  assert.equal(privilegiado, false);
});

test('técnico autorizado lê foto migrada de registro excluído sem bloquear a abertura da visita', async () => {
  let verificouRLS = false;
  let consultouDrive = false;
  const foto = { storage_bucket: 'delta-cortex-visitas-sistematicas', storage_path: 'v/fotografias/f/original', tipo_mime: 'image/jpeg' };
  const q = consulta(foto);
  q.select = campos => {
    assert.equal(campos.includes('!inner'), false, 'Não deve excluir fotos autorizadas pelo estado de exclusão do registro pai');
    return q;
  };
  q.is = (coluna,valor) => { assert.equal(coluna, 'excluido_em'); assert.equal(valor, null); return q; };
  q.maybeSingle = () => { verificouRLS = true; return { data: foto, error: null }; };
  const rota = carregar('src/app/api/fotografias/[id]/route.ts', {
    '@/lib/google-drive/acesso': { acessoFotos: async () => ({ perfil: 'tecnico', banco: { from: () => q } }),
      bancoFotosServidor: () => { assert(verificouRLS); return { from: () => consulta({ drive_file_id: 'foto-drive', confirmado_em: '2026-12-01' }) }; },
      idFotoValido: () => true, respostaErroFotos: e => { throw e; } },
    '@/lib/google-drive/drive': { ...driveBase(), baixarDrive: async id => {
      assert.equal(id, 'foto-drive'); consultouDrive = true;
      return new Response(Uint8Array.from([255,216,255,0]));
    } },
  });
  const resposta = await rota.GET(new Request('https://delta.invalid/api/fotografias/f'), { params: Promise.resolve({ id: 'f' }) });
  assert.equal(resposta.status, 200); assert(consultouDrive);
  assert.equal((await resposta.arrayBuffer()).byteLength, 4);
  const historico = carregar('src/services/fieldHistory.ts');
  const registros = [{ id: 'excluido', deletedAt: '2026-12-01', visitaId: 'v' }, { id: 'ativo', visitaId: 'v' }];
  const visiveis = historico.registrosNoMapa(registros, { id: 'v', criadoEm: '2026-12-02' });
  assert.deepEqual(Array.from(visiveis, r => r.id), ['ativo'], 'A correção do acesso à foto não reapresenta o registro excluído no mapa');
});

test('erro na consulta da foto não é apresentado como falta de permissão do técnico', async () => {
  const rota = carregar('src/app/api/fotografias/[id]/route.ts', {
    '@/lib/google-drive/acesso': { acessoFotos: async () => ({ banco: { from: () => consulta(null, { code: 'PGRST201', message: 'detalhe interno' }) } }),
      bancoFotosServidor: () => { throw new Error('Não deve acessar os vínculos privados'); },
      idFotoValido: () => true, respostaErroFotos: e => Response.json({ erro: e.message }, { status: e.status }) },
    '@/lib/google-drive/drive': driveBase(),
  });
  const resposta = await rota.GET(new Request('https://delta.invalid/api/fotografias/f'), { params: Promise.resolve({ id: 'f' }) });
  assert.equal(resposta.status, 503);
  const data = await resposta.json();
  assert(data.erro.includes('PGRST201')); assert(!data.erro.includes('detalhe interno'));
});

test('liberação de espaço é bloqueada se a cópia no Drive ou o original divergirem', async () => {
  for (const copiaIntegra of [false, true]) {
    let removeu = false;
    const drive = driveBase();
    const mapa = { confirmado_em: '2026-12-01', origem_supabase: true, sha256: 'a'.repeat(64) };
    const banco = {
      from: tabela => consulta(tabela === 'visitas_sistematicas_fotografias'
        ? { storage_bucket: 'delta-cortex-visitas-sistematicas', storage_path: 'v/fotografias/f/a', tamanho_bytes: 4 } : mapa),
      storage: { from: () => ({ exists: async () => ({ data: true, error: null }),
        download: async () => ({ data: new Blob(['origem-alterada']), error: null }),
        remove: async () => { removeu = true; return { error: null }; },
      }) },
    };
    const rota = carregar('src/app/api/fotografias/migracao/route.ts', {
      '@/lib/google-drive/acesso': { acessoFotos: async (_r,_e,admin) => { assert(admin); return { banco }; },
        bancoFotosServidor: () => banco, idFotoValido: () => true, respostaErroFotos: e => Response.json({}, { status: e.status }) },
      '@/lib/google-drive/drive': { ...drive, conferirArquivoDrive: async () => { if (!copiaIntegra) throw new drive.ErroFotos('Cópia divergente',409); } },
      '@/lib/google-drive/envios': {},
    });
    const r = await rota.POST(new Request('https://delta.invalid/api/fotografias/migracao', { method: 'POST', body: JSON.stringify({ id: 'f', acao: 'liberar' }) }));
    assert.equal(r.status, 409); assert.equal(removeu, false);
  }
});

test('migração lista fotos com a sessão do administrador mesmo sem grant da chave de serviço na origem', async () => {
  const consultas = [];
  const origem = { from: tabela => {
    consultas.push(`administrador:${tabela}`);
    assert.equal(tabela, 'visitas_sistematicas_fotografias');
    return consulta([{ id: 'foto-antiga', nome_arquivo: 'foto.jpeg', tamanho_bytes: 4, storage_path: 'v/fotografias/foto-antiga/arquivo' }]);
  }};
  const privado = { from: tabela => {
    consultas.push(`servico:${tabela}`);
    assert.equal(tabela, 'fotografias_drive_arquivos', 'Chave de serviço não deve consultar a tabela de origem');
    return consulta([]);
  }};
  const rota = carregar('src/app/api/fotografias/migracao/route.ts', {
    '@/lib/google-drive/acesso': { acessoFotos: async (_r,_e,admin) => { assert(admin); return { banco: origem }; },
      bancoFotosServidor: () => privado, idFotoValido: () => true, respostaErroFotos: e => { throw e; } },
    '@/lib/google-drive/drive': driveBase(), '@/lib/google-drive/envios': {},
  });
  const resposta = await rota.GET(new Request('https://delta.invalid/api/fotografias/migracao'));
  const json = await resposta.json();
  assert.equal(resposta.status, 200);
  assert.equal(json.itens[0].id, 'foto-antiga');
  assert.equal(json.itens[0].migrada, false);
  assert.deepEqual(consultas, ['administrador:visitas_sistematicas_fotografias','servico:fotografias_drive_arquivos']);
});

test('migration PostgreSQL: preserva originais e protege mapas/arquivos contra acesso indevido', { skip: !process.env.DELTA_PGLITE_MODULE }, async () => {
  const { PGlite } = require(process.env.DELTA_PGLITE_MODULE);
  const banco = new PGlite();
  try {
    await banco.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage; create schema delta_cortex_private;
      grant usage on schema public,auth to authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.projetos(id text primary key);
      create table public.visitas_sistematicas(id text primary key);
      create table storage.objects(bucket_id text,name text,owner_id text);
      create table public.visitas_sistematicas_fotografias(id text primary key,registro_id text,visita_id text,storage_path text,
        storage_bucket text default 'delta-cortex-visitas-sistematicas',tamanho_bytes bigint,tipo_mime text);
      grant select,insert on public.visitas_sistematicas_fotografias to authenticated;
      create function delta_cortex_private.conferir_objeto() returns trigger language plpgsql as $$begin return new;end$$;
      create trigger conferir_fotografia before insert on public.visitas_sistematicas_fotografias for each row execute function delta_cortex_private.conferir_objeto();
      insert into auth.users values('00000000-0000-0000-0000-000000000001');
      insert into projetos values('p'); insert into visitas_sistematicas values('v');
      insert into public.visitas_sistematicas_fotografias values('antiga','r','v','v/fotografias/antiga/original','delta-cortex-visitas-sistematicas',4,'image/jpeg');
      insert into storage.objects values('delta-cortex-visitas-sistematicas','v/fotografias/antiga/original','00000000-0000-0000-0000-000000000001');
    `);
    await banco.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261222141349_fotografias_google_drive.sql'), 'utf8'));
    assert.equal((await banco.query('select count(*)::int n from storage.objects')).rows[0].n, 1);
    assert.equal((await banco.query('select count(*)::int n from visitas_sistematicas_fotografias')).rows[0].n, 1);
    await banco.exec(`insert into fotografias_drive_arquivos(storage_path,fotografia_id,registro_id,visita_id,visita_operacional_id,projeto_id,autor_id,pasta_raiz,drive_file_id,tamanho_bytes,tipo_mime,sha256,confirmado_em)
      values('v/fotografias/nova/drive','nova','r','v','v','p','00000000-0000-0000-0000-000000000001','root','google-id',4,'image/jpeg',repeat('a',64),now());
      set role authenticated;
      select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);`);
    await assert.rejects(banco.query('select * from fotografias_drive_arquivos'));
    await assert.rejects(banco.query("insert into fotografias_drive_pastas values('x','y')"));
    await banco.exec("insert into visitas_sistematicas_fotografias values('nova','r','v','v/fotografias/nova/drive','delta-cortex-visitas-sistematicas',4,'image/jpeg')");
    await assert.rejects(banco.exec("insert into visitas_sistematicas_fotografias values('forjada','r','v','v/fotografias/nova/drive','delta-cortex-visitas-sistematicas',4,'image/jpeg')"));
    await banco.exec("select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false)");
    await assert.rejects(banco.exec("insert into visitas_sistematicas_fotografias values('outra','r','v','v/fotografias/nova/drive','delta-cortex-visitas-sistematicas',4,'image/jpeg')"));
    await banco.exec('reset role; set role service_role;');
    assert.equal((await banco.query('select count(*)::int n from fotografias_drive_arquivos')).rows[0].n, 1);
    await assert.rejects(banco.query('select * from visitas_sistematicas_fotografias'), 'BYPASSRLS não substitui o grant SELECT');
    await banco.exec('reset role; set role authenticated;');
    assert.equal((await banco.query('select count(*)::int n from visitas_sistematicas_fotografias')).rows[0].n, 2);
    await banco.exec("reset role; delete from auth.users where id='00000000-0000-0000-0000-000000000001'");
    assert.equal((await banco.query('select autor_id from fotografias_drive_arquivos')).rows[0].autor_id, null);
  } finally { await banco.close(); }
});
