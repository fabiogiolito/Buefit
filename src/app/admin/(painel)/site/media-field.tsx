"use client";

import { upload } from "@vercel/blob/client";
import { useEffect, useState } from "react";
import { DropZone, Field, Input, Progress, Text } from "uizg";
import { isVideo, MAX_IMAGE_MB, MAX_VIDEO_MB, mediaError } from "@/lib/catalog";
import css from "../components/admin.module.css";

export type MediaStatus = "ok" | "a carregar" | "erro";

export const UploadNote = () => <Text size="sm" tone="muted">O envio de ficheiros ainda não está ligado. Nas fotos e vídeos, usa um ficheiro que já esteja no site (ex.: /images/galeria/04.jpg) ou o endereço https de uma imagem.</Text>;

/* Foto ou vídeo: enviar um ficheiro (se houver Blob) ou escrever um caminho/endereço. Mostra-o sempre antes de gravar;
   onStatus diz ao formulário se o browser o conseguiu abrir. */
export function MediaField({ label, hint, value, error, canUpload, imageOnly, onChange, onStatus }: {
  label: string; hint?: string; value: string; error?: string; canUpload: boolean; imageOnly?: boolean; onChange: (url: string) => void; onStatus: (status: MediaStatus) => void;
}) {
  const [loaded, setLoaded] = useState<{ url: string; ok: boolean; size?: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const url = value.trim();
  // Só tenta abrir quando se para de escrever, para não pedir um ficheiro por letra.
  const [settled, setSettled] = useState(url);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(url), 400);
    return () => clearTimeout(timer);
  }, [url]);
  const invalid = url ? mediaError(url) ?? (imageOnly && isVideo(url) ? "Tem de ser uma imagem." : null) : null;
  const result = loaded?.url === url ? loaded : null;
  // Vazio é com o servidor, que sabe se o campo é obrigatório.
  const status: MediaStatus = progress !== null ? "a carregar" : !url ? "ok" : invalid || result?.ok === false ? "erro" : result ? "ok" : "a carregar";
  useEffect(() => { onStatus(status); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async ([file]: File[]) => {
    const video = file.type === "video/mp4";
    const limit = video ? MAX_VIDEO_MB : MAX_IMAGE_MB;
    if (file.size > limit * 1024 * 1024) return setUploadError(`Este ficheiro tem ${Math.ceil(file.size / 1024 / 1024)} MB. O máximo é ${limit} MB para ${video ? "vídeos" : "imagens"}.`);
    setUploadError("");
    setProgress(0);
    try {
      const blob = await upload(`site/${file.name}`, file, { access: "public", handleUploadUrl: "/admin/ficheiros", contentType: file.type, multipart: video, onUploadProgress: (e) => setProgress(e.percentage) });
      onChange(blob.url);
    } catch {
      setUploadError("Não foi possível enviar o ficheiro. Verifica a ligação e tenta outra vez.");
    }
    setProgress(null);
  };

  const message = error ?? invalid ?? (result?.ok === false ? "Não foi possível abrir este ficheiro. Confirma o caminho ou o endereço." : undefined);
  const done = (ok: boolean, size?: string) => setLoaded({ url, ok, size });
  return (
    <div className={css.tight}>
      {canUpload && (
        <DropZone multiple={false} disabled={progress !== null} accept={imageOnly ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,video/mp4"} onFiles={send}
          title={`${label}: larga aqui um ficheiro ou toca para escolher`} description={`JPG, PNG ou WebP até ${MAX_IMAGE_MB} MB${imageOnly ? "" : `, MP4 até ${MAX_VIDEO_MB} MB`}`} />
      )}
      {progress !== null && <Progress value={progress} max={100} label="A enviar" />}
      {uploadError && <Text className={css.error} role="alert">{uploadError}</Text>}
      <Field label={canUpload ? `${label}: ou usa um endereço` : label} error={!!message} hint={message ?? hint}>
        <Input value={value} maxLength={1000} inputMode="url" autoCapitalize="none" spellCheck={false} onChange={(e) => onChange(e.target.value)} />
      </Field>
      {url && settled === url && !invalid && (isVideo(url)
        ? <video key={url} className={css.media} src={url} controls muted playsInline preload="metadata" aria-label={`Pré-visualização: ${label}`} onLoadedMetadata={() => done(true)} onError={() => done(false)} />
        // eslint-disable-next-line @next/next/no-img-element -- pode ser de qualquer domínio
        : <img key={url} className={css.media} src={url} alt={`Pré-visualização: ${label}`} hidden={result?.ok === false}
            ref={(img) => { if (img?.complete && result === null) done(img.naturalWidth > 0, `${img.naturalWidth} × ${img.naturalHeight}`); }}
            onLoad={(e) => done(true, `${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)} onError={() => done(false)} />)}
      {result?.ok && result.size && <Text size="sm" tone="muted">{result.size} píxeis</Text>}
    </div>
  );
}
