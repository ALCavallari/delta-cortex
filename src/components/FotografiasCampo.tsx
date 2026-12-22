'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { Download, FolderOpen, Images, LoaderCircle, RefreshCw, X } from 'lucide-react';
import type { Cliente, Projeto, Visita } from '@/types';
import type { FotografiaCampoArquivo } from '@/types/fotografiasCampo';
import { FotografiasCampoRepository } from '@/services/fotografiasCampo';
import { baixarZipPeloNavegador, criarZipFotografias, nomeZipFotografias, type JanelaSalvarFotografias } from '@/services/fotografiasDownload';
import { agruparFotografiasPorVisita, validarPeriodoFotografias } from '@/services/fotografiasConsulta';
import { PastaFotografiasCampo } from './PastaFotografiasCampo';
import { MigracaoFotografiasDrive } from './MigracaoFotografiasDrive';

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
  const [projetoId, setProjetoId] = useState('');
  const [visitaId, setVisitaId] = useState('');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [dados, setDados] = useState<{ chave: string; fotos: FotografiaCampoArquivo[] }>();
  const [pastaAberta, setPastaAberta] = useState('');
  const [carregandoFotos, setCarregandoFotos] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [revisao, setRevisao] = useState(0);
  const [visitasSelecionadas, setVisitasSelecionadas] = useState<Set<string>>(new Set());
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
  const visitasProjeto = visitas.filter(v => v.projetoId === projetoId && !v.deletedAt);
  const chave = JSON.stringify([projetoId, visitaId, dataInicio, dataFim]);
  const erroPeriodo = validarPeriodoFotografias({ dataInicio, dataFim });
  const grupos = useMemo(() => dados?.chave === chave ? agruparFotografiasPorVisita(dados.fotos) : [], [dados, chave]);
  const fotos = dados?.chave === chave ? dados.fotos : [];
  const gruposSelecionados = grupos.filter(g => visitasSelecionadas.has(g.visitaId));
  const fotosSelecionadas = gruposSelecionados.flatMap(g => g.fotos);
  const pasta = grupos.find(g => g.visitaId === pastaAberta);
  const paginas = Math.max(1, Math.ceil(grupos.length / 20));
  const paginaAtual = Math.min(pagina, paginas - 1);
  const exibidas = grupos.slice(paginaAtual * 20, (paginaAtual + 1) * 20);

  useEffect(() => {
    if (!projetoId || !projetoValido || erroPeriodo) return;
    let ativo = true;
    void FotografiasCampoRepository.listar(projetoId, visitaId || undefined, { dataInicio, dataFim }).then(lista => {
      if (ativo) { setDados({ chave, fotos: lista }); setErro(''); }
    }).catch(e => { if (ativo) setErro(e instanceof Error ? e.message : 'Não foi possível consultar as fotografias.'); })
      .finally(() => { if (ativo) setCarregandoFotos(false); });
    return () => { ativo = false; };
  }, [projetoId, visitaId, projetoValido, dataInicio, dataFim, chave, erroPeriodo, revisao]);
  useEffect(() => () => trabalho.current?.abort(), []);

  function limparSelecao() { setVisitasSelecionadas(new Set()); setPastaAberta(''); setPagina(0); setErro(''); setAviso(''); }
  function atualizar() { limparSelecao(); setDados(undefined); setCarregandoFotos(true); setRevisao(r => r + 1); }
  function alterarPeriodo(inicio: string, fim: string) {
    setDataInicio(inicio); setDataFim(fim); limparSelecao(); setDados(undefined); setCarregandoFotos(!!projetoId);
  }
  async function baixar(selecao: FotografiaCampoArquivo[]) {
    if (trabalho.current || !projeto || !selecao.length) return;
    const controller = new AbortController();
    trabalho.current = controller;
    setOcupado(true); setCancelando(false); setErro(''); setAviso('');
    setProgresso({ concluidas: 0, total: selecao.length });
    let destino: FileSystemWritableFileStream | undefined;
    try {
      const idsVisitas = new Set(selecao.map(f => f.visitaId));
      const nome = nomeZipFotografias(projeto.abreviacao || projeto.nome,
        idsVisitas.size === 1 ? selecao[0].identificacaoVisita : undefined);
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
    <MigracaoFotografiasDrive />
    <fieldset disabled={carregando || ocupado} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-[1.5fr_1.3fr_1fr_1fr_auto]">
      <label className="space-y-1 text-xs font-semibold text-slate-600">Empreendimento<select className={campo} value={projetoId} onChange={e => {
        setProjetoId(e.target.value); setVisitaId(''); limparSelecao(); setDados(undefined); setCarregandoFotos(!!e.target.value);
      }}><option value="">Selecionar empreendimento</option>{projetos.map(p => <option key={p.id} value={p.id}>{p.nome} · {nomes.get(p.clienteId) ?? 'Cliente'}</option>)}</select></label>
      <label className="space-y-1 text-xs font-semibold text-slate-600">Visita<select className={campo} value={visitaId} disabled={!projetoId || ocupado} onChange={e => {
        setVisitaId(e.target.value); limparSelecao(); setDados(undefined); setCarregandoFotos(true);
      }}><option value="">Todas as visitas do empreendimento</option>{visitasProjeto.map(v => <option key={v.id} value={v.id}>{v.identificacao} · {dataBr(v.data)}</option>)}</select></label>
      <label className="space-y-1 text-xs font-semibold text-slate-600">Data da visita — de<input type="date" min="1900-01-01" max={dataFim || '9999-12-31'} className={campo} value={dataInicio} onChange={e => alterarPeriodo(e.target.value, dataFim)} /></label>
      <label className="space-y-1 text-xs font-semibold text-slate-600">Data da visita — até<input type="date" min={dataInicio || '1900-01-01'} max="9999-12-31" className={campo} value={dataFim} onChange={e => alterarPeriodo(dataInicio, e.target.value)} /></label>
      <button type="button" className={`${botao} self-end`} disabled={!projetoId || ocupado || carregandoFotos || !!erroPeriodo} onClick={atualizar}><RefreshCw size={16} />Atualizar</button>
    </fieldset>
    <p className="text-xs text-slate-500">As fotos são agrupadas pela visita vinculada no sistema. Em registros recorrentes, elas podem estar vinculadas à visita de origem. Apenas fotos já sincronizadas são incluídas. Fotos, registros e visitas excluídos não aparecem nesta consulta.</p>
    {carregando ? <p role="status" className="p-6 text-sm text-slate-500">Carregando empreendimentos e visitas…</p> : !projetos.length ? <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-600">Nenhum empreendimento disponível para seu acesso.</p> : null}
    {erro && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{erro}</p>}
    {erroPeriodo && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{erroPeriodo}</p>}
    {aviso && <p role="status" className="rounded-xl bg-sky-50 p-3 text-sm text-sky-800">{aviso}</p>}
    {projetoId && !projetoValido && <p role="alert" className="text-sm text-amber-800">O empreendimento selecionado está indisponível. Selecione outro projeto.</p>}
    {!projetoId && !carregando && projetos.length > 0 && <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Selecione um empreendimento para consultar suas fotografias.</p>}
    {carregandoFotos && projetoValido && !erroPeriodo && <p role="status" className="flex items-center gap-2 py-6 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" />Consultando fotografias…</p>}
    {projetoValido && !carregandoFotos && !erroPeriodo && dados?.chave === chave && <>
      <p className="text-xs text-slate-500">{escolherDestino ? 'Ao baixar, escolha a pasta e o nome do ZIP na janela de salvamento.' : 'Neste navegador, o destino segue a configuração de downloads. Ative a opção de perguntar onde salvar para escolher uma pasta.'} O ZIP mantém as fotos na qualidade armazenada, com suas estampas, sem a redução aplicada aos PDFs.</p>
      {ocupado && <div role="status" className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-4"><p className="text-sm text-sky-900">{cancelando ? 'Cancelando… aguarde o término da transferência atual.' : `Preparando arquivo: ${progresso.concluidas} de ${progresso.total} foto(s).`}</p><progress className="h-2 w-full accent-[#00AFF0]" value={progresso.concluidas} max={progresso.total || 1} /><button type="button" disabled={cancelando} className={botao} onClick={() => { setCancelando(true); trabalho.current?.abort(); }}>Cancelar download</button></div>}
      {pasta ? <PastaFotografiasCampo key={pasta.visitaId} pasta={pasta} ocupado={ocupado} onVoltar={() => setPastaAberta('')} onBaixar={selecao => void baixar(selecao)} onVisualizar={setVisualizar} /> : <>
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600"><strong>{grupos.length}</strong> visita(s) · {fotos.length} foto(s) · {tamanho(fotos.reduce((s, f) => s + f.tamanhoBytes, 0))} · {gruposSelecionados.length} visita(s) selecionada(s)</p>
          <div className="flex flex-wrap gap-2"><button type="button" className={botao} disabled={ocupado || !fotosSelecionadas.length} onClick={() => void baixar(fotosSelecionadas)}><Download size={16} />Baixar visitas selecionadas (.zip)</button><button type="button" disabled={ocupado || !fotos.length} onClick={() => void baixar(fotos)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#00AFF0] px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50"><Download size={16} />Baixar todas (.zip)</button></div>
        </div>
        {grupos.length > 0 && <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-4 w-4 accent-[#00AFF0]" disabled={ocupado} checked={gruposSelecionados.length === grupos.length} onChange={e => setVisitasSelecionadas(new Set(e.target.checked ? grupos.map(g => g.visitaId) : []))} />Selecionar todas as visitas dos filtros</label>}
        <div className="space-y-3">{exibidas.map(g => <article key={g.visitaId} className={`flex flex-wrap items-center gap-4 rounded-2xl border bg-white p-4 ${visitasSelecionadas.has(g.visitaId) ? 'border-[#00AFF0]' : 'border-slate-200'}`}>
          <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center"><input type="checkbox" className="h-5 w-5 accent-[#00AFF0]" aria-label={`Selecionar pacote de ${g.identificacao}`} disabled={ocupado} checked={visitasSelecionadas.has(g.visitaId)} onChange={e => setVisitasSelecionadas(anterior => { const nova = new Set(anterior); if (e.target.checked) nova.add(g.visitaId); else nova.delete(g.visitaId); return nova; })} /></label>
          <FolderOpen size={28} className="shrink-0 text-[#00AFF0]" aria-hidden /><div className="min-w-32 flex-1"><h2 className="font-bold text-[#333436]">{g.identificacao}</h2><p className="text-sm text-slate-500">{dataBr(g.data)} · {g.fotos.length} foto(s) · {tamanho(g.tamanhoBytes)}</p></div>
          <div className="flex flex-wrap gap-2"><button type="button" className={botao} disabled={ocupado} onClick={() => setPastaAberta(g.visitaId)}><FolderOpen size={16} />Abrir pasta</button><button type="button" className={botao} disabled={ocupado} onClick={() => void baixar(g.fotos)}><Download size={16} />Baixar visita (.zip)</button></div>
        </article>)}</div>
        {!grupos.length && <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500"><Images size={32} className="mx-auto text-slate-300" /><p className="text-sm">Nenhuma visita com fotografias disponível para os filtros selecionados.</p></div>}
        {paginas > 1 && <div className="flex items-center justify-between gap-3 text-sm"><button type="button" className={botao} disabled={!paginaAtual || ocupado} onClick={() => setPagina(p => p - 1)}>Anterior</button><span>Página {paginaAtual + 1} de {paginas}</span><button type="button" className={botao} disabled={paginaAtual >= paginas - 1 || ocupado} onClick={() => setPagina(p => p + 1)}>Próxima</button></div>}
      </>}
    </>}
    {visualizar && <VisualizarFoto foto={visualizar} onClose={() => setVisualizar(null)} />}
  </section>;
}
