"use client";

import { useEffect, useState } from "react";
import {
  S89_ROOM_LABELS,
  canCopyImage,
  canShareFiles,
  copyS89Image,
  fetchS89,
  saveFile,
  shareFile,
  type S89Format,
  type S89Room,
} from "@/lib/s89-export";
import { btnOutline, btnPrimary, btnRowClass, fieldClass } from "@/lib/ui";

type Props = {
  partId: string;
  /** false quando o titular ainda não foi designado. */
  ready: boolean;
};

type Status = { kind: "ok" | "error"; text: string } | null;

export function S89Export({ partId, ready }: Props) {
  const [open, setOpen] = useState(false);
  const [room, setRoom] = useState<S89Room>("principal");
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [copySupported, setCopySupported] = useState(false);
  const [shareSupported, setShareSupported] = useState(false);

  useEffect(() => {
    setCopySupported(canCopyImage());
    setShareSupported(canShareFiles());
  }, []);

  async function run(action: string, fn: () => Promise<string>) {
    setBusy(action);
    setStatus(null);
    try {
      setStatus({ kind: "ok", text: await fn() });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setStatus({
        kind: "error",
        text: err instanceof Error ? err.message : "Não foi possível exportar.",
      });
    } finally {
      setBusy(null);
    }
  }

  const onCopy = () =>
    run("copy", async () => {
      try {
        await copyS89Image(partId, room);
        return "Imagem copiada. É só colar na conversa.";
      } catch (err) {
        // Erro da API: repassa. Sem permissão de clipboard: baixa a imagem.
        if (!(err instanceof DOMException)) throw err;
        saveFile(await fetchS89(partId, "png", room));
        return "Não deu para copiar neste navegador; a imagem foi baixada.";
      }
    });

  const onDownload = (format: S89Format) =>
    run(`download-${format}`, async () => {
      saveFile(await fetchS89(partId, format, room));
      return format === "pdf" ? "PDF baixado." : "Imagem baixada.";
    });

  const onShare = (format: S89Format) =>
    run(`share-${format}`, async () => {
      await shareFile(await fetchS89(partId, format, room));
      return "Compartilhado.";
    });

  if (!open) {
    return (
      <button
        type="button"
        className={btnOutline}
        disabled={!ready}
        title={ready ? undefined : "Designe o titular para exportar o S-89"}
        onClick={() => setOpen(true)}
      >
        S-89
      </button>
    );
  }

  return (
    <div className="flex w-full flex-col gap-[var(--space-2)] rounded-[var(--radius-md)] border border-[var(--line)] p-[var(--space-3)]">
      <div className="flex items-center justify-between gap-[var(--space-2)]">
        <p className="text-[var(--text-sm)] font-medium text-[var(--ink)]">
          Exportar S-89
        </p>
        <button
          type="button"
          className="text-[var(--text-sm)] text-[var(--muted)] underline-offset-2 hover:underline"
          onClick={() => {
            setOpen(false);
            setStatus(null);
          }}
        >
          Fechar
        </button>
      </div>
      <label className="text-label">
        Local
        <select
          className={`${fieldClass} mt-[var(--space-1)]`}
          value={room}
          onChange={(e) => setRoom(e.target.value as S89Room)}
        >
          {(Object.keys(S89_ROOM_LABELS) as S89Room[]).map((r) => (
            <option key={r} value={r}>
              {S89_ROOM_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      <div className={btnRowClass}>
        {copySupported ? (
          <button
            type="button"
            className={btnPrimary}
            disabled={busy !== null}
            onClick={() => void onCopy()}
          >
            {busy === "copy" ? "Gerando…" : "Copiar imagem"}
          </button>
        ) : null}
        <button
          type="button"
          className={copySupported ? btnOutline : btnPrimary}
          disabled={busy !== null}
          onClick={() => void onDownload("png")}
        >
          {busy === "download-png" ? "Gerando…" : "Baixar imagem"}
        </button>
        <button
          type="button"
          className={btnOutline}
          disabled={busy !== null}
          onClick={() => void onDownload("pdf")}
        >
          {busy === "download-pdf" ? "Gerando…" : "Baixar PDF"}
        </button>
        {shareSupported ? (
          <>
            <button
              type="button"
              className={btnOutline}
              disabled={busy !== null}
              onClick={() => void onShare("png")}
            >
              {busy === "share-png" ? "Gerando…" : "Compartilhar imagem"}
            </button>
            <button
              type="button"
              className={btnOutline}
              disabled={busy !== null}
              onClick={() => void onShare("pdf")}
            >
              {busy === "share-pdf" ? "Gerando…" : "Compartilhar PDF"}
            </button>
          </>
        ) : null}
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
    </div>
  );
}
