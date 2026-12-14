'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { orientacaoDaCamera, rotacaoFrameFoto } from '@/services/photoOrientation';
import { Camera, Images, LoaderCircle, X } from 'lucide-react';

export interface ResultadoFotosCampo { adicionadas: number; falhas: number }

export function FieldPhotoCapture({ onClose, onFiles, quantidade }: {
  onClose: () => void;
  onFiles: (files: File[]) => Promise<ResultadoFotosCampo>;
  quantidade: number;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);
  const cameraNativaRef = useRef<HTMLInputElement>(null);
  const operacaoRef = useRef(false);
  const ultimaRotacao = useRef(0);
  const tituloId = useId();
  const [pronta, setPronta] = useState(false);
  const [erroCamera, setErroCamera] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [erroFotos, setErroFotos] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    const video = videoRef.current;
    let stream: MediaStream | null = null;
    let ativo = true;
    dialog?.showModal();
    const mudouOrientacao = () => { ultimaRotacao.current = Date.now(); };
    window.screen.orientation?.addEventListener('change', mudouOrientacao);
    window.addEventListener('orientationchange', mudouOrientacao);
    async function abrir() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('indisponivel');
        const recebido = await navigator.mediaDevices.getUserMedia({ audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (!ativo) { recebido.getTracks().forEach(track => track.stop()); return; }
        stream = recebido;
        if (!video) throw new Error('indisponivel');
        video.srcObject = recebido;
        recebido.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
          if (ativo) { setPronta(false); setErroCamera('A câmera foi interrompida. Você pode anexar fotos da galeria ou usar a câmera do dispositivo.'); }
        }));
        await video.play();
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (ativo) {
          setPronta(false);
          setErroCamera('Não foi possível abrir a câmera integrada. Permita o acesso à câmera ou utilize uma das opções abaixo.');
        }
      }
    }
    void abrir();
    return () => {
      ativo = false;
      window.screen.orientation?.removeEventListener('change', mudouOrientacao);
      window.removeEventListener('orientationchange', mudouOrientacao);
      stream?.getTracks().forEach(track => track.stop());
      if (video) video.srcObject = null;
      dialog?.close();
    };
  }, []);

  function iniciarOperacao() {
    if (operacaoRef.current) return false;
    operacaoRef.current = true;
    setOcupado(true); setErroFotos(''); setMensagem('');
    return true;
  }
  function finalizarOperacao() { operacaoRef.current = false; setOcupado(false); }
  async function anexar(files: File[]) {
    const resultado = await onFiles(files);
    if (resultado.adicionadas) setMensagem(`${resultado.adicionadas} foto(s) adicionada(s) ao registro. Você pode tirar ou anexar outras fotos.`);
    if (resultado.falhas) setErroFotos(`${resultado.falhas} foto(s) não puderam ser processadas. Tente novamente com arquivos de imagem compatíveis.`);
  }
  async function selecionar(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || !iniciarOperacao()) return;
    try { await anexar(files); }
    catch (e) { setErroFotos(e instanceof Error ? e.message : 'Não foi possível anexar as fotografias.'); }
    finally { finalizarOperacao(); }
  }
  async function fotografar() {
    const video = videoRef.current;
    if (!video || !pronta || video.readyState < 2 || !video.videoWidth || !video.videoHeight || !iniciarOperacao()) return;
    try {
      // Dá ao vídeo tempo para atualizar as dimensões após a rotação do aparelho.
      const espera = 400 - (Date.now() - ultimaRotacao.current);
      if (espera > 0) await new Promise(resolve => setTimeout(resolve, espera));
      const { horizontal, angle } = orientacaoDaCamera();
      const rotacao = window.matchMedia('(pointer: coarse)').matches
        ? rotacaoFrameFoto(video.videoWidth, video.videoHeight, horizontal, angle) : 0;
      const canvas = document.createElement('canvas');
      canvas.width = rotacao ? video.videoHeight : video.videoWidth;
      canvas.height = rotacao ? video.videoWidth : video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Não foi possível capturar a fotografia.');
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(rotacao * Math.PI / 180);
      ctx.drawImage(video, -video.videoWidth / 2, -video.videoHeight / 2);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        foto => foto ? resolve(foto) : reject(new Error('Não foi possível capturar a fotografia.')), 'image/jpeg', 0.95,
      ));
      await anexar([new File([blob], `foto-campo-${crypto.randomUUID()}.jpg`, { type: 'image/jpeg' })]);
    } catch (e) { setErroFotos(e instanceof Error ? e.message : 'Não foi possível capturar a fotografia.'); }
    finally { finalizarOperacao(); }
  }

  const botao = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold transition-colors disabled:opacity-40';
  return <dialog ref={dialogRef} aria-labelledby={tituloId}
    onCancel={e => { e.preventDefault(); if (!operacaoRef.current) onClose(); }}
    className="fixed inset-0 m-auto h-dvh max-h-dvh w-screen max-w-none overflow-hidden bg-[#333436] p-0 text-white shadow-2xl backdrop:bg-slate-950/80 sm:h-[min(90dvh,800px)] sm:w-[min(100%_-_2rem,56rem)] sm:rounded-2xl">
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
        <div><h2 id={tituloId} className="font-bold">Fotografias do registro</h2><p className="text-xs text-slate-300">{quantidade} foto(s) anexada(s)</p></div>
        <button type="button" disabled={ocupado} onClick={onClose} aria-label="Fechar câmera" className="rounded-lg p-3 hover:bg-white/10 disabled:opacity-40"><X size={22} /></button>
      </header>
      <div className="relative min-h-0 flex-1 bg-black">
        <video ref={videoRef} autoPlay playsInline muted aria-label="Visualização da câmera" className="h-full w-full object-contain"
          onCanPlay={() => setPronta(true)} />
        {!pronta && <div className="absolute inset-0 flex items-center justify-center p-6 text-center"><div className="max-w-sm space-y-3">
          {erroCamera ? <><Camera size={36} className="mx-auto text-slate-400" /><p className="text-sm">{erroCamera}</p>
            <button type="button" disabled={ocupado} onClick={() => cameraNativaRef.current?.click()} className={`${botao} bg-white/15 hover:bg-white/25`}>Abrir câmera do dispositivo</button></>
            : <><LoaderCircle size={30} className="mx-auto animate-spin text-[#00AFF0]" /><p className="text-sm">Abrindo câmera… A galeria já está disponível no canto inferior.</p></>}
        </div></div>}
      </div>
      <div aria-live="polite" className="shrink-0 px-4 pt-2 text-center text-xs">
        {ocupado ? <p className="text-sky-200">Processando fotografias e aplicando estampa…</p> : <>{mensagem && <p className="text-[#A3CA33]">{mensagem}</p>}{erroFotos && <p className="mt-1 text-red-200">{erroFotos}</p>}</>}
      </div>
      <footer className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <input ref={galeriaRef} type="file" accept="image/*" multiple disabled={ocupado} className="hidden" aria-label="Selecionar fotos da galeria" onChange={e => void selecionar(e.currentTarget)} />
        <input ref={cameraNativaRef} type="file" accept="image/*" capture="environment" disabled={ocupado} className="hidden" aria-label="Fotografar com a câmera do dispositivo" onChange={e => void selecionar(e.currentTarget)} />
        <button type="button" disabled={ocupado} onClick={() => galeriaRef.current?.click()} aria-label="Selecionar fotos da galeria" title="Selecionar uma ou várias fotos da galeria" className={`${botao} justify-self-start bg-white/10 hover:bg-white/20`}><Images size={22} /><span className="hidden min-[360px]:inline">Galeria</span></button>
        <button type="button" disabled={ocupado || !pronta} onClick={() => void fotografar()} aria-label="Tirar fotografia" title="Tirar fotografia"
          className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white/60 bg-white text-[#333436] transition-transform active:scale-95 disabled:opacity-40">
          {ocupado ? <LoaderCircle size={28} className="animate-spin" /> : <Camera size={28} />}
        </button>
        <button type="button" disabled={ocupado} onClick={onClose} className={`${botao} justify-self-end bg-[#00AFF0] hover:bg-sky-500`}>Concluir</button>
      </footer>
    </div>
  </dialog>;
}
