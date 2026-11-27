'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowLeft, Download, ImageOff, LoaderCircle } from 'lucide-react';
import type { FotografiaCampoArquivo, PastaFotografiasVisita } from '@/types/fotografiasCampo';
import { FotografiasCampoRepository } from '@/services/fotografiasCampo';
import { criarFilaMiniaturas, criarMiniaturaCampo } from '@/services/miniaturasCampo';

const botao = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';

function MiniaturaFoto({ foto, fila, onVisualizar, selecionada, onSelecionar, ocupado }: {
  foto: FotografiaCampoArquivo; fila: ReturnType<typeof criarFilaMiniaturas>;
  onVisualizar: (foto: FotografiaCampoArquivo) => void; selecionada: boolean; onSelecionar: (marcada: boolean) => void; ocupado: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [resultado, setResultado] = useState<{ foto: FotografiaCampoArquivo; url?: string; erro?: boolean }>();
  useEffect(() => {
    let ativo = true;
    let iniciado = false;
    let url = '';
    const controller = new AbortController();
    const carregar = () => {
      if (iniciado) return;
      iniciado = true;
      void fila(() => criarMiniaturaCampo(() => FotografiasCampoRepository.baixar(foto), controller.signal))
        .then(blob => { if (ativo) { url = URL.createObjectURL(blob); setResultado({ foto, url }); } })
        .catch(() => { if (ativo) setResultado({ foto, erro: true }); });
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined' && ref.current) {
      observer = new IntersectionObserver(entradas => { if (entradas.some(e => e.isIntersecting)) { observer?.disconnect(); carregar(); } }, { rootMargin: '150px' });
      observer.observe(ref.current);
    } else carregar();
    return () => { ativo = false; controller.abort(); observer?.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [foto, fila]);
  const atual = resultado?.foto === foto ? resultado : undefined;
  return <article className={`overflow-hidden rounded-2xl border bg-white ${selecionada ? 'border-[#00AFF0] ring-1 ring-[#00AFF0]' : 'border-slate-200'}`}>
    <div ref={ref} className="relative aspect-[4/3] bg-slate-100">
      <button type="button" disabled={ocupado} className="absolute inset-0 h-full w-full" aria-label={`Ampliar fotografia: ${foto.descricao}`} onClick={() => onVisualizar(foto)}>
        {atual?.url ? <Image src={atual.url} alt={`${foto.tipo === 'Ocorrencia' ? 'Ocorrência' : 'Observação'} · ${foto.meio}`} fill unoptimized sizes="(min-width: 1024px) 300px, 50vw" className="object-contain" />
          : atual?.erro ? <span className="flex h-full flex-col items-center justify-center gap-2 p-3 text-xs text-slate-500"><ImageOff size={24} />Miniatura indisponível · toque para abrir</span>
          : <span className="flex h-full items-center justify-center"><LoaderCircle size={24} className="animate-spin text-slate-400" /></span>}
      </button>
      <label className="absolute top-2 left-2 flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl bg-white/95 shadow-sm">
        <input type="checkbox" aria-label={`Selecionar fotografia de ${foto.meio}, ${new Date(foto.capturadaEm).toLocaleString('pt-BR')}`} checked={selecionada} disabled={ocupado} onChange={e => onSelecionar(e.target.checked)} className="h-5 w-5 accent-[#00AFF0]" />
      </label>
    </div>
    <div className="space-y-1 p-3"><p className="text-sm font-semibold">{foto.tipo === 'Ocorrencia' ? 'Ocorrência' : 'Observação'} · {foto.meio}</p><p className="line-clamp-2 text-xs text-slate-500">{foto.descricao}</p><p className="text-xs text-slate-500">{new Date(foto.capturadaEm).toLocaleString('pt-BR')}</p></div>
  </article>;
}

export function PastaFotografiasCampo({ pasta, ocupado, onVoltar, onBaixar, onVisualizar }: {
  pasta: PastaFotografiasVisita; ocupado: boolean; onVoltar: () => void;
  onBaixar: (fotos: FotografiaCampoArquivo[]) => void; onVisualizar: (foto: FotografiaCampoArquivo) => void;
}) {
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(0);
  const [fila] = useState(() => criarFilaMiniaturas());
  const fotosSelecionadas = pasta.fotos.filter(f => selecionadas.has(f.id));
  const paginas = Math.max(1, Math.ceil(pasta.fotos.length / 12));
  const atual = Math.min(pagina, paginas - 1);
  return <div className="space-y-4">
    <button type="button" className={botao} disabled={ocupado} onClick={onVoltar}><ArrowLeft size={17} />Voltar às visitas</button>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-[#333436]">{pasta.identificacao}</h2><p className="text-sm text-slate-500">{pasta.data.split('-').reverse().join('/')} · {pasta.fotos.length} foto(s) · {fotosSelecionadas.length} selecionada(s)</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={botao} disabled={ocupado || !fotosSelecionadas.length} onClick={() => onBaixar(fotosSelecionadas)}><Download size={16} />Baixar selecionadas (.zip)</button><button type="button" className={botao} disabled={ocupado || !pasta.fotos.length} onClick={() => onBaixar(pasta.fotos)}><Download size={16} />Baixar visita (.zip)</button></div>
    </div>
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium"><input type="checkbox" disabled={ocupado || !pasta.fotos.length} checked={pasta.fotos.length > 0 && fotosSelecionadas.length === pasta.fotos.length} onChange={e => setSelecionadas(new Set(e.target.checked ? pasta.fotos.map(f => f.id) : []))} className="h-4 w-4 accent-[#00AFF0]" />Selecionar todas as fotos desta visita</label>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{pasta.fotos.slice(atual * 12, (atual + 1) * 12).map(f => <MiniaturaFoto key={f.id} foto={f} fila={fila} ocupado={ocupado} selecionada={selecionadas.has(f.id)} onVisualizar={onVisualizar} onSelecionar={marcada => setSelecionadas(anterior => { const nova = new Set(anterior); if (marcada) nova.add(f.id); else nova.delete(f.id); return nova; })} />)}</div>
    {paginas > 1 && <div className="flex items-center justify-between gap-3 text-sm"><button type="button" className={botao} disabled={!atual || ocupado} onClick={() => setPagina(p => p - 1)}>Anterior</button><span>Página {atual + 1} de {paginas}</span><button type="button" className={botao} disabled={atual >= paginas - 1 || ocupado} onClick={() => setPagina(p => p + 1)}>Próxima</button></div>}
  </div>;
}
