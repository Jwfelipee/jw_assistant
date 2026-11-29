"use client";

import { useEffect, useState } from "react";
import {
  fetchS140Document,
  fetchS140Images,
  type S140File,
  type S140Source,
} from "@/lib/s140-export";
import {
  canCopyImage,
  canShareFiles,
  copyImageBlob,
  saveFile,
  shareFiles,
} from "@/lib/s89-export";
import { btnOutline, btnPrimary, btnRowClass } from "@/lib/ui";

type Props = {
  source: S140Source;
  disabled?: boolean;
  /** Chamado quando a API responde 401 (sessão expirada). */
  onUnauthorized?: () => void;
};

type Status = { kind: "ok" | "error"; text: string } | null;
type Page = S140File & { url: string };

export function S140Export({ source, disabled, onUnauthorized }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [copySupported, setCopySupported] = useState(false);
  const [shareSupported, setShareSupported] = useState(false);

  useEffect(() => {
    setCopySupported(canCopyImage());
    setShareSupported(canShareFiles());
  }, []);

  // Libera as URLs das miniaturas ao trocar/fechar.
  useEffect(() => {
    return () => pages?.forEach((p) => URL.revokeObjectURL(p.url));
  }, [pages]);

  async function run(action: string, fn: () => Promise<string | null>) {
    setBusy(action);
    setStatus(null);
    try {
      const text = await fn();
      if (text) setStatus({ kind: "ok", text });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      const text =
        err instanceof Error ? err.message : "Não foi possível exportar.";
      if (text.startsWith("Sessão")) onUnauthorized?.();
      setStatus({ kind: "error", text });
    } finally {
      setBusy(null);
    }
  }

  const onDocument = (format: "pdf" | "docx") =>
    run(format, async () => {
      saveFile(await fetchS140Document(source, format));
      return format === "pdf" ? "PDF baixado." : "Arquivo do Word baixado.";
    });

  const onImages = () =>
    run("png", async () => {
      const files = await fetchS140Images(source);
      setPages(files.map((f) => ({ ...f, url: URL.createObjectURL(f.blob) })));
      return null;
    });

  const onCopy = (page: Page, index: number) =>
    run(`copy-${index}`, async () => {
      try {
        await copyImageBlob(page.blob);
        return `Página ${index + 1} copiada. É só colar na conversa.`;
      } catch {
        saveFile(page);
        return "Não deu para copiar neste navegador; a imagem foi baixada.";
      }
    });

  const onShareAll = () =>
    run("share", async () => {
      if (!pages) return null;
      await shareFiles(pages, "Programação S-140");
      return "Compartilhado.";
    });

  const onDownloadAll = () =>
    run("download-all", async () => {
      pages?.forEach((p) => saveFile(p));
      return pages && pages.length > 1 ? "Imagens baixadas." : "Imagem baixada.";
    });

  const locked = disabled || busy !== null;

  return (
    <div className="flex w-full flex-col gap-[var(--space-3)]">
      <div className={btnRowClass}>
        <button
          type="button"
          className={btnPrimary}
          disabled={locked}
          onClick={() => void onDocument("pdf")}
        >
          {busy === "pdf" ? "Gerando PDF…" : "S-140 em PDF"}
        </button>
        <button
          type="button"
          className={btnOutline}
          disabled={locked}
          onClick={() => void onImages()}
        >
          {busy === "png" ? "Gerando imagens…" : "Imagens"}
        </button>
        <button
          type="button"
          className={btnOutline}
          disabled={locked}
          onClick={() => void onDocument("docx")}
        >
          {busy === "docx" ? "Gerando…" : "Word (.docx)"}
        </button>
      </div>

      {status ? (
        <p
          role={status.kind === "error" ? "alert" : "status"}
          className={`text-[var(--text-sm)] ${
            status.kind === "error" ? "text-[var(--danger)]" : "text-[var(--accent)]"
          }`}
        >
          {status.text}
        </p>
      ) : null}

      {pages ? (
        <section
          aria-label="Páginas do S-140"
          className="flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] border border-[var(--line)] p-[var(--space-3)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
            <p className="text-[var(--text-sm)] font-medium text-[var(--ink)]">
              {pages.length === 1 ? "1 página" : `${pages.length} páginas`}
            </p>
            <div className={btnRowClass}>
              {shareSupported ? (
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={locked}
                  onClick={() => void onShareAll()}
                >
                  Compartilhar todas
                </button>
              ) : null}
              <button
                type="button"
                className={btnOutline}
                disabled={locked}
                onClick={() => void onDownloadAll()}
              >
                Baixar todas
              </button>
              <button
                type="button"
                className={btnOutline}
                onClick={() => setPages(null)}
              >
                Fechar
              </button>
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-[var(--space-3)] sm:grid-cols-2">
            {pages.map((page, index) => (
              <li
                key={page.filename}
                className="flex flex-col gap-[var(--space-2)]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- blob local */}
                <img
                  src={page.url}
                  alt={`S-140, página ${index + 1}`}
                  className="w-full rounded-[var(--radius-md)] border border-[var(--line)] bg-white"
                />
                <div className={btnRowClass}>
                  {copySupported ? (
                    <button
                      type="button"
                      className={btnOutline}
                      disabled={locked}
                      onClick={() => void onCopy(page, index)}
                    >
                      Copiar página {index + 1}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={btnOutline}
                    disabled={locked}
                    onClick={() => saveFile(page)}
                  >
                    Baixar página {index + 1}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
