/** Exportação do S-89 (designação individual) gerado na hora pela API. */

export type S89Format = "pdf" | "png";

/**
 * "admin" usa a rota autenticada; "public" a rota das programações públicas
 * (só libera partes de períodos com link público ativo). O local é sempre o
 * Salão principal.
 */
export type S89Source = "admin" | "public";

export type S89File = { blob: Blob; filename: string };

export function s89Path(partId: string, format: S89Format, source: S89Source) {
  const base = source === "public" ? "/api/public/schedule/parts" : "/api/parts";
  return `${base}/${encodeURIComponent(partId)}/s89?format=${format}`;
}

function filenameFromResponse(res: Response, fallback: string): string {
  const header = res.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(header);
  return match?.[1] ?? fallback;
}

async function errorMessage(res: Response): Promise<string> {
  if (res.status === 401) return "Sessão necessária para exportar o S-89.";
  if (res.status === 404) return "Esta designação não está mais disponível.";
  try {
    const body = (await res.json()) as { message?: string | string[] };
    const msg = Array.isArray(body.message) ? body.message[0] : body.message;
    if (msg) return msg;
  } catch {
    // corpo não é JSON
  }
  return "Não foi possível gerar o S-89. Tente de novo.";
}

export async function fetchS89(
  partId: string,
  format: S89Format,
  source: S89Source,
): Promise<S89File> {
  const res = await fetch(s89Path(partId, format, source), {
    credentials: source === "public" ? "omit" : "include",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  const blob = await res.blob();
  return { blob, filename: filenameFromResponse(res, `S-89.${format}`) };
}

export function saveFile({ blob, filename }: S89File): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Navegadores só aceitam PNG/texto na área de transferência (não PDF). */
export function canCopyImage(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem !== "undefined"
  );
}

/**
 * Copia o PNG do S-89. O ClipboardItem recebe a Promise do blob para que o
 * Safari aceite a escrita mesmo com o fetch assíncrono (gesto do usuário).
 */
export async function copyS89Image(
  partId: string,
  source: S89Source,
): Promise<void> {
  const blobPromise = fetchS89(partId, "png", source).then((f) => f.blob);
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": blobPromise }),
  ]);
}

export function canShareFiles(): boolean {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  try {
    return navigator.canShare({
      files: [new File([""], "s89.pdf", { type: "application/pdf" })],
    });
  } catch {
    return false;
  }
}

export async function shareFile({ blob, filename }: S89File): Promise<void> {
  const file = new File([blob], filename, { type: blob.type });
  await navigator.share({ files: [file], title: "Designação S-89" });
}

/** Copia um PNG já baixado para a área de transferência. */
export async function copyImageBlob(blob: Blob): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

/** Compartilha vários arquivos de uma vez (ex.: as páginas do S-140). */
export async function shareFiles(
  files: S89File[],
  title: string,
): Promise<void> {
  await navigator.share({
    files: files.map(({ blob, filename }) =>
      new File([blob], filename, { type: blob.type }),
    ),
    title,
  });
}
