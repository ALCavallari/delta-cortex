/** Limita a leitura e a decodificação de originais grandes no celular. */
export function criarFilaMiniaturas() {
  let ativas = 0;
  const pendentes: (() => void)[] = [];
  function proxima() {
    while (ativas < 2 && pendentes.length) {
      ativas++;
      pendentes.shift()!();
    }
  }
  return <T>(tarefa: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    pendentes.push(() => {
      void Promise.resolve().then(tarefa).then(resolve, reject).finally(() => { ativas--; proxima(); });
    });
    proxima();
  });
}

/** A miniatura existe só em memória. O arquivo salvo e o ZIP usam o original. */
export async function criarMiniaturaCampo(baixar: () => Promise<Blob>, signal: AbortSignal) {
  signal.throwIfAborted();
  const original = await baixar();
  signal.throwIfAborted();
  const url = URL.createObjectURL(original);
  const canvas = document.createElement('canvas');
  try {
    const imagem = new Image();
    imagem.src = url;
    await imagem.decode();
    signal.throwIfAborted();
    if (!imagem.naturalWidth || !imagem.naturalHeight) throw new Error('Fotografia inválida.');
    const escala = Math.min(1, 480 / Math.max(imagem.naturalWidth, imagem.naturalHeight));
    canvas.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
    canvas.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível preparar a miniatura.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imagem, 0, 0, canvas.width, canvas.height);
    const miniatura = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob); else reject(new Error('Não foi possível preparar a miniatura.'));
    }, 'image/jpeg', 0.76));
    signal.throwIfAborted();
    return miniatura;
  } finally { URL.revokeObjectURL(url); canvas.width = 0; canvas.height = 0; }
}
