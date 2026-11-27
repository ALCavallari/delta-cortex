// A foto ocupa no máximo 79 × 85 mm no relatório. 300 dpi preservam a leitura
// da estampa sem carregar no PDF os pixels que só seriam úteis no original.
export const FOTO_RELATORIO = {
  larguraMm: 79,
  alturaMm: 85,
  dpi: 300,
  qualidadesJPEG: [0.82, 0.78, 0.74],
  alvoTotalBytes: 12 * 1024 * 1024,
  alvoMinimoBytes: 120 * 1024,
  alvoMaximoBytes: 220 * 1024,
} as const;

export function dimensoesFotoRelatorio(largura: number, altura: number) {
  if (![largura, altura].every(n => Number.isFinite(n) && n > 0)) {
    throw new Error('Dimensões da fotografia inválidas.');
  }
  const maxW = FOTO_RELATORIO.larguraMm / 25.4 * FOTO_RELATORIO.dpi;
  const maxH = FOTO_RELATORIO.alturaMm / 25.4 * FOTO_RELATORIO.dpi;
  const escala = Math.min(1, maxW / largura, maxH / altura);
  return { w: Math.max(1, Math.round(largura * escala)), h: Math.max(1, Math.round(altura * escala)) };
}

export function alvoBytesFotoRelatorio(quantidadeFotos: number) {
  if (!Number.isInteger(quantidadeFotos) || quantidadeFotos < 1) throw new Error('Quantidade de fotografias inválida.');
  return Math.max(FOTO_RELATORIO.alvoMinimoBytes,
    Math.min(FOTO_RELATORIO.alvoMaximoBytes, Math.floor(FOTO_RELATORIO.alvoTotalBytes / quantidadeFotos)));
}

/** Comprime somente a cópia destinada ao PDF; nunca modifica o original salvo. */
export async function prepararFotoRelatorio(src: string, quantidadeFotos: number) {
  const alvo = alvoBytesFotoRelatorio(quantidadeFotos);
  const img = new Image();
  img.src = src;
  await img.decode();
  const { w, h } = dimensoesFotoRelatorio(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível preparar uma fotografia.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    let melhor: Blob | null = null;
    for (const qualidade of FOTO_RELATORIO.qualidadesJPEG) {
      // Cada tentativa parte do mesmo canvas, evitando recompressões em cascata.
      const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
        if (blob?.type === 'image/jpeg') resolve(blob);
        else reject(new Error('Não foi possível comprimir a fotografia em JPEG.'));
      }, 'image/jpeg', qualidade));
      if (!melhor || jpeg.size < melhor.size) melhor = jpeg;
      if (melhor.size <= alvo) break;
    }
    if (!melhor) throw new Error('Não foi possível preparar uma fotografia.');
    // O alvo é flexível: preserva resolução e qualidade mínimas mesmo em fotos
    // detalhadas ou relatórios extensos, em vez de degradar a imagem sem limite.
    return { jpeg: new Uint8Array(await melhor.arrayBuffer()), w, h };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
