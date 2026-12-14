'use client';

import React, { useState } from 'react';
import {
  X,
  Camera,
  AlertTriangle,
  Eye,
  Trash2,
  Save,
  MapPin,
  AlertCircle,
  Maximize2,
} from 'lucide-react';
import {
  TipoRegistro,
  MeioAmbiental,
  GravidadeOcorrencia,
  RegistroCampo,
  Fotografia,
  Visita,
} from '@/types';
import { camposDaPosicao, posicaoInicialRegistro, resolverLocalizacaoRegistro } from '@/services/localizacaoRegistroCampo';
import { aplicarEstampaFoto } from '@/services/photoStamper';
import { RegistroCampoRepository } from '@/services/repositoriosOperacionais';
import { useUsuarioId } from '@/components/auth/PerfilContext';
import { guardarRegistroCampo } from '@/services/filaRegistrosCampo';
import { FieldPhotoOrientation } from '@/components/FieldPhotoOrientation';
import { FieldPhotoCapture, type ResultadoFotosCampo } from '@/components/FieldPhotoCapture';

interface FieldRecordModalProps {
  onClose: () => void;
  visita: Visita;
  registro?: RegistroCampo;
  capturedLat: number | null;
  capturedLng: number | null;
  capturedAccuracy: number | null;
  onRecordSaved: (registro: RegistroCampo) => void;
}

export function FieldRecordModal({
  onClose,
  visita,
  registro,
  capturedLat,
  capturedLng,
  capturedAccuracy,
  onRecordSaved,
}: FieldRecordModalProps) {
  const usuarioId = useUsuarioId();
  // Campos do formulário
  const [tipo, setTipo] = useState<TipoRegistro>(registro?.tipo ?? 'Observacao');
  const [meio, setMeio] = useState<MeioAmbiental>(registro?.meio ?? 'Flora');
  const [descricao, setDescricao] = useState(registro?.descricao ?? '');
  const [gravidade, setGravidade] = useState<GravidadeOcorrencia | ''>(registro?.gravidade ?? '');
  const preservarTipo = !!registro && (registro.visitaId !== visita.id || !!registro.eventos?.length);

  // Fotografias processadas com carimbo Canvas
  const [fotos, setFotos] = useState<Fotografia[]>(registro?.fotos ?? []);
  const fotosOriginaisRemovidas = registro?.fotos?.filter(original => !fotos.some(foto => foto.id === original.id)) ?? [];
  const [processandoFoto, setProcessandoFoto] = useState(false);
  const [fotoVisualizando, setFotoVisualizando] = useState<Fotografia | null>(null);

  const [posicaoInicial] = useState(() => posicaoInicialRegistro(capturedLat, capturedLng, registro));
  const [localizacaoManual, setLocalizacaoManual] = useState(!!registro);
  const [camposUTM, setCamposUTM] = useState(() => camposDaPosicao(posicaoInicial));
  const localizacao = React.useMemo(() => resolverLocalizacaoRegistro(localizacaoManual, camposUTM, posicaoInicial),
    [localizacaoManual, camposUTM, posicaoInicial]);
  const latEstavel = localizacao.posicao?.latitude;
  const lngEstavel = localizacao.posicao?.longitude;
  const utmEstavel = localizacao.posicao?.utm;
  const posicaoAlterada = !!localizacao.posicao &&
    (latEstavel !== posicaoInicial?.latitude || lngEstavel !== posicaoInicial?.longitude);
  const precisaoEstavel = posicaoAlterada || (localizacaoManual && !registro) ? null : capturedAccuracy;
  const [momentoAbertura] = useState(() => registro ? new Date(registro.registradoEm) : new Date());

  // Estados de controle
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const [cameraAberta, setCameraAberta] = useState(false);

  // Se mudar o tipo para Observação, limpa gravidade conforme especificação
  const handleTipoChange = (novoTipo: TipoRegistro) => {
    setTipo(novoTipo);
    if (novoTipo === 'Observacao') {
      setGravidade('');
      setErros((prev) => ({ ...prev, gravidade: '' }));
    }
  };

  // Processamento de fotografia com carimbo indelével Canvas
  const adicionarFotografias = async (files: File[]): Promise<ResultadoFotosCampo> => {
    if (!files.length) return { adicionadas: 0, falhas: 0 };

    if (!utmEstavel) {
      throw new Error('Informe coordenadas válidas antes de anexar fotografias.');
    }

    let adicionadas = 0;
    let falhas = 0;
    try {
      setProcessandoFoto(true);
      const utmFoto = utmEstavel;

      const clienteProjetoStr = visita.identificacaoProjeto
        ? `${visita.clienteNome} (${visita.identificacaoProjeto})`
        : visita.clienteNome;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const dataHoraFoto = new Date();

        try {
          if (file.type && !file.type.startsWith('image/')) throw new Error('Arquivo não é uma imagem.');
          // Aplica a estampa individualmente, preservando as fotos válidas do lote.
          const dataUrlEstampada = await aplicarEstampaFoto(file, {
            dataHora: dataHoraFoto,
            clienteProjeto: clienteProjetoStr,
            utm: utmFoto,
          });

          const novaFoto: Fotografia = {
            id: `foto-${crypto.randomUUID()}`,
            registroCampoId: '', // será atribuído ao salvar o registro
            visitaId: registro?.visitaId ?? visita.id,
            dataUrl: dataUrlEstampada,
            capturadaEm: dataHoraFoto.toISOString(),
            utmInfo: `UTM ${utmFoto.referenciaGeodesica} · ${utmFoto.formatado}`,
            clienteProjetoInfo: clienteProjetoStr,
          };

          setFotos((prev) => [...prev, novaFoto]);
          adicionadas++;
        } catch {
          falhas++;
        }
      }
    } finally {
      setProcessandoFoto(false);
    }
    return { adicionadas, falhas };
  };

  const handleRemoverFoto = (id: string) => {
    setFotos((prev) => prev.filter((f) => f.id !== id));
  };

  const validar = (): boolean => {
    const novosErros: Record<string, string> = {};

    if (!tipo) {
      novosErros.tipo = 'Tipo de registro é obrigatório.';
    }

    if (!meio) {
      novosErros.meio = 'Meio ambiental é obrigatório.';
    }

    if (!descricao.trim()) {
      novosErros.descricao = 'A descrição detalhada da situação observada é obrigatória.';
    }

    // Gravidade é obrigatória APENAS para Ocorrência
    if (tipo === 'Ocorrencia' && !gravidade) {
      novosErros.gravidade = 'Para ocorrências, o nível de gravidade é obrigatório.';
    }

    // Coordenadas válidas são estritamente obrigatórias
    if (!utmEstavel) {
      novosErros.coordenadas = localizacao.erro;
    }

    setErros(novosErros);
    return Object.keys(novosErros).length === 0;
  };

  const handleRegistrar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (salvando || processandoFoto || !validar() || !utmEstavel || !localizacao.posicao) return;
    setErroGeral(null);
    try {
      setSalvando(true);

      const agora = new Date().toISOString();
      const registroId = registro?.id ?? `reg-${crypto.randomUUID()}`;

      // Atualiza o registroCampoId nas fotos capturadas
      const fotosVinculadas: Fotografia[] = fotos.map((f) => ({
        ...f,
        registroCampoId: registroId,
      }));

      const novoRegistro: RegistroCampo = {
        ...(registro ?? {
          projetoId: visita.projetoId, visitaId: visita.id, visitaOrigemIdentificacao: visita.identificacao,
          tecnicoId: visita.executorId, tecnicoNome: visita.executorNome, registradoEm: agora,
        }),
        situacao: tipo === 'Ocorrencia' ? registro?.situacao ?? 'em_aberto' : undefined,
        id: registroId,
        tipo,
        meio,
        descricao: descricao.trim(),
        gravidade: tipo === 'Ocorrencia' && gravidade ? (gravidade as GravidadeOcorrencia) : undefined,
        latitude: localizacao.posicao.latitude,
        longitude: localizacao.posicao.longitude,
        precisaoMetros: precisaoEstavel ?? undefined,
        utmZona: utmEstavel.zona,
        utmHemisferio: utmEstavel.hemisferio,
        utmEasting: utmEstavel.easting,
        utmNorthing: utmEstavel.northing,
        referenciaGeodesica: utmEstavel.referenciaGeodesica,
        fotos: fotosVinculadas,
      };

      let versao = 0;
      if (registro) versao = await RegistroCampoRepository.editar(visita.id, registro, novoRegistro);
      else {
        if (!usuarioId) throw new Error('Identifique sua conta antes de registrar.');
        if (visita.status !== 'em_andamento') throw new Error('Esta visita não está em andamento.');
        await guardarRegistroCampo(usuarioId, novoRegistro);
      }
      onRecordSaved({ ...novoRegistro, versao });
      onClose();
    } catch (err) {
      console.error('Erro ao gravar registro de campo:', err);
      setErroGeral(err instanceof Error ? err.message : 'Falha ao salvar o registro de campo.');
      setSalvando(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in overflow-y-auto">
        <div className="relative w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] sm:max-h-[85vh] flex flex-col">
          {/* Cabeçalho do Modal / Bottom Sheet */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/90 shrink-0">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  tipo === 'Ocorrencia'
                    ? 'bg-red-50 text-[#E53E3E]'
                    : 'bg-blue-50 text-[#00AFF0]'
                }`}
              >
                {tipo === 'Ocorrencia' ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : (
                  <Eye className="w-5 h-5" />
                )}
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#333436]">
                  {registro ? 'Editar Registro de Campo' : 'Novo Registro de Campo'}
                </h2>
                <p className="text-xs text-slate-500">
                  {registro?.visitaOrigemIdentificacao ?? visita.identificacao} • {visita.clienteNome}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={salvando}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Formulário com rolagem própria */}
          <form onSubmit={handleRegistrar} className="p-6 space-y-5 overflow-y-auto flex-1">
            <fieldset disabled={salvando} className="min-w-0 space-y-5">
            {erroGeral && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-sm text-red-700">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>{erroGeral}</span>
              </div>
            )}

            {/* Coordenadas capturadas ou localização manual em UTM SIRGAS 2000 */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
              <div className="flex items-center justify-between text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                <span className="flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#00AFF0]" />
                  {registro ? 'Coordenadas do Registro' : 'Localização do Registro'}
                </span>
                <span>{momentoAbertura.toLocaleTimeString('pt-BR')}</span>
              </div>

              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-[#333436]">
                <input type="checkbox" checked={localizacaoManual} disabled={processandoFoto}
                  onChange={e => { setLocalizacaoManual(e.target.checked); setErros(prev => ({ ...prev, coordenadas: '' })); }}
                  className="h-4 w-4 accent-[#00AFF0]" />
                Localização manual
              </label>
              {localizacaoManual && <fieldset disabled={processandoFoto} className="grid grid-cols-2 gap-3 pt-1">
                <legend className="sr-only">Coordenadas manuais UTM SIRGAS 2000</legend>
                <label className="min-w-0 font-medium">Coordenada E (m) *
                  <input className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5" inputMode="decimal"
                    placeholder="Ex.: 500.000,00" value={camposUTM.easting}
                    onChange={e => setCamposUTM(prev => ({ ...prev, easting: e.target.value }))} />
                </label>
                <label className="min-w-0 font-medium">Coordenada N (m) *
                  <input className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5" inputMode="decimal"
                    placeholder="Coordenada Norte" value={camposUTM.northing}
                    onChange={e => setCamposUTM(prev => ({ ...prev, northing: e.target.value }))} />
                </label>
                <label className="min-w-0 font-medium">Fuso UTM *
                  <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5" value={camposUTM.zona}
                    onChange={e => setCamposUTM(prev => ({ ...prev, zona: e.target.value }))}>
                    <option value="">Selecionar</option>{Array.from({ length: 60 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                  </select>
                </label>
                <label className="min-w-0 font-medium">Hemisfério *
                  <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5" value={camposUTM.hemisferio}
                    onChange={e => setCamposUTM(prev => ({ ...prev, hemisferio: e.target.value as '' | 'N' | 'S' }))}>
                    <option value="">Selecionar</option><option value="S">Sul</option><option value="N">Norte</option>
                  </select>
                </label>
                <p className="col-span-2 text-slate-600">Referência: <strong>SIRGAS 2000</strong>. Informe as coordenadas em metros, com vírgula para decimais. O marcador será posicionado no ponto informado.</p>
                {!utmEstavel && <p role="status" className="col-span-2 text-amber-800">{localizacao.erro}</p>}
              </fieldset>}
              {!localizacaoManual && <p className="text-slate-600">{registro ? 'Mantendo a posição original do registro. Habilite Localização manual para alterar as coordenadas em UTM SIRGAS 2000.' : 'Utilizando a posição GPS capturada ao abrir o formulário.'}</p>}
              {localizacaoManual && fotos.length > 0 && <p className="text-slate-600">As fotos já anexadas mantêm a estampa original. Novas fotos utilizam as coordenadas válidas selecionadas.</p>}
              {utmEstavel ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 font-mono text-slate-700">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-sans">
                      UTM ({utmEstavel.referenciaGeodesica})
                    </span>
                    <span className="font-bold text-[#333436]">
                      Zona {utmEstavel.zona}{utmEstavel.hemisferio}
                    </span>{' '}
                    • E: {utmEstavel.easting.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m | N:{' '}
                    {utmEstavel.northing.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-sans">
                      Latitude / Longitude (Precisão)
                    </span>
                    <span>
                      {latEstavel?.toFixed(6)}°, {lngEstavel?.toFixed(6)}°
                    </span>
                    {localizacaoManual ? <span className="text-slate-500 ml-1">(Localização manual)</span> : precisaoEstavel !== null && (
                      <span className="text-slate-500 ml-1">
                        (±{Math.round(precisaoEstavel)}m)
                      </span>
                    )}
                  </div>
                </div>
              ) : !localizacaoManual && (
                <div className="pt-1 space-y-2">
                  <div className="text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200 flex items-start gap-2 text-xs">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                    <div className="flex-1">
                      <p className="font-bold">Sinal de GPS não detectado neste dispositivo.</p>
                      <p className="text-[11px] text-amber-700 mt-0.5">Habilite Localização manual para informar o ponto em UTM SIRGAS 2000, ou permita o acesso à localização e reabra o formulário após obter o sinal.</p>
                    </div>
                  </div>
                </div>
              )}
              {erros.coordenadas && (
                <p className="text-xs text-red-500 font-medium">{erros.coordenadas}</p>
              )}
            </div>

            {/* 15.1. Tipo (Observação / Ocorrência) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Tipo de Registro *
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={preservarTipo}
                  onClick={() => handleTipoChange('Observacao')}
                  className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-all ${
                    tipo === 'Observacao'
                      ? 'border-[#00AFF0] bg-blue-50 text-[#00AFF0] shadow-xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Eye className="w-4 h-4" />
                  <span>Observação</span>
                </button>

                <button
                  type="button"
                  disabled={preservarTipo}
                  onClick={() => handleTipoChange('Ocorrencia')}
                  className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-all ${
                    tipo === 'Ocorrencia'
                      ? 'border-[#E53E3E] bg-red-50 text-[#E53E3E] shadow-xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Ocorrência</span>
                </button>
              </div>
              {preservarTipo && <p className="mt-2 text-xs text-slate-600">O tipo fica fixo para preservar o histórico do registro.</p>}
            </div>

            {/* 15.2. Meio (Fauna, Físico, Flora, Social) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Meio Ambiental *
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['Flora', 'Fauna', 'Físico', 'Social'] as MeioAmbiental[]).map((m) => (
                  <button
                    type="button"
                    key={m}
                    onClick={() => setMeio(m)}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold text-center transition-all ${
                      meio === m
                        ? 'border-[#A3CA33] bg-emerald-50 text-emerald-800 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* 15.4. Gravidade (Condicional: apenas quando Ocorrência) */}
            {tipo === 'Ocorrencia' && (
              <div className="p-4 bg-red-50/50 border border-red-200 rounded-2xl animate-fade-in">
                <label className="block text-xs font-bold text-red-800 uppercase tracking-wider mb-2">
                  Gravidade da Ocorrência *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Leve', 'Grave', 'Gravíssima'] as GravidadeOcorrencia[]).map((g) => (
                    <button
                      type="button"
                      key={g}
                      onClick={() => {
                        setGravidade(g);
                        if (erros.gravidade) setErros((prev) => ({ ...prev, gravidade: '' }));
                      }}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold text-center transition-all ${
                        gravidade === g
                          ? 'border-[#E53E3E] bg-[#E53E3E] text-white shadow-xs'
                          : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                {erros.gravidade && (
                  <p className="mt-2 text-xs text-red-600 font-medium">{erros.gravidade}</p>
                )}
              </div>
            )}

            {/* 15.3. Descrição */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Descrição Detalhada do Registro *
              </label>
              <textarea
                rows={4}
                lang="pt-BR"
                spellCheck
                value={descricao}
                onChange={(e) => {
                  setDescricao(e.target.value);
                  if (erros.descricao) setErros((prev) => ({ ...prev, descricao: '' }));
                }}
                placeholder="Descreva minuciosamente a condição identificada em campo (ex: presença de espécie exótica invasora na margem direita do reservatório, evidência de erosão no talude, etc.)..."
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-hidden focus:ring-2 transition-all ${
                  erros.descricao
                    ? 'border-red-400 focus:ring-red-200 bg-red-50/20'
                    : 'border-slate-300 focus:border-[#00AFF0] focus:ring-blue-100'
                }`}
              />
              {erros.descricao && (
                <p className="mt-1 text-xs text-red-500 font-medium">{erros.descricao}</p>
              )}
            </div>

            {/* 17 & 18. Fotografias com Carimbo Automático Canvas */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Fotografias Georreferenciadas{' '}
                  <span className="text-slate-400 font-normal">(Com estampa oficial UTM)</span>
                </label>
                <span className="text-xs text-slate-500">{fotos.length} foto(s)</span>
              </div>

              {/* Botão de Captura / Upload */}
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => {
                    if (!utmEstavel) { setErros(prev => ({ ...prev, coordenadas: localizacao.erro })); return; }
                    setCameraAberta(true);
                  }}
                  disabled={processandoFoto}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-slate-100 hover:bg-slate-200 text-[#333436] transition-colors active:scale-95 border border-slate-200"
                >
                  <Camera className="w-4 h-4 text-[#00AFF0]" />
                  <span>{processandoFoto ? 'Processando fotografias...' : 'Tirar Fotografia / Anexar'}</span>
                </button>
                {fotosOriginaisRemovidas.length > 0 && <button type="button"
                  onClick={() => setFotos(atuais => [...atuais, ...fotosOriginaisRemovidas])}
                  className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  Restaurar fotos removidas
                </button>}
              </div>

              {/* Miniaturas das fotos estampadas */}
              {fotos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                  {fotos.map((foto, index) => (
                    <div
                      key={foto.id}
                      className="group relative rounded-xl overflow-hidden border border-slate-200 aspect-video bg-black shadow-xs"
                    >
                      <button type="button" onClick={() => setFotoVisualizando(foto)}
                        aria-label={`Abrir e ajustar orientação da foto ${index + 1}`} className="block w-full h-full">
                      <img
                        src={foto.dataUrl}
                        alt={`Foto ${index + 1}`}
                        className="w-full h-full object-cover"
                      />
                      </button>

                      {/* Overlay de Ações */}
                      <div className="pointer-events-none absolute inset-0 bg-slate-900/30 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setFotoVisualizando(foto)}
                          className="pointer-events-auto p-2.5 rounded-lg bg-white/90 text-slate-700 hover:bg-white hover:text-[#00AFF0]"
                          title="Ampliar e ajustar orientação" aria-label={`Ampliar e ajustar orientação da foto ${index + 1}`}
                        >
                          <Maximize2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoverFoto(foto.id)}
                          className="pointer-events-auto p-2.5 rounded-lg bg-red-600/90 text-white hover:bg-red-600"
                          title="Remover fotografia"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <span className="absolute bottom-1 left-1.5 text-[9px] font-mono text-white/90 bg-black/60 px-1.5 py-0.5 rounded">
                        Foto {index + 1}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 19. Botão Registrar */}
            <div className="pt-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={salvando}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition-all"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando || processandoFoto}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold text-white bg-[#00AFF0] hover:bg-[#0098d1] active:scale-[0.99] transition-all shadow-md shadow-blue-400/20 disabled:opacity-70"
              >
                <Save className="w-4 h-4" />
                <span>{salvando ? 'Gravando Registro...' : registro ? 'Salvar Alterações' : 'Registrar'}</span>
              </button>
            </div>
            </fieldset>
          </form>
        </div>
      </div>

      {cameraAberta && <FieldPhotoCapture quantidade={fotos.length} onClose={() => setCameraAberta(false)} onFiles={adicionarFotografias} />}

      {fotoVisualizando && <FieldPhotoOrientation foto={fotoVisualizando}
        onClose={() => setFotoVisualizando(null)}
        onApply={dataUrl => {
          // Um novo ID faz a edição enviar o arquivo, sem sobrescrever fotos de relatórios existentes.
          const substituta = { ...fotoVisualizando, id: `foto-${crypto.randomUUID()}`, dataUrl };
          setFotos(atuais => atuais.map(foto => foto.id === fotoVisualizando.id ? substituta : foto));
          setFotoVisualizando(null);
        }} />}
    </>
  );
}
