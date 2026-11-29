/** Download do S-140 do mês (PDF ou .docx editável). */

export type S140Format = "pdf" | "docx";

export function s140Path(yearMonth: string, format: S140Format = "pdf"): string {
  return `/api/schedule/months/${encodeURIComponent(yearMonth)}/s140.${format}`;
}

export function s140SuggestedFilename(
  yearMonth: string,
  format: S140Format = "pdf",
): string {
  return `S-140-${yearMonth}.${format}`;
}

/**
 * Busca o arquivo com os cookies da sessão e dispara o download.
 * Funciona em navegadores de celular e desktop (blob + object URL).
 */
export async function downloadS140(
  yearMonth: string,
  format: S140Format = "pdf",
): Promise<{ ok: true } | { ok: false; message: string; status?: number }> {
  const res = await fetch(s140Path(yearMonth, format), {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });

  if (!res.ok) {
    if (res.status === 401) {
      return {
        ok: false,
        message: "Sessão necessária para exportar o S-140.",
        status: 401,
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        message: "Mês ainda não gerado. Gere a programação antes de exportar.",
        status: 404,
      };
    }
    return {
      ok: false,
      message: "Não foi possível gerar o S-140. Tente de novo.",
      status: res.status,
    };
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = s140SuggestedFilename(yearMonth, format);
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { ok: true };
}
