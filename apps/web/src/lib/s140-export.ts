/** Exportação do S-140 do mês: PDF, .docx editável ou imagens (uma por página). */

export type S140Format = "pdf" | "docx" | "png";

/**
 * "admin": rota autenticada, por mês (AAAA-MM).
 * "public": links públicos mensais ("este-mes" / "proximo-mes").
 */
export type S140Source =
  | { kind: "admin"; yearMonth: string }
  | { kind: "public"; slug: "este-mes" | "proximo-mes" };

export type S140File = { blob: Blob; filename: string };

export function s140Path(
  source: S140Source,
  format: S140Format,
  page = 1,
): string {
  const qs = new URLSearchParams({ format });
  if (format === "png") qs.set("page", String(page));
  const base =
    source.kind === "admin"
      ? `/api/schedule/months/${encodeURIComponent(source.yearMonth)}/s140`
      : `/api/public/schedule/${source.slug}/s140`;
  return `${base}?${qs}`;
}

function filenameFrom(res: Response, fallback: string): string {
  const match = /filename="([^"]+)"/.exec(
    res.headers.get("Content-Disposition") ?? "",
  );
  return match?.[1] ?? fallback;
}

async function errorMessage(res: Response): Promise<string> {
  if (res.status === 401) return "Sessão necessária para exportar o S-140.";
  if (res.status === 404) {
    return "Programação do mês indisponível. Gere o mês antes de exportar.";
  }
  return "Não foi possível gerar o S-140. Tente de novo.";
}

async function fetchS140(
  source: S140Source,
  format: S140Format,
  page = 1,
): Promise<S140File & { pageCount: number | null }> {
  const res = await fetch(s140Path(source, format, page), {
    credentials: source.kind === "public" ? "omit" : "include",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  const count = res.headers.get("X-Page-Count");
  return {
    blob: await res.blob(),
    filename: filenameFrom(res, `S-140.${format}`),
    pageCount: count ? Number(count) : null,
  };
}

/** PDF ou .docx do mês inteiro. */
export async function fetchS140Document(
  source: S140Source,
  format: "pdf" | "docx",
): Promise<S140File> {
  const { blob, filename } = await fetchS140(source, format);
  return { blob, filename };
}

/** Todas as páginas como PNG (a 1ª resposta informa o total de páginas). */
export async function fetchS140Images(source: S140Source): Promise<S140File[]> {
  const first = await fetchS140(source, "png", 1);
  const total = first.pageCount ?? 1;
  const rest = await Promise.all(
    Array.from({ length: total - 1 }, (_, i) =>
      fetchS140(source, "png", i + 2),
    ),
  );
  return [first, ...rest].map(({ blob, filename }) => ({ blob, filename }));
}
