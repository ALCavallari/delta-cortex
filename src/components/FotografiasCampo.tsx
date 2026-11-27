'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { Download, Eye, Images, LoaderCircle, RefreshCw, X } from 'lucide-react';
import type { Cliente, Projeto, Visita } from '@/types';
import type { FotografiaCampoArquivo } from '@/types/fotografiasCampo';
import { FotografiasCampoRepository } from '@/services/fotografiasCampo';
import { baixarZipPeloNavegador, criarZipFotografias, nomeZipFotografias, type JanelaSalvarFotografias } from '@/services/fotografiasDownload';
import { normalizarBusca } from '@/services/technicians';

const campo = 'w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm';
const botao = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const observarCompatibilidade = () => () => {};
const suportaDestino = () => typeof window !== 'undefined' && typeof (window as JanelaSalvarFotografias).showSaveFilePicker === 'function';
const tamanho = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
const dataBr = (data: string) => data.split('-').reverse().join('/');

function VisualizarFoto({ foto, onClose }: { foto: FotografiaCampoArquivo; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState('');
  const [erro, setErro] = useState('');
  useEffect(() => {
    const dialog = ref.current;
    let ativo = true;
    let urlCriada = '';
    dialog?.showModal();
    void FotografiasCampoRepository.baixar(foto).then(blob => {
      if (ativo) { urlCriada = URL.createObjectURL(blob); setUrl(urlCriada); }
    }).catch(e => { if (ativo) setErro(e instanceof Error ? e.message : 'Não foi possível carregar a foto.'); });
    return () => { ativo = false; if (urlCriada) URL.revokeObjectURL(urlCriada); dialog?.close(); };
  }, [foto]);
  return <dialog ref={ref} aria-label="Visualizar fotografia" onCancel={e => { e.preventDefault(); onClose(); }} className="m-auto w-[calc(100%_-_2rem)] max-w-5xl rounded-2xl bg-white p-4 text-[#333436] shadow-xl backdrop:bg-slate-900/70">
    <header className="mb-3 flex items-start justify-between gap-3"><div><h2 className="font-bold">{foto.identificacaoVisita} · {foto.tipo === 'Ocorrencia' ? 'Ocorrência' : 'Observação'} · {foto.meio}</h2><p className="text-sm text-slate-500">{new Date(foto.capturadaEm).toLocaleString('pt-BR')}</p></div><button type="button" aria-label="Fechar fotografia" className="rounded-lg p-2 hover:bg-slate-100" onClick={onClose}><X size={22} /></button></header>
    {erro ? <p role="alert" className="p-6 text-sm text-red-700">{erro}</p> : url ? <div className="relative h-[65dvh] bg-slate-100"><Image src={url} alt={`${foto.meio}: ${foto.descricao}`} fill unoptimized sizes="100vw" className="object-contain" /></div> : <p role="status" className="p-10 text-center text-sm text-slate-500">Carregando fotografia…</p>}
  </dialog>;
}

export function FotografiasCampo({ projetos, clientes, visitas, carregando }: {
  projetos: Projeto[]; clientes: Pick<Cliente, 'id' | 'nomeRazaoSocial'>[]; visitas: Visita[]; carregando: boolean;
}) {
  const [busca, setBusca] = useState('');
  const [projetoId, setProjetoId] = useState('');
  const [visitaId, setVisitaId] = useState('');
  const [dados, setDados] = useState<{ projetoId: string; visitaId: string; fotos: FotografiaCampoArquivo[] }>();
  const [carregandoFotos, setCarregandoFotos] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [revisao, setRevisao] = useState(0);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [progresso, setProgresso] = useState({ concluidas: 0, total: 0 });
  const [visualizar, setVisualizar] = useState<FotografiaCampoArquivo | null>(null);
  const trabalho = useRef<AbortController | null>(null);
  const escolherDestino = useSyncExternalStore(observarCompatibilidade, suportaDestino, () => false);
  const projeto = projetos.find(p => p.id === projetoId);
  const projetoValido = !!projeto;
  const nomes = new Map(clientes.map(c => [c.id, c.nomeRazaoSocial]));
  const termo = normalizarBusca(busca);
  const opcoes = projetos.filter(p => p.id === projetoId || normalizarBusca(`${p.nome} ${nomes.get(p.clienteId) ?? ''}`).includes(termo));
  const visitasProjeto = visitas.filter(v => v.projetoId === projetoId && !v.deletedAt);
  const fotos = dados?.projetoId === projetoId && dados.visitaId === visitaId ? dados.fotos : [];
  const fotosSelecionadas = fotos.filter(f => selecionadas.has(f.id));
  const paginas = Math.max(1, Math.ceil(fotos.length / 30));
  const paginaAtual = Math.min(pagina, paginas - 1);
  const exibidas = fotos.slice(paginaAtual * 30, (paginaAtual + 1) * 30);

  useEffect(() => {
    if (!projetoId || !projetoValido) return;
    let ativo = true;
    void FotografiasCampoRepository.listar(projetoId, visitaId || undefined).then(lista => {
      if (ativo) { setDados({ projetoId, visitaId, fotos: lista }); setErro(''); }
    }).catch(e => { if (ativo) setErro(e instanceof Error ? e.message : 'Não foi possível consultar as fotografias.'); })
      .finally(() => { if (ativo) setCarregandoFotos(false); });
    return () => { ativo = false; };
  }, [projetoId, visitaId, projetoValido, revisao]);
  useEffect(() => () => trabalho.current?.abort(), []);

  function limparSelecao() { setSelecionadas(new Set()); setPagina(0); setErro(''); setAviso(''); }
  function atualizar() { limparSelecao(); setDados(undefined); setCarregandoFotos(true); setRevisao(r => r + 1); }
  async function baixar(selecao: FotografiaCampoArquivo[]) {
    if (trabalho.current || !projeto || !selecao.length) return;
    const controller = new AbortController();
    trabalho.current = controller;
    setOcupado(true); setCancelando(false); setErro(''); setAviso('');
    setProgresso({ concluidas: 0, total: selecao.length });
    let destino: FileSystemWritableFileStream | undefined;
    try {
      const nome = nomeZipFotografias(projeto.abreviacao || projeto.nome,
        visitaId ? visitasProjeto.find(v => v.id === visitaId)?.identificacao : undefined);
      const janela = window as JanelaSalvarFotografias;
      // Precisa ocorrer no próprio clique, antes de qualquer consulta ou carregamento assíncrono.
      if (janela.showSaveFilePicker) {
        const handle = await janela.showSaveFilePicker({ suggestedName: nome, excludeAcceptAllOption: true,
          types: [{ description: 'Arquivo de fotografias ZIP', accept: { 'application/zip': ['.zip'] } }],
        });
        controller.signal.throwIfAborted();
        destino = await handle.createWritable();
      }
      controller.signal.throwIfAborted();
      const arquivo = await criarZipFotografias(selecao, projeto.nome, {
        baixar: foto => FotografiasCampoRepository.baixar(foto), destino, signal: controller.signal,
        progresso: (concluidas, total) => setProgresso({ concluidas, total }),
      });
      controller.signal.throwIfAborted();
      if (destino) await destino.close();
      else if (arquivo) baixarZipPeloNavegador(arquivo, nome);
      setAviso(destino ? 'Arquivo ZIP salvo no local escolhido.' : 'Arquivo ZIP preparado e enviado ao download do navegador.');
    } catch (e) {
      await destino?.abort().catch(() => {});
      if (controller.signal.aborted || (e instanceof Error && e.name === 'AbortError')) setAviso('Download cancelado.');
      else setErro(e instanceof Error ? e.message : 'Não foi possível concluir o download. Nenhum ZIP completo foi gerado.');
    } finally {
      trabalho.current = null; setOcupado(false); setCancelando(false);
    }
  }

  return <section className="space-y-4" aria-labelledby="titulo-fotografias-campo">
    <div><h1 id="titulo-fotografias-campo" className="text-2xl font-bold text-[#333436]">Fotografias</h1><p className="mt-1 text-sm text-slate-500">Consulte e baixe as fotografias por empreendimento e visita.</p></div>
    <fieldset disabled={carregando || ocupado} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1.4fr_1.4fr_auto]">
      <label className="space-y-1 text-xs font-semibold text-slate-600">Pesquisar empreendimento<input className={campo} value={busca} onChange={e => setBusca(e.target.value)} placeholder="Nome do projeto ou cliente" /></label>
      <label className="space-y-1 text-xs font-semibold text-slate-600">Empreendimento<select className={campo} value={projetoId} onChange={e => {
        setProjetoId(e.target.value); setVisitaId(''); limparSelecao(); setDados(undefined); setCarregandoFotos(!!e.target.value);
      }}><option value="">Selecionar empreendimento</option>{opcoes.map(p => <option key={p.id} value={p.id}>{p.nome} · {nomes.get(p.clienteId) ?? 'Cliente'}</option>)}</select></label>
      <label className="space-y-1 text-xs font-semibold text-slate-600">Visita<select className={campo} value={visitaId} disabled={!projetoId || ocupado} onChange={e => {
        setVisitaId(e.target.value); limparSelecao(); setDados(undefined); setCarregandoFotos(true);
      }}><option value="">Todas as visitas do empreendimento</option>{visitasProjeto.map(v => <option key={v.id} value={v.id}>{v.identificacao} · {dataBr(v.data)}</option>)}</select></label>
      <button type="button" className={`${botao} self-end`} disabled={!projetoId || ocupado || carregandoFotos} onClick={atualizar}><RefreshCw size={16} />Atualizar</button>
    </fieldset>
    <p className="text-xs text-slate-500">As fotos são agrupadas pela visita vinculada no sistema. Em registros recorrentes, elas podem estar vinculadas à visita de origem. Apenas fotos já sincronizadas são incluídas. Fotos, registros e visitas excluídos não aparecem nesta consulta.</p>
    {carregando ? <p role="status" className="p-6 text-sm text-slate-500">Carregando empreendimentos e visitas…</p> : !projetos.length ? <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-600">Nenhum empreendimento disponível para seu acesso.</p> : null}
    {erro && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{erro}</p>}
    {aviso && <p role="status" className="rounded-xl bg-sky-50 p-3 text-sm text-sky-800">{aviso}</p>}
    {projetoId && !projetoValido && <p role="alert" className="text-sm text-amber-800">O empreendimento selecionado está indisponível. Selecione outro projeto.</p>}
    {!projetoId && !carregando && projetos.length > 0 && <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Selecione um empreendimento para consultar suas fotografias.</p>}
    {carregandoFotos && projetoValido && <p role="status" className="flex items-center gap-2 py-6 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" />Consultando fotografias…</p>}
    {projetoValido && !carregandoFotos && dados?.projetoId === projetoId && dados.visitaId === visitaId && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600"><strong>{fotos.length}</strong> foto(s) · {tamanho(fotos.reduce((s, f) => s + f.tamanhoBytes, 0))} · {fotosSelecionadas.length} selecionada(s)</p>
        <div className="flex flex-wrap gap-2"><button type="button" className={botao} disabled={ocupado || !fotosSelecionadas.length} onClick={() => void baixar(fotosSelecionadas)}><Download size={16} />Baixar selecionadas (.zip)</button><button type="button" disabled={ocupado || !fotos.length} onClick={() => void baixar(fotos)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#00AFF0] px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50"><Download size={16} />Baixar todas (.zip)</button></div>
      </div>
      <p className="text-xs text-slate-500">{escolherDestino ? 'Ao baixar, escolha a pasta e o nome do ZIP na janela de salvamento.' : 'Neste navegador, o destino segue a configuração de downloads. Ative a opção de perguntar onde salvar para escolher uma pasta.'} O ZIP mantém as fotos na qualidade armazenada, com suas estampas, sem a redução aplicada aos PDFs.</p>
      {ocupado && <div role="status" className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-4"><p className="text-sm text-sky-900">{cancelando ? 'Cancelando… aguarde o término da transferência atual.' : `Preparando arquivo: ${progresso.concluidas} de ${progresso.total} foto(s).`}</p><progress className="h-2 w-full accent-[#00AFF0]" value={progresso.concluidas} max={progresso.total || 1} /><button type="button" disabled={cancelando} className={botao} onClick={() => { setCancelando(true); trabalho.current?.abort(); }}>Cancelar download</button></div>}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3"><input type="checkbox" aria-label="Selecionar todas as fotografias dos filtros" disabled={ocupado || !fotos.length} checked={fotos.length > 0 && fotosSelecionadas.length === fotos.length} onChange={e => setSelecionadas(new Set(e.target.checked ? fotos.map(f => f.id) : []))} /></th><th className="p-3">Visita</th><th className="p-3">Registro</th><th className="p-3">Data da fotografia</th><th className="p-3">Tamanho</th><th className="p-3">Visualizar</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{exibidas.map(f => <tr key={f.id} className="hover:bg-slate-50/60"><td className="p-3"><input type="checkbox" aria-label={`Selecionar foto de ${f.identificacaoVisita}, ${f.meio}, ${new Date(f.capturadaEm).toLocaleString('pt-BR')}`} checked={selecionadas.has(f.id)} disabled={ocupado} onChange={e => setSelecionadas(atual => { const nova = new Set(atual); if (e.target.checked) nova.add(f.id); else nova.delete(f.id); return nova; })} /></td><td className="p-3 font-medium">{f.identificacaoVisita}<p className="text-xs text-slate-500">{dataBr(f.dataVisita)}</p></td><td className="max-w-sm p-3"><span className="font-medium">{f.tipo === 'Ocorrencia' ? 'Ocorrência' : 'Observação'} · {f.meio}</span><p className="line-clamp-2 text-xs text-slate-500">{f.descricao}</p></td><td className="whitespace-nowrap p-3">{new Date(f.capturadaEm).toLocaleString('pt-BR')}</td><td className="whitespace-nowrap p-3 tabular-nums">{tamanho(f.tamanhoBytes)}</td><td className="p-3"><button type="button" aria-label="Visualizar fotografia" title="Visualizar fotografia" disabled={ocupado} onClick={() => setVisualizar(f)} className="rounded-lg p-2 text-slate-500 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-50"><Eye size={18} /></button></td></tr>)}</tbody>
      </table></div>{!fotos.length && <div className="space-y-2 p-10 text-center text-slate-500"><Images size={32} className="mx-auto text-slate-300" /><p className="text-sm">Nenhuma fotografia disponível para os filtros selecionados.</p></div>}</div>
      {paginas > 1 && <div className="flex items-center justify-between gap-3 text-sm"><button type="button" className={botao} disabled={!paginaAtual || ocupado} onClick={() => setPagina(p => p - 1)}>Anterior</button><span>Página {paginaAtual + 1} de {paginas}</span><button type="button" className={botao} disabled={paginaAtual >= paginas - 1 || ocupado} onClick={() => setPagina(p => p + 1)}>Próxima</button></div>}
    </>}
    {visualizar && <VisualizarFoto foto={visualizar} onClose={() => setVisualizar(null)} />}
  </section>;
}
